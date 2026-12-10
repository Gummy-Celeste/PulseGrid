import { Hono } from 'hono';
import { z } from 'zod';
import { notFound, ok, parseJson } from '../lib/http';
import { parseParam, parseQuery } from '../lib/validate';
import { all, chunk, first } from '../storage/d1';
import { cached } from '../storage/kv';
import { getObject, keys, objectHeaders } from '../storage/r2';
import type { AppEnv } from '../types';

export const exportRoute = new Hono<AppEnv>();

const top100Query = z.object({
  format: z.enum(['json', 'csv', 'md']).default('json'),
  sort: z.enum(['heat', 'time']).default('heat'),
  download: z.enum(['0', '1']).optional()
});

const reportQuery = z.object({
  format: z.enum(['json', 'md']).default('json'),
  download: z.enum(['0', '1']).optional()
});

interface SampleRow {
  id: string;
  source_id: string;
  source_name: string;
  category: string;
  title: string;
  summary: string | null;
  author: string | null;
  url: string;
  published_at: string;
  heat: number;
  rank_best: number | null;
  sentiment_score: number;
  sentiment_label: string;
  entities_json: string;
  topic_id: string | null;
  topic_label: string | null;
  comment_count: number;
  has_body: number;
  content_chars: number;
  r2_raw_key: string | null;
  r2_content_key: string | null;
  r2_image_key: string | null;
  alert_severity: string | null;
}

