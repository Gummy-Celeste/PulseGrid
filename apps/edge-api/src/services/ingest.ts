import type { SseEvent } from '@pulsegrid/shared-types';
import type { BatchInput, NewsItemInput } from '../schemas/ingest';
import { allIn, chunk, first, nowIso } from '../storage/d1';
import { bumpEpoch } from '../storage/kv';
import { keys, putObject } from '../storage/r2';
import type { Env } from '../types';
import { ruleSummary, summarizeAlert } from './ai-summary';

export interface IngestResult {
  batch_id: string;
  items_inserted: number;
  items_updated: number;
  topics_upserted: number;
  snapshots_upserted: number;
  alerts_new: number;
  alerts_updated: number;
  r2_objects_written: number;
  warnings: string[];
  epoch: number;
}

const ARTICLE_PUT_CONCURRENCY = 6;
const D1_BATCH_CHUNK = 400;

/** 正文 Markdown：front-matter（溯源元数据）+ 容器侧清洗后的正文 / 评论抽样 */
export function composeArticle(it: NewsItemInput): string {
  const fm = [
    '---',
    `id: ${it.id}`,
    `title: ${JSON.stringify(it.title)}`,
    `source: ${it.source_id}`,
    `url: ${it.url}`,
    `published_at: ${it.published_at}`,
    `sentiment: ${it.sentiment_score.toFixed(3)}`,
    `entities: ${JSON.stringify(it.entities)}`,
    '---',
    ''
  ].join('\n');
  return `${fm}\n${it.content_md ?? ''}\n`;
}

const MEDIA_KEY_RE = /^media\/([a-f0-9]{24})\.(webp|jpg)$/;

