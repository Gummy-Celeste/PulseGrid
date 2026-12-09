import { Hono } from 'hono';
import { ApiError, notFound, ok, parseJson } from '../lib/http';
import { gunzip } from '../lib/crypto';
import { decodeCursor, encodeCursor } from '../lib/cursor';
import { toFtsMatch, toLikePattern } from '../lib/tokenize';
import { ID_RE, parseParam, parseQuery } from '../lib/validate';
import { newsQuery, searchQuery, seriesQuery } from '../schemas/query';
import { all, first } from '../storage/d1';
import { cached } from '../storage/kv';
import { getObject, objectHeaders } from '../storage/r2';
import type { AppEnv } from '../types';
import { attachSparks, NEWS_COLS, type NewsListRow } from './_shared';

export const news = new Hono<AppEnv>();

type NewsQuery = ReturnType<typeof newsQuery.parse>;
type KeysetCursor = { v: string | number; id: string };

async function queryNews(db: D1Database, q: NewsQuery, mode: 'fts' | 'like') {
  const where: string[] = [];
  const params: unknown[] = [];
  if (q.source) { where.push('n.source_id = ?'); params.push(q.source); }
  if (q.category) { where.push('n.category = ?'); params.push(q.category); }
  if (q.sentiment) { where.push('n.sentiment_label = ?'); params.push(q.sentiment); }
  if (q.topic_id) { where.push('n.topic_id = ?'); params.push(q.topic_id); }
  if (q.has_body !== undefined) { where.push('n.has_body = ?'); params.push(q.has_body ? 1 : 0); }
  if (q.since) { where.push('n.published_at >= ?'); params.push(new Date(q.since).toISOString()); }
  if (q.until) { where.push('n.published_at <= ?'); params.push(new Date(q.until).toISOString()); }
  if (q.q) {
    if (mode === 'fts') {
      const match = toFtsMatch(q.q);
      if (!match) return [];
      where.push('n.seq IN (SELECT rowid FROM news_fts WHERE news_fts MATCH ?)');
      params.push(match);
    } else {
      where.push("n.title LIKE ? ESCAPE '\\'");
      params.push(toLikePattern(q.q));
    }
  }

  const col = q.sort === 'heat' ? 'n.heat' : 'n.published_at';
  const cur = decodeCursor<KeysetCursor>(q.cursor);
  if (cur) {
    where.push(`(${col} < ? OR (${col} = ? AND n.id < ?))`);
    params.push(cur.v, cur.v, cur.id);
  }
  return all<NewsListRow>(
    db,
    `SELECT ${NEWS_COLS} FROM news_items n ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${col} DESC, n.id DESC LIMIT ?`,
    [...params, q.limit + 1]
  );
}

/** 列表 / 检索：键集分页；带 q 时优先 FTS5，无命中则回退 LIKE（首屏）*/
news.get('/', async (c) => {
  const q = parseQuery(c, newsQuery);
  let rows = await queryNews(c.env.DB, q, 'fts');
  if (q.q && rows.length === 0 && !q.cursor) rows = await queryNews(c.env.DB, q, 'like');

  const hasMore = rows.length > q.limit;
  const page = hasMore ? rows.slice(0, q.limit) : rows;
  const last = page.at(-1);
  const next = hasMore && last ? encodeCursor({ v: q.sort === 'heat' ? last.heat : last.published_at, id: last.id } satisfies KeysetCursor) : null;
  const items = await attachSparks(c.env.DB, page);
  return ok(c, { items }, { next_cursor: next });
});

/** 命令面板检索：轻量、固定小窗口、按热度排序，目标毫秒级 */
export const search = new Hono<AppEnv>();
search.get('/', async (c) => {
  const q = parseQuery(c, searchQuery);
  const ttl = 30;
  const { value, state } = await cached(c.env, `search:${q.q.toLowerCase()}:${q.limit}`, ttl, async () => {
    const base = newsQuery.parse({ q: q.q, sort: 'heat', limit: String(q.limit) });
    let rows = await queryNews(c.env.DB, base, 'fts');
    if (rows.length === 0) rows = await queryNews(c.env.DB, base, 'like');
    return rows.slice(0, q.limit).map((r) => ({
      id: r.id, title: r.title, source_id: r.source_id, published_at: r.published_at, heat: r.heat, sentiment_label: r.sentiment_label, alert_severity: r.alert_severity
    }));
  });
  c.set('cacheState', state);
  return ok(c, { q: q.q, items: value });
});