/** 剥离 front-matter 与 Markdown 标记，提取单行干净摘要供表格嵌入 */
function cleanExcerpt(md: string, maxLen = 120): string {
  const withoutFm = md.replace(/^---[\s\S]*?---\s*/, '');
  const plain = withoutFm
    .replace(/!\[[^\]]*]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/[#>*`~|_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > maxLen ? `${plain.slice(0, maxLen)}…` : plain;
}

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function mdCell(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  return String(v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/**
 * GET /api/export/top100 — 一键导出前 100 条结构化 + 非结构化关联样本
 * 支持 format=json | csv | md（前端一键下载 & CLI 报告导出共用）
 */
exportRoute.get('/top100', async (c) => {
  const q = parseQuery(c, top100Query);
  const orderCol = q.sort === 'time' ? 'n.published_at DESC' : 'n.heat DESC';
  const origin = new URL(c.req.url).origin;

  const rows = await all<SampleRow>(
    c.env.DB,
    `SELECT n.id, n.source_id, COALESCE(s.name, n.source_id) AS source_name, n.category, n.title, n.summary,
            n.author, n.url, n.published_at, n.heat, n.rank_best, n.sentiment_score, n.sentiment_label,
            n.entities_json, n.topic_id, tc.label AS topic_label, n.comment_count, n.has_body, n.content_chars,
            n.r2_raw_key, n.r2_content_key, n.r2_image_key,
            (SELECT MIN(a.severity) FROM anomaly_alerts a WHERE a.subject_type='item' AND a.subject_id=n.id AND a.simulated=0) AS alert_severity
     FROM news_items n
     LEFT JOIN sources s ON s.id = n.source_id
     LEFT JOIN topic_clusters tc ON tc.id = n.topic_id
     ORDER BY ${orderCol}, n.id DESC
     LIMIT 100`
  );

  // 为前 24 条含 R2 正文的对象读取真实 R2 语料摘录（严守 Free Tier 50 子请求预算），其余使用清洗摘要
  const r2Excerpts = new Map<string, string>();
  const r2Targets = rows.filter((r) => r.r2_content_key).slice(0, 24);
  for (const part of chunk(r2Targets, 8)) {
    await Promise.all(
      part.map(async (r) => {
        const obj = await c.env.LAKE.get(r.r2_content_key!).catch(() => null);
        if (obj) r2Excerpts.set(r.id, cleanExcerpt(await obj.text()));
      })
    );
  }

  const samples = rows.map((r, idx) => {
    const entities = parseJson<string[]>(r.entities_json, []);
    const excerpt = r2Excerpts.get(r.id) ?? (r.summary ? cleanExcerpt(r.summary) : '');
    const contentUrl = r.r2_content_key ? `${origin}/api/news/${r.id}/content` : null;
    const rawUrl = r.r2_raw_key ? `${origin}/api/news/${r.id}/raw` : null;
    const imageUrl = r.r2_image_key ? `${origin}/api/media/${r.id}` : null;

    return {
      rank: idx + 1,
      id: r.id,
      source_id: r.source_id,
      source_name: r.source_name,
      category: r.category,
      title: r.title,
      author: r.author,
      published_at: r.published_at,
      heat: r.heat,
      rank_best: r.rank_best,
      sentiment_score: Math.round(r.sentiment_score * 1000) / 1000,
      sentiment_label: r.sentiment_label,
      entities,
      topic_id: r.topic_id,
      topic_label: r.topic_label,
      alert_severity: r.alert_severity,
      comment_count: r.comment_count,
      has_body: !!r.has_body,
      content_chars: r.content_chars,
      r2_content_key: r.r2_content_key,
      r2_raw_key: r.r2_raw_key,
      r2_image_key: r.r2_image_key,
      content_url: contentUrl,
      raw_url: rawUrl,
      image_url: imageUrl,
      source_url: r.url,
      body_excerpt: excerpt
    };
  });

  const ts = new Date().toISOString().replace(/[:.]/g, '-');

  if (q.format === 'csv') {
    const cols = [
      'rank', 'id', 'source_id', 'source_name', 'category', 'title', 'published_at', 'heat', 'rank_best',
      'sentiment_score', 'sentiment_label', 'entities', 'topic_label', 'alert_severity', 'content_chars',
      'r2_content_key', 'r2_raw_key', 'r2_image_key', 'content_url', 'source_url', 'body_excerpt'
    ] as const;
    const lines = [
      cols.join(','),
      ...samples.map((s) =>
        cols.map((k) => csvCell(k === 'entities' ? s.entities.join('|') : s[k])).join(',')
      )
    ];
    // UTF-8 BOM 确保 Excel 直接打开中文不乱码
    return new Response(`\uFEFF${lines.join('\r\n')}`, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="pulsegrid_sample_top100_${ts}.csv"`
      }
    });
  }

  if (q.format === 'md') {
    const header = [
      `# PulseGrid（舆枢）前 100 条结构化 + 非结构化关联样本`,
      ``,
      `- 生成时间（UTC）：\`${new Date().toISOString()}\``,
      `- 排序基准：\`${q.sort === 'heat' ? '热度降序 (heat DESC)' : '发布时间降序 (published_at DESC)'}\``,
      `- 样本条数：\`${samples.length}\``,
      ``,
      `| # | 平台 | 分类 | 标题 | 热度 | 情感 | 实体关键词 | R2 非结构化对象关联 | 正文/语料摘录 |`,
      `|---:|---|---|---|---:|---|---|---|---|`
    ];
    const body = samples.map((s) => {
      const r2Links = [
        s.content_url ? `[正文(${s.content_chars}字)](${s.content_url})` : null,
        s.raw_url ? `[原始快照](${s.raw_url})` : null,
        s.image_url ? `[配图](${s.image_url})` : null
      ]
        .filter(Boolean)
        .join(' · ') || '—';
      return `| ${s.rank} | ${mdCell(s.source_name)} | ${mdCell(s.category)} | [${mdCell(s.title)}](${s.source_url}) | ${s.heat} | ${s.sentiment_label} (${s.sentiment_score}) | ${mdCell(s.entities.slice(0, 4).join('、'))} | ${r2Links} | ${mdCell(s.body_excerpt)} |`;
    });
    return new Response([...header, ...body, ''].join('\n'), {
      headers: {
        'content-type': 'text/markdown; charset=utf-8',
        'content-disposition': `attachment; filename="pulsegrid_sample_top100_${ts}.md"`
      }
    });
  }

  if (q.download === '1') {
    return new Response(JSON.stringify({ generated_at: new Date().toISOString(), count: samples.length, items: samples }, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="pulsegrid_sample_top100_${ts}.json"`
      }
    });
  }
  return ok(c, { generated_at: new Date().toISOString(), count: samples.length, items: samples });
});

/**
 * GET /api/export/report — 一键导出全量数据集统计说明报告（JSON 或可直接附入论文的 Markdown）
 */
exportRoute.get('/report', async (c) => {
  const q = parseQuery(c, reportQuery);
  const { value: report, state } = await cached(c.env, 'export:report', 600, async () => {
    const db = c.env.DB;

    const [core, bySource, byCategory, bySentiment, alertsBySev, alertsByType, runsAgg, topicsAgg] = await Promise.all([
    first<{
      total: number;
      with_summary: number;
      with_author: number;
      with_entities: number;
      with_topic: number;
      with_body: number;
      with_raw: number;
      with_image: number;
      total_content_chars: number;
      avg_content_chars: number;
      max_content_chars: number;
      earliest_published: string | null;
      latest_published: string | null;
      first_ingested: string | null;
      last_ingested: string | null;
    }>(
      db,
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(summary IS NOT NULL AND summary != ''), 0) AS with_summary,
              COALESCE(SUM(author IS NOT NULL AND author != ''), 0) AS with_author,
              COALESCE(SUM(entities_json != '[]'), 0) AS with_entities,
              COALESCE(SUM(topic_id IS NOT NULL), 0) AS with_topic,
              COALESCE(SUM(has_body), 0) AS with_body,
              COALESCE(SUM(r2_raw_key IS NOT NULL), 0) AS with_raw,
              COALESCE(SUM(r2_image_key IS NOT NULL), 0) AS with_image,
              COALESCE(SUM(content_chars), 0) AS total_content_chars,
              COALESCE(AVG(CASE WHEN has_body=1 THEN content_chars END), 0) AS avg_content_chars,
              COALESCE(MAX(content_chars), 0) AS max_content_chars,
              MIN(published_at) AS earliest_published,
              MAX(published_at) AS latest_published,
              MIN(first_seen_at) AS first_ingested,
              MAX(last_seen_at) AS last_ingested
       FROM news_items`
    ),
    all<{ source_id: string; name: string; kind: string; items: number; with_body: number; chars: number; avg_heat: number }>(
      db,
      `SELECT s.id AS source_id, s.name, s.kind,
              COUNT(n.id) AS items,
              COALESCE(SUM(n.has_body), 0) AS with_body,
              COALESCE(SUM(n.content_chars), 0) AS chars,
              COALESCE(ROUND(AVG(n.heat), 1), 0) AS avg_heat
       FROM sources s
       LEFT JOIN news_items n ON n.source_id = s.id
       GROUP BY s.id
       ORDER BY items DESC`
    ),
    all<{ category: string; items: number }>(db, 'SELECT category, COUNT(*) AS items FROM news_items GROUP BY category ORDER BY items DESC'),
    all<{ sentiment_label: string; items: number; avg_score: number }>(
      db,
      'SELECT sentiment_label, COUNT(*) AS items, ROUND(AVG(sentiment_score), 4) AS avg_score FROM news_items GROUP BY sentiment_label'
    ),
    all<{ severity: string; items: number }>(db, 'SELECT severity, COUNT(*) AS items FROM anomaly_alerts WHERE simulated = 0 GROUP BY severity ORDER BY severity ASC'),
    all<{ type: string; items: number }>(db, 'SELECT type, COUNT(*) AS items FROM anomaly_alerts WHERE simulated = 0 GROUP BY type ORDER BY items DESC'),
    first<{ runs: number; bytes_raw: number; bytes_content: number; avg_etl_ms_per_10k: number | null; duplicates: number }>(
      db,
      `SELECT COUNT(*) AS runs,
              COALESCE(SUM(bytes_raw), 0) AS bytes_raw,
              COALESCE(SUM(bytes_content), 0) AS bytes_content,
              ROUND(AVG(etl_ms_per_10k), 2) AS avg_etl_ms_per_10k,
              COALESCE(SUM(duplicate_count), 0) AS duplicates
       FROM crawl_runs`
    ),
    first<{ clusters: number; multi_platform: number; max_resonance: number | null; snapshots: number }>(
      db,
      `SELECT (SELECT COUNT(*) FROM topic_clusters) AS clusters,
              (SELECT COUNT(*) FROM topic_clusters WHERE platform_count >= 3) AS multi_platform,
              (SELECT MAX(resonance_index) FROM topic_clusters) AS max_resonance,
              (SELECT COUNT(*) FROM heat_snapshots) AS snapshots`
    )
  ]);

  const total = core?.total ?? 0;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 10000) / 100 : 0);
  // UTF-8 中文 + Markdown 平均约 2.6 bytes/char，与 crawl_runs 审计字节取较大值反映真实落盘体量
  const estimatedContentBytes = Math.max(runsAgg?.bytes_content ?? 0, Math.round((core?.total_content_chars ?? 0) * 2.6));
  const rawBytes = runsAgg?.bytes_raw ?? 0;

  return {
    generated_at: new Date().toISOString(),
    volume: {
      total_items: total,
      heat_snapshots: topicsAgg?.snapshots ?? 0,
      topic_clusters: topicsAgg?.clusters ?? 0,
      multi_platform_clusters: topicsAgg?.multi_platform ?? 0,
      max_resonance_index: topicsAgg?.max_resonance ?? 0
    },
    time_span: {
      earliest_published: core?.earliest_published ?? null,
      latest_published: core?.latest_published ?? null,
      first_ingested: core?.first_ingested ?? null,
      last_ingested: core?.last_ingested ?? null
    },
    completeness: {
      required_core_fields_pct: total > 0 ? 100 : 0, // id, fingerprint, url, title, source_id, published_at, heat, sentiment 均由 NOT NULL 约束保证
      summary_pct: pct(core?.with_summary ?? 0),
      author_pct: pct(core?.with_author ?? 0),
      entities_pct: pct(core?.with_entities ?? 0),
      topic_assigned_pct: pct(core?.with_topic ?? 0),
      r2_body_pct: pct(core?.with_body ?? 0),
      r2_raw_snapshot_pct: pct(core?.with_raw ?? 0),
      r2_image_pct: pct(core?.with_image ?? 0)
    },
    unstructured_lake: {
      articles_count: core?.with_body ?? 0,
      images_count: core?.with_image ?? 0,
      total_content_chars: core?.total_content_chars ?? 0,
      avg_article_chars: Math.round(core?.avg_content_chars ?? 0),
      max_article_chars: core?.max_content_chars ?? 0,
      bytes_raw_gz: rawBytes,
      bytes_articles_md: estimatedContentBytes,
      bytes_total_known: rawBytes + estimatedContentBytes
    },
    by_source: bySource.map((s) => ({ ...s, share_pct: pct(s.items) })),
    by_category: byCategory.map((k) => ({ ...k, share_pct: pct(k.items) })),
    by_sentiment: bySentiment.map((s) => ({ ...s, share_pct: pct(s.items) })),
    alerts: {
      by_severity: alertsBySev,
      by_type: alertsByType
    },
    etl_audit: {
      total_runs: runsAgg?.runs ?? 0,
      deduplicated_items: runsAgg?.duplicates ?? 0,
      avg_etl_ms_per_10k: runsAgg?.avg_etl_ms_per_10k ?? null
    }
  };
  });
  c.set('cacheState', state);

  const ts = new Date().toISOString().replace(/[:.]/g, '-');

  if (q.format === 'md') {
    const kb = (b: number) => `${(b / 1024).toFixed(1)} KB (${(b / 1048576).toFixed(2)} MB)`;
    const md = [
      `# PulseGrid（舆枢）全量数据集统计说明报告`,
      ``,
      `> 生成时间（UTC）：\`${report.generated_at}\``,
      ``,
      `## 1. 数据规模与时间跨度`,
      ``,
      `| 指标 | 数值 |`,
      `|---|---:|`,
      `| 标准化新闻实体总量 (\`news_items\`) | **${report.volume.total_items.toLocaleString('en-US')}** 条 |`,
      `| 时序热度快照总量 (\`heat_snapshots\`) | ${report.volume.heat_snapshots.toLocaleString('en-US')} 条 |`,
      `| 跨平台事件聚类簇 (\`topic_clusters\`) | ${report.volume.topic_clusters.toLocaleString('en-US')} 个（≥3 平台共振：${report.volume.multi_platform_clusters} 个） |`,
      `| 最早新闻发布时间 | \`${report.time_span.earliest_published ?? '—'}\` |`,
      `| 最新新闻发布时间 | \`${report.time_span.latest_published ?? '—'}\` |`,
      `| 采集批次累计去重拦截 | ${report.etl_audit.deduplicated_items.toLocaleString('en-US')} 条 |`,
      `| 单万条 ETL 平均耗时 | ${report.etl_audit.avg_etl_ms_per_10k !== null ? `${report.etl_audit.avg_etl_ms_per_10k} ms` : '—'} |`,
      ``,
      `## 2. 结构化字段完整率与 R2 非结构化数据湖分布`,
      ``,
      `| 字段 / 资产维度 | 覆盖率 / 规模 | 存储位置 |`,
      `|---|---:|---|`,
      `| 核心结构化字段（指纹/标题/URL/时间/热度/情感） | **${report.completeness.required_core_fields_pct}%** | Cloudflare D1 |`,
      `| 摘要 (\`summary\`) | ${report.completeness.summary_pct}% | Cloudflare D1 |`,
      `| TF-IDF 实体关键词 (\`entities_json\`) | ${report.completeness.entities_pct}% | Cloudflare D1 + FTS5 |`,
      `| 事件聚类归属 (\`topic_id\`) | ${report.completeness.topic_assigned_pct}% | Cloudflare D1 |`,
      `| 清洗后长文语料 (\`articles/{id}.md\`) | ${report.unstructured_lake.articles_count.toLocaleString('en-US')} 篇 (${report.completeness.r2_body_pct}%) · 共 ${report.unstructured_lake.total_content_chars.toLocaleString('en-US')} 字 (均长 ${report.unstructured_lake.avg_article_chars} 字) | Cloudflare R2 |`,
      `| 原始抓取报文快照 (\`raw/.../*.json.gz\`) | ${report.completeness.r2_raw_snapshot_pct}% · ${kb(report.unstructured_lake.bytes_raw_gz)} | Cloudflare R2 |`,
      `| 配图缩略资产 (\`media/{id}.webp\|jpg\`) | ${report.unstructured_lake.images_count.toLocaleString('en-US')} 张 (${report.completeness.r2_image_pct}%) | Cloudflare R2 |`,
      `| 非结构化文本+原始报文已知体积 | ${kb(report.unstructured_lake.bytes_total_known)} | Cloudflare R2 |`,
      ``,
      `## 3. 各数据源平台分布`,
      ``,
      `| 平台 ID | 平台名称 | 类型 | 条目数 | 占比 | 含正文篇数 | 正文字数合计 | 平均热度 |`,
      `|---|---|---|---:|---:|---:|---:|---:|`,
      ...report.by_source.map(
        (s) => `| \`${s.source_id}\` | ${s.name} | ${s.kind} | ${s.items} | ${s.share_pct}% | ${s.with_body} | ${s.chars.toLocaleString('en-US')} | ${s.avg_heat} |`
      ),
      ``,
      `## 4. 情感极性分布`,
      ``,
      `| 情感极性 | 条目数 | 占比 | 平均极性得分 |`,
      `|---|---:|---:|---:|`,
      ...report.by_sentiment.map((s) => `| \`${s.sentiment_label}\` | ${s.items} | ${s.share_pct}% | ${s.avg_score} |`),
      ``,
      `## 5. 异常告警级别与维度分布（仅统计真实告警，不含模拟演练）`,
      ``,
      `| 维度 / 级别 | 触发次数 |`,
      `|---|---:|`,
      ...report.alerts.by_severity.map((a) => `| 严重级别 **${a.severity}** | ${a.items} |`),
      ...report.alerts.by_type.map((a) => `| 异常维度 \`${a.type}\` | ${a.items} |`),
      ``
    ].join('\n');

    return new Response(md, {
      headers: {
        'content-type': 'text/markdown; charset=utf-8',
        'content-disposition': `attachment; filename="pulsegrid_dataset_report_${ts}.md"`
      }
    });
  }

  if (q.download === '1') {
    return new Response(JSON.stringify(report, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="pulsegrid_dataset_report_${ts}.json"`
      }
    });
  }
  return ok(c, report);
});

/** 读取由导出脚本归档至 R2 exports/{ts}/{file} 的离线文件（如 dataset.parquet） */
exportRoute.get('/archive/:ts/:file', async (c) => {
  const ts = parseParam(c.req.param('ts'), /^[A-Za-z0-9_-]{8,32}$/, 'ts');
  const file = parseParam(c.req.param('file'), /^[A-Za-z0-9_.-]{3,64}$/, 'file');
  const obj = await getObject(c.env.LAKE, keys.exportObject(ts, file), c.req.raw.headers);
  if (!obj) throw notFound('归档导出文件');
  return new Response(obj.body, {
    headers: objectHeaders(obj, { 'content-disposition': `attachment; filename="${file}"` })
  });
});