export async function ingestBatch(
  env: Env,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  batch: BatchInput
): Promise<IngestResult> {
  const warnings: string[] = [];
  const db = env.DB;

  // ── 1. 预查询：已存在的指纹 / 告警 / 话题（用于区分新增与更新，并保护外键）────────────
  const fingerprints = batch.items.map((i) => i.fingerprint);
  const existingFp = new Set(
    (await allIn<{ fingerprint: string }>(db, (ph) => `SELECT fingerprint FROM news_items WHERE fingerprint IN (${ph})`, fingerprints)).map(
      (r) => r.fingerprint
    )
  );
  const alertIds = batch.alerts.map((a) => a.id);
  const existingAlerts = new Set((await allIn<{ id: string }>(db, (ph) => `SELECT id FROM anomaly_alerts WHERE id IN (${ph})`, alertIds)).map((r) => r.id));

  const batchTopicIds = new Set(batch.topics.map((t) => t.id));
  const referencedTopics = [...new Set(batch.items.map((i) => i.topic_id).filter((t): t is string => !!t && !batchTopicIds.has(t)))];
  const knownTopics = new Set((await allIn<{ id: string }>(db, (ph) => `SELECT id FROM topic_clusters WHERE id IN (${ph})`, referencedTopics)).map((r) => r.id));

  // ── 2. R2：先写非结构化对象（D1 行是“可见性开关”，最后写）────────────────────
  let rawKey = batch.r2_raw_key;
  if (rawKey) {
    const head = await env.LAKE.head(rawKey);
    if (!head) {
      warnings.push(`原始快照对象不存在，已忽略：${rawKey}`);
      rawKey = null;
    }
  }

  let r2Written = 0;
  const contentKeys = new Map<string, string>();
  const withBody = batch.items.filter((i) => i.content_md && i.content_md.trim().length > 0);
  for (const group of chunk(withBody, ARTICLE_PUT_CONCURRENCY)) {
    await Promise.all(
      group.map(async (it) => {
        const key = keys.article(it.id);
        await putObject(env.LAKE, key, composeArticle(it), 'text/markdown; charset=utf-8', { source: it.source_id });
        contentKeys.set(it.id, key);
        r2Written++;
      })
    );
  }

  // ── 3. 组装 D1 语句（单事务 batch：topics → items → fts → snapshots → alerts → sources → run）─
  const stmts: D1PreparedStatement[] = [];

  for (const t of batch.topics) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO topic_clusters (id,label,keywords_json,item_count,platform_count,resonance_index,heat_total,sentiment_avg,first_seen_at,last_seen_at,summary,summary_source)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET label=excluded.label, keywords_json=excluded.keywords_json, item_count=excluded.item_count,
             platform_count=excluded.platform_count, resonance_index=excluded.resonance_index, heat_total=excluded.heat_total,
             sentiment_avg=excluded.sentiment_avg, last_seen_at=excluded.last_seen_at,
             summary=COALESCE(excluded.summary, summary), summary_source=COALESCE(excluded.summary_source, summary_source)`
        )
        .bind(
          t.id, t.label, JSON.stringify(t.keywords), t.item_count, t.platform_count, t.resonance_index, t.heat_total,
          t.sentiment_avg, t.first_seen_at, t.last_seen_at, t.summary, t.summary_source
        )
    );
  }

  for (const it of batch.items) {
    let topicId = it.topic_id;
    if (topicId && !batchTopicIds.has(topicId) && !knownTopics.has(topicId)) {
      warnings.push(`条目 ${it.id} 引用了未知话题 ${topicId}，已置空`);
      topicId = null;
    }
    const imageKey = it.r2_image_key && MEDIA_KEY_RE.exec(it.r2_image_key)?.[1] === it.id ? it.r2_image_key : null;
    if (it.r2_image_key && !imageKey) warnings.push(`条目 ${it.id} 的封面键不合法，已忽略`);
    const contentKey = contentKeys.get(it.id) ?? null;
    const contentChars = it.content_md?.length ?? 0;

    stmts.push(
      db
        .prepare(
          `INSERT INTO news_items (id,fingerprint,content_hash,simhash,source_id,source_item_id,url,title,summary,category,author,
             published_at,first_seen_at,last_seen_at,heat,rank_current,rank_best,sentiment_score,sentiment_label,entities_json,topic_id,
             comment_count,r2_raw_key,r2_content_key,r2_image_key,content_chars,has_body)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(fingerprint) DO UPDATE SET
             last_seen_at=excluded.last_seen_at, heat=excluded.heat, rank_current=excluded.rank_current,
             rank_best=CASE WHEN excluded.rank_best IS NULL THEN rank_best WHEN rank_best IS NULL THEN excluded.rank_best ELSE MIN(rank_best, excluded.rank_best) END,
             title=excluded.title, summary=COALESCE(excluded.summary, summary), category=excluded.category,
             sentiment_score=excluded.sentiment_score, sentiment_label=excluded.sentiment_label, entities_json=excluded.entities_json,
             topic_id=COALESCE(excluded.topic_id, topic_id), comment_count=MAX(comment_count, excluded.comment_count),
             r2_raw_key=COALESCE(excluded.r2_raw_key, r2_raw_key), r2_content_key=COALESCE(excluded.r2_content_key, r2_content_key),
             r2_image_key=COALESCE(excluded.r2_image_key, r2_image_key), content_chars=MAX(content_chars, excluded.content_chars),
             has_body=MAX(has_body, excluded.has_body)`
        )
        .bind(
          it.id, it.fingerprint, it.content_hash, it.simhash, it.source_id, it.source_item_id, it.url, it.title, it.summary, it.category,
          it.author, it.published_at, it.first_seen_at, it.last_seen_at, it.heat, it.rank_current, it.rank_best, it.sentiment_score,
          it.sentiment_label, JSON.stringify(it.entities), topicId, it.comment_count, rawKey, contentKey, imageKey, contentChars,
          contentKey ? 1 : 0
        )
    );

    // FTS5：rowid = news_items.seq；INSERT OR REPLACE 保证重复推送时索引不重复
    stmts.push(
      db
        .prepare(`INSERT OR REPLACE INTO news_fts (rowid, title_tokens, entity_tokens) SELECT seq, ?, ? FROM news_items WHERE id = ?`)
        .bind(it.title_tokens || it.title, it.entities.join(' '), it.id)
    );
  }

  for (const s of batch.snapshots) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO heat_snapshots (subject_type,subject_id,source_id,granularity,bucket_start,heat,rank,slope)
           VALUES (?,?,?,?,?,?,?,?)
           ON CONFLICT(subject_type,subject_id,source_id,granularity,bucket_start)
           DO UPDATE SET heat=excluded.heat, rank=excluded.rank, slope=excluded.slope, sample_count=sample_count+1`
        )
        .bind(s.subject_type, s.subject_id, s.source_id, s.granularity, s.bucket_start, s.heat, s.rank, s.slope)
    );
  }

  const newAlerts: { id: string; severity: string; type: string; title: string }[] = [];
  const summaries = new Map<string, { text: string; source: 'rule' | 'workers_ai' }>();
  for (const a of batch.alerts) {
    const isNew = !existingAlerts.has(a.id);
    const summary = a.ai_summary ?? ruleSummary(a);
    const summarySource = a.ai_summary ? (a.ai_summary_source ?? 'rule') : 'rule';
    if (isNew) {
      newAlerts.push({ id: a.id, severity: a.severity, type: a.type, title: a.title });
      summaries.set(a.id, { text: summary, source: summarySource });
    }
    // 重复推送只刷新指标，绝不覆盖运维已设置的 status / note
    stmts.push(
      db
        .prepare(
          `INSERT INTO anomaly_alerts (id,type,severity,subject_type,subject_id,title,metric,z_score,baseline_mean,observed_value,surge_ratio,status,ai_summary,ai_summary_source,simulated,triggered_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?)
           ON CONFLICT(id) DO UPDATE SET severity=excluded.severity, z_score=excluded.z_score, baseline_mean=excluded.baseline_mean,
             observed_value=excluded.observed_value, surge_ratio=excluded.surge_ratio, title=excluded.title`
        )
        .bind(
          a.id, a.type, a.severity, a.subject_type, a.subject_id, a.title, a.metric, a.z_score, a.baseline_mean, a.observed_value,
          a.surge_ratio, a.status ?? 'active', summary, summarySource, a.triggered_at
        )
    );
  }

  for (const s of batch.sources) {
    stmts.push(
      db
        .prepare(
          `UPDATE sources SET health_status=?, circuit_state=?, last_success_at=COALESCE(?, last_success_at),
             last_error_at=COALESCE(?, last_error_at), last_error_message=?, consecutive_failures=? WHERE id=?`
        )
        .bind(s.health_status, s.circuit_state, s.last_success_at, s.last_error_at, s.last_error_message, s.consecutive_failures, s.id)
    );
  }

  const inserted = batch.items.filter((i) => !existingFp.has(i.fingerprint)).length;
  const updated = batch.items.length - inserted;

  if (batch.run) {
    const r = batch.run;
    const errorRate = r.fetched_count > 0 ? Math.min(1, r.error_count / r.fetched_count) : r.error_count > 0 ? 1 : 0;
    stmts.push(
      db
        .prepare(
          `INSERT INTO crawl_runs (id,source_id,trigger,status,started_at,finished_at,duration_ms,fetched_count,inserted_count,duplicate_count,error_count,error_rate,bytes_raw,bytes_content,etl_ms_per_10k,note)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET status=excluded.status, finished_at=excluded.finished_at, duration_ms=excluded.duration_ms,
             fetched_count=excluded.fetched_count, inserted_count=excluded.inserted_count, duplicate_count=excluded.duplicate_count,
             error_count=excluded.error_count, error_rate=excluded.error_rate, bytes_raw=excluded.bytes_raw,
             bytes_content=excluded.bytes_content, etl_ms_per_10k=excluded.etl_ms_per_10k, note=excluded.note`
        )
        .bind(
          r.id ?? batch.batch_id, r.source_id, r.trigger, r.status, r.started_at, r.finished_at, r.duration_ms, r.fetched_count,
          r.inserted_count ?? inserted, r.duplicate_count, r.error_count, errorRate, r.bytes_raw, r.bytes_content, r.etl_ms_per_10k, r.note
        )
    );
  }

  // 刷新受影响数据源的累计条数
  const touchedSources = [...new Set(batch.items.map((i) => i.source_id))];
  for (const sid of touchedSources) {
    stmts.push(db.prepare(`UPDATE sources SET total_items=(SELECT COUNT(*) FROM news_items WHERE source_id=?) WHERE id=?`).bind(sid, sid));
  }

  // ── 4. D1 写入：每块一个事务；整体幂等，失败后整批重推安全 ─────────────────────
  for (const part of chunk(stmts, D1_BATCH_CHUNK)) {
    if (part.length > 0) await db.batch(part);
  }

  // ── 5. 事件 + 缓存失效（单次 KV 写）────────────────────────────────────────
  const at = nowIso();
  const events: SseEvent[] = [];
  if (batch.items.length > 0) events.push({ type: 'heat_update', batch_id: batch.batch_id, new_items: inserted, updated_items: updated, at });
  for (const a of newAlerts) {
    events.push({ type: 'alert', alert_id: a.id, severity: a.severity as 'P1', alert_type: a.type as 'burst_spike', title: a.title, simulated: false, at });
  }
  if (batch.run) events.push({ type: 'crawl_run', run_id: batch.run.id ?? batch.batch_id, source_id: batch.run.source_id, status: batch.run.status, at });
  const state = await bumpEpoch(env, events);

  // ── 6. 异步增强：高危告警升级为 Workers AI 摘要（失败静默保留规则摘要）────────────
  if (env.FEATURE_WORKERS_AI === 'true' && env.AI) {
    const hot = batch.alerts.filter((a) => a.severity !== 'P3' && !a.ai_summary && summaries.has(a.id)).slice(0, 5);
    if (hot.length > 0) {
      ctx.waitUntil(
        Promise.all(
          hot.map(async (a) => {
            const res = await summarizeAlert(env, a);
            if (res.source === 'workers_ai') {
              await env.DB.prepare('UPDATE anomaly_alerts SET ai_summary=?, ai_summary_source=? WHERE id=?').bind(res.text, res.source, a.id).run();
            }
          })
        ).then(() => undefined, () => undefined)
      );
    }
  }

  return {
    batch_id: batch.batch_id,
    items_inserted: inserted,
    items_updated: updated,
    topics_upserted: batch.topics.length,
    snapshots_upserted: batch.snapshots.length,
    alerts_new: newAlerts.length,
    alerts_updated: batch.alerts.length - newAlerts.length,
    r2_objects_written: r2Written,
    warnings,
    epoch: state.epoch
  };
}

/** 用于健康检查：最近一次入库时间 */
export async function lastIngestAt(db: D1Database): Promise<string | null> {
  const row = await first<{ at: string | null }>(db, 'SELECT MAX(last_seen_at) AS at FROM news_items');
  return row?.at ?? null;
}