/** 详情（Inspector 数据源）：条目 + 实体 + 话题 + 跨平台相关报道 + 关联告警 + R2 资源链接 */
news.get('/:id', async (c) => {
  const id = parseParam(c.req.param('id'), ID_RE, 'id');
  const db = c.env.DB;
  const row = await first<Record<string, unknown> & { topic_id: string | null; entities_json: string; r2_content_key: string | null; r2_raw_key: string | null; r2_image_key: string | null }>(
    db,
    'SELECT * FROM news_items WHERE id = ?',
    [id]
  );
  if (!row) throw notFound('新闻条目');

  const [topic, related, alerts] = await Promise.all([
    row.topic_id ? first(db, 'SELECT id, label, platform_count, resonance_index, item_count, summary, summary_source FROM topic_clusters WHERE id = ?', [row.topic_id]) : null,
    row.topic_id
      ? all<NewsListRow>(db, `SELECT ${NEWS_COLS} FROM news_items n WHERE n.topic_id = ? AND n.id != ? ORDER BY n.heat DESC LIMIT 20`, [row.topic_id, id])
      : [],
    all(db, 'SELECT id, type, severity, title, metric, z_score, baseline_mean, observed_value, surge_ratio, status, ai_summary, ai_summary_source, simulated, triggered_at FROM anomaly_alerts WHERE subject_type = ? AND subject_id = ? ORDER BY triggered_at DESC LIMIT 10', ['item', id])
  ]);

  const { entities_json, seq: _seq, fingerprint: _fp, content_hash: _ch, simhash: _sh, ...rest } = row as Record<string, unknown> & { entities_json: string };
  return ok(c, {
    ...rest,
    entities: parseJson<string[]>(entities_json, []),
    topic,
    related: related.map((r) => ({ ...r, has_body: !!r.has_body, has_image: !!r.has_image })),
    alerts: alerts.map((a) => ({ ...(a as Record<string, unknown>), simulated: !!(a as { simulated: number }).simulated })),
    links: {
      content: row.r2_content_key ? `/api/news/${id}/content` : null,
      raw: row.r2_raw_key ? `/api/news/${id}/raw` : null,
      image: row.r2_image_key ? `/api/media/${id}` : null
    }
  });
});

/** R2 非结构化正文（Markdown）。支持 Range / ETag，便于长文流式读取 */
news.get('/:id/content', async (c) => {
  const id = parseParam(c.req.param('id'), ID_RE, 'id');
  const row = await first<{ r2_content_key: string | null }>(c.env.DB, 'SELECT r2_content_key FROM news_items WHERE id = ?', [id]);
  if (!row) throw notFound('新闻条目');
  if (!row.r2_content_key) throw new ApiError(404, 'NO_CONTENT', '该条目没有存储正文（仅有标题与摘要）');

  const obj = await getObject(c.env.LAKE, row.r2_content_key, c.req.raw.headers);
  if (!obj) throw new ApiError(404, 'CONTENT_MISSING', '正文对象暂不可用');
  const headers = objectHeaders(obj, { 'cache-control': 'public, max-age=300' });
  const ranged = c.req.raw.headers.has('range') && obj.range;
  if (ranged && 'offset' in obj.range! ) {
    const r = obj.range as { offset?: number; length?: number };
    const start = r.offset ?? 0;
    const end = start + (r.length ?? obj.size - start) - 1;
    headers.set('content-range', `bytes ${start}-${end}/${obj.size}`);
  }
  return new Response(obj.body, { status: ranged ? 206 : 200, headers });
});

/** R2 原始抓取快照：从批次级 gzip 报文中抽取该条目的记录（按 source_item_id / url 匹配） */
news.get('/:id/raw', async (c) => {
  const id = parseParam(c.req.param('id'), ID_RE, 'id');
  const row = await first<{ r2_raw_key: string | null; source_item_id: string | null; url: string; source_id: string }>(
    c.env.DB,
    'SELECT r2_raw_key, source_item_id, url, source_id FROM news_items WHERE id = ?',
    [id]
  );
  if (!row) throw notFound('新闻条目');
  if (!row.r2_raw_key) throw new ApiError(404, 'NO_RAW', '该条目没有原始快照');

  const obj = await c.env.LAKE.get(row.r2_raw_key);
  if (!obj) throw new ApiError(404, 'RAW_MISSING', '原始快照对象暂不可用');
  if (obj.size > 8 * 1024 * 1024) throw new ApiError(413, 'RAW_TOO_LARGE', '原始快照过大，请通过 R2 直接下载');

  const text = new TextDecoder().decode(await gunzip(new Uint8Array(await obj.arrayBuffer())));
  const doc = parseJson<{ records?: Record<string, unknown>[] } & Record<string, unknown>>(text, {});
  const rec = doc.records?.find((r) => (row.source_item_id && r.source_item_id === row.source_item_id) || r.url === row.url) ?? null;
  const { records: _records, ...batchMeta } = doc;
  return ok(c, { r2_key: row.r2_raw_key, batch: batchMeta, record: rec, record_found: rec !== null });
});

/** 条目热度时序（Inspector 时序曲线） */
news.get('/:id/series', async (c) => {
  const id = parseParam(c.req.param('id'), ID_RE, 'id');
  const q = parseQuery(c, seriesQuery);
  const rows = await all<{ bucket_start: string; heat: number; rank: number | null; slope: number | null }>(
    c.env.DB,
    `SELECT bucket_start, MAX(heat) AS heat, MIN(rank) AS rank, AVG(slope) AS slope FROM heat_snapshots
     WHERE subject_type = 'item' AND subject_id = ? AND granularity = ? GROUP BY bucket_start ORDER BY bucket_start DESC LIMIT ?`,
    [id, q.granularity, q.limit]
  );
  return ok(c, { id, granularity: q.granularity, points: rows.reverse() });
});
