import type { SseEvent } from '@pulsegrid/shared-types';
import type { BatchInput, NewsItemInput } from '../schemas/ingest';
import { allInWithMeta, allWithMeta, chunk, first, nowIso } from '../storage/d1';
import { bumpEpoch, readState } from '../storage/kv';
import { keys, putObject } from '../storage/r2';
import type { Env } from '../types';
import { ruleSummary, summarizeAlert } from './ai-summary';

export interface IngestResult {
  batch_id: string;
  /** 汇总计数（items + topics + snapshots + alerts） */
  received: number;
  skipped: number;
  inserted: number;
  updated: number;
  /** 分实体明细（向下兼容旧版字段） */
  items_received: number;
  items_inserted: number;
  items_updated: number;
  items_skipped: number;
  topics_upserted: number;
  topics_skipped: number;
  snapshots_upserted: number;
  snapshots_skipped: number;
  alerts_new: number;
  alerts_updated: number;
  alerts_skipped: number;
  /** D1 实际读写配额消耗统计 */
  d1_rows_written: number;
  d1_rows_read: number;
  d1_changes: number;
  r2_objects_written: number;
  warnings: string[];
  epoch: number;
}

const ARTICLE_PUT_CONCURRENCY = 6;
const D1_BATCH_CHUNK = 400;
/** 归一化热度抖动容差：低于此差值且无其他核心字段变化时跳过更新，保护 D1 每日 10 万行写配额 */
const HEAT_DIFF_EPSILON = 500;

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

interface ExistingTopicRow {
  id: string;
  label: string;
  item_count: number;
  platform_count: number;
  resonance_index: number;
  heat_total: number;
}

interface ExistingItemRow {
  seq: number;
  id: string;
  fingerprint: string;
  content_hash: string;
  title: string;
  heat: number;
  rank_current: number | null;
  rank_best: number | null;
  entities_json: string;
  topic_id: string | null;
  comment_count: number;
  r2_raw_key: string | null;
  r2_content_key: string | null;
  r2_image_key: string | null;
  content_chars: number;
  has_body: number;
}

interface ExistingSnapshotRow {
  id: number;
  subject_type: string;
  subject_id: string;
  source_id: string;
  granularity: string;
  bucket_start: string;
  heat: number;
  rank: number | null;
}

interface ExistingAlertRow {
  id: string;
  severity: string;
  z_score: number | null;
  observed_value: number;
  surge_ratio: number | null;
  title: string;
}

interface ExistingSourceRow {
  id: string;
  health_status: string;
  circuit_state: string;
  consecutive_failures: number;
  last_error_message: string | null;
  last_success_at: string | null;
}

const snapKeyOf = (s: {
  subject_type: string;
  subject_id: string;
  source_id: string;
  granularity: string;
  bucket_start: string;
}) => `${s.subject_type}|${s.subject_id}|${s.source_id}|${s.granularity}|${s.bucket_start}`;

export async function ingestBatch(
  env: Env,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  batch: BatchInput
): Promise<IngestResult> {
  const warnings: string[] = [];
  const db = env.DB;
  let d1RowsRead = 0;
  let d1RowsWritten = 0;
  let d1Changes = 0;

  // ── 1. 先读后写（利用 D1 免费版每日 500 万行高读额度，过滤未变化记录）────────────
  const fingerprints = batch.items.map((i) => i.fingerprint);
  const existingItemsQuery = await allInWithMeta<ExistingItemRow>(
    db,
    (ph) =>
      `SELECT seq, id, fingerprint, content_hash, title, heat, rank_current, rank_best,
              entities_json, topic_id, comment_count, r2_raw_key, r2_content_key, r2_image_key,
              content_chars, has_body
       FROM news_items WHERE fingerprint IN (${ph})`,
    fingerprints
  );
  d1RowsRead += existingItemsQuery.rowsRead;
  const existingItemByFp = new Map(existingItemsQuery.results.map((r) => [r.fingerprint, r]));

  const topicIds = batch.topics.map((t) => t.id);
  const existingTopicsQuery = await allInWithMeta<ExistingTopicRow>(
    db,
    (ph) => `SELECT id, label, item_count, platform_count, resonance_index, heat_total FROM topic_clusters WHERE id IN (${ph})`,
    topicIds
  );
  d1RowsRead += existingTopicsQuery.rowsRead;
  const existingTopicById = new Map(existingTopicsQuery.results.map((t) => [t.id, t]));

  const alertIds = batch.alerts.map((a) => a.id);
  const existingAlertsQuery = await allInWithMeta<ExistingAlertRow>(
    db,
    (ph) => `SELECT id, severity, z_score, observed_value, surge_ratio, title FROM anomaly_alerts WHERE id IN (${ph})`,
    alertIds
  );
  d1RowsRead += existingAlertsQuery.rowsRead;
  const existingAlertById = new Map(existingAlertsQuery.results.map((a) => [a.id, a]));

  const batchTopicIds = new Set(topicIds);
  const referencedTopics = [
    ...new Set(batch.items.map((i) => i.topic_id).filter((t): t is string => !!t && !batchTopicIds.has(t)))
  ];
  const knownTopicsQuery = await allInWithMeta<{ id: string }>(
    db,
    (ph) => `SELECT id FROM topic_clusters WHERE id IN (${ph})`,
    referencedTopics
  );
  d1RowsRead += knownTopicsQuery.rowsRead;
  const knownTopics = new Set(knownTopicsQuery.results.map((r) => r.id));

  // 批次内快照先按唯一键去重，再批量预读已存在快照
  const dedupedSnapsMap = new Map<string, BatchInput['snapshots'][number]>();
  for (const s of batch.snapshots) {
    dedupedSnapsMap.set(snapKeyOf(s), s);
  }
  const dedupedSnaps = [...dedupedSnapsMap.values()];
  const intraBatchSnapSkipped = batch.snapshots.length - dedupedSnaps.length;

  const existingSnapByKey = new Map<string, ExistingSnapshotRow>();
  if (dedupedSnaps.length > 0) {
    const snapSubjectIds = [...new Set(dedupedSnaps.map((s) => s.subject_id))];
    const minBucket = dedupedSnaps.reduce(
      (min, s) => (s.bucket_start < min ? s.bucket_start : min),
      dedupedSnaps[0]!.bucket_start
    );
    const snapQuery = await allInWithMeta<ExistingSnapshotRow>(
      db,
      (ph) =>
        `SELECT id, subject_type, subject_id, source_id, granularity, bucket_start, heat, rank
         FROM heat_snapshots
         WHERE subject_type IN ('item', 'topic') AND subject_id IN (${ph}) AND bucket_start >= ?`,
      snapSubjectIds,
      [minBucket],
      75
    );
    d1RowsRead += snapQuery.rowsRead;
    for (const row of snapQuery.results) {
      existingSnapByKey.set(snapKeyOf(row), row);
    }
  }

  // ── 2. R2：仅对新增或正文哈希发生变化的条目上传 Markdown（同时省 R2 PUT 与子请求）──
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
  const toUploadBody = batch.items.filter((it) => {
    if (!it.content_md || it.content_md.trim().length === 0) return false;
    const ex = existingItemByFp.get(it.fingerprint);
    return !ex || !ex.has_body || ex.content_hash !== it.content_hash;
  });

  for (const group of chunk(toUploadBody, ARTICLE_PUT_CONCURRENCY)) {
    await Promise.all(
      group.map(async (it) => {
        const key = keys.article(it.id);
        await putObject(env.LAKE, key, composeArticle(it), 'text/markdown; charset=utf-8', { source: it.source_id });
        contentKeys.set(it.id, key);
        r2Written++;
      })
    );
  }

  // ── 3. 组装最小必要 D1 写语句（0 处 INSERT OR REPLACE；未变化记录 0 写入）────────
  const stmts: D1PreparedStatement[] = [];

  let topicsInserted = 0;
  let topicsUpdated = 0;
  let topicsSkipped = 0;

  for (const t of batch.topics) {
    const ex = existingTopicById.get(t.id);
    if (!ex) {
      topicsInserted++;
      stmts.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO topic_clusters
               (id,label,keywords_json,item_count,platform_count,resonance_index,heat_total,sentiment_avg,first_seen_at,last_seen_at,summary,summary_source)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
          )
          .bind(
            t.id,
            t.label,
            JSON.stringify(t.keywords),
            t.item_count,
            t.platform_count,
            t.resonance_index,
            t.heat_total,
            t.sentiment_avg,
            t.first_seen_at,
            t.last_seen_at,
            t.summary,
            t.summary_source
          )
      );
      continue;
    }

    const changed =
      ex.label !== t.label ||
      ex.item_count !== t.item_count ||
      ex.platform_count !== t.platform_count ||
      Math.abs(ex.resonance_index - t.resonance_index) >= 0.05 ||
      Math.abs(ex.heat_total - t.heat_total) >= HEAT_DIFF_EPSILON;

    if (!changed) {
      topicsSkipped++;
      continue;
    }

    topicsUpdated++;
    stmts.push(
      db
        .prepare(
          `UPDATE topic_clusters
           SET label=?, keywords_json=?, item_count=?, platform_count=?, resonance_index=?,
               heat_total=?, sentiment_avg=?, last_seen_at=?,
               summary=COALESCE(?, summary), summary_source=COALESCE(?, summary_source)
           WHERE id=?`
        )
        .bind(
          t.label,
          JSON.stringify(t.keywords),
          t.item_count,
          t.platform_count,
          t.resonance_index,
          t.heat_total,
          t.sentiment_avg,
          t.last_seen_at,
          t.summary,
          t.summary_source,
          t.id
        )
    );
  }

  let itemsInserted = 0;
  let itemsUpdated = 0;
  let itemsSkipped = 0;
  const insertedSources = new Set<string>();

  for (const it of batch.items) {
    let topicId = it.topic_id;
    if (topicId && !batchTopicIds.has(topicId) && !knownTopics.has(topicId)) {
      warnings.push(`条目 ${it.id} 引用了未知话题 ${topicId}，已置空`);
      topicId = null;
    }
    const imageKey = it.r2_image_key && MEDIA_KEY_RE.exec(it.r2_image_key)?.[1] === it.id ? it.r2_image_key : null;
    if (it.r2_image_key && !imageKey) warnings.push(`条目 ${it.id} 的封面键不合法，已忽略`);

    const hasIncomingBody = Boolean(it.content_md && it.content_md.trim().length > 0);
    const ex = existingItemByFp.get(it.fingerprint);
    const entitiesJson = JSON.stringify(it.entities);

    if (!ex) {
      itemsInserted++;
      insertedSources.add(it.source_id);
      const contentKey = contentKeys.get(it.id) ?? null;
      const contentChars = it.content_md?.length ?? 0;

      stmts.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO news_items
               (id,fingerprint,content_hash,simhash,source_id,source_item_id,url,title,summary,category,author,
                published_at,first_seen_at,last_seen_at,heat,rank_current,rank_best,sentiment_score,sentiment_label,
                entities_json,topic_id,comment_count,r2_raw_key,r2_content_key,r2_image_key,content_chars,has_body)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
          )
          .bind(
            it.id,
            it.fingerprint,
            it.content_hash,
            it.simhash,
            it.source_id,
            it.source_item_id,
            it.url,
            it.title,
            it.summary,
            it.category,
            it.author,
            it.published_at,
            it.first_seen_at,
            it.last_seen_at,
            it.heat,
            it.rank_current,
            it.rank_best,
            it.sentiment_score,
            it.sentiment_label,
            entitiesJson,
            topicId,
            it.comment_count,
            rawKey,
            contentKey,
            imageKey,
            contentChars,
            contentKey ? 1 : 0
          )
      );

      // FTS5：仅新条目插入一次，使用 NOT EXISTS 替代 INSERT OR REPLACE，消除倒排影子表重写放大
      stmts.push(
        db
          .prepare(
            `INSERT INTO news_fts (rowid, title_tokens, entity_tokens)
             SELECT seq, ?, ? FROM news_items n
             WHERE n.id = ? AND NOT EXISTS (SELECT 1 FROM news_fts WHERE rowid = n.seq)`
          )
          .bind(it.title_tokens || it.title, it.entities.join(' '), it.id)
      );
      continue;
    }

    const heatChanged = Math.abs(it.heat - ex.heat) >= HEAT_DIFF_EPSILON;
    const rankChanged = (it.rank_current ?? null) !== (ex.rank_current ?? null);
    const titleOrEntityChanged = it.title !== ex.title || entitiesJson !== ex.entities_json;
    const contentChanged = it.content_hash !== ex.content_hash || titleOrEntityChanged;
    const gainedBody = !ex.has_body && hasIncomingBody;
    const gainedImage = !ex.r2_image_key && imageKey !== null;
    const topicChanged = topicId !== null && topicId !== ex.topic_id;
    const commentsGrew = it.comment_count > ex.comment_count;

    if (
      !heatChanged &&
      !rankChanged &&
      !contentChanged &&
      !gainedBody &&
      !gainedImage &&
      !topicChanged &&
      !commentsGrew
    ) {
      itemsSkipped++;
      continue;
    }

    itemsUpdated++;
    const contentKey = contentKeys.get(it.id) ?? ex.r2_content_key;
    const contentChars = Math.max(ex.content_chars, it.content_md?.length ?? 0);
    const nextRankBest =
      it.rank_best === null
        ? ex.rank_best
        : ex.rank_best === null
          ? it.rank_best
          : Math.min(ex.rank_best, it.rank_best);

    stmts.push(
      db
        .prepare(
          `UPDATE news_items
           SET last_seen_at=?, heat=?, rank_current=?, rank_best=?, title=?,
               summary=COALESCE(?, summary), category=?, sentiment_score=?, sentiment_label=?,
               entities_json=?, topic_id=COALESCE(?, topic_id), comment_count=?,
               r2_raw_key=COALESCE(?, r2_raw_key), r2_content_key=COALESCE(?, r2_content_key),
               r2_image_key=COALESCE(?, r2_image_key), content_chars=?, has_body=?
           WHERE seq=?`
        )
        .bind(
          it.last_seen_at,
          it.heat,
          it.rank_current,
          nextRankBest,
          it.title,
          it.summary,
          it.category,
          it.sentiment_score,
          it.sentiment_label,
          entitiesJson,
          topicId,
          Math.max(ex.comment_count, it.comment_count),
          rawKey,
          contentKey,
          imageKey,
          contentChars,
          contentKey || ex.has_body ? 1 : 0,
          ex.seq
        )
    );

    // 仅当标题或实体关键词真变化时才同步 FTS5（常规热度/排名刷新完全不触碰 FTS5）
    if (titleOrEntityChanged) {
      stmts.push(db.prepare('DELETE FROM news_fts WHERE rowid = ?').bind(ex.seq));
      stmts.push(
        db
          .prepare('INSERT INTO news_fts (rowid, title_tokens, entity_tokens) VALUES (?, ?, ?)')
          .bind(ex.seq, it.title_tokens || it.title, it.entities.join(' '))
      );
    }
  }

  const curHourBucket = `${new Date().toISOString().slice(0, 13)}:00:00.000Z`;
  let snapshotsInserted = 0;
  let snapshotsUpdated = 0;
  let snapshotsSkipped = intraBatchSnapSkipped;

  for (const s of dedupedSnaps) {
    const ex = existingSnapByKey.get(snapKeyOf(s));
    if (!ex) {
      snapshotsInserted++;
      stmts.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO heat_snapshots
               (subject_type,subject_id,source_id,granularity,bucket_start,heat,rank,slope)
             VALUES (?,?,?,?,?,?,?,?)`
          )
          .bind(s.subject_type, s.subject_id, s.source_id, s.granularity, s.bucket_start, s.heat, s.rank, s.slope)
      );
      continue;
    }

    // 历史小时桶一旦落库永不重刷；当前小时桶仅在热度或名次发生实质变化时更新
    const isPastBucket = s.granularity === 'hour' && s.bucket_start < curHourBucket;
    const unchanged = Math.abs(s.heat - ex.heat) < HEAT_DIFF_EPSILON && (s.rank ?? null) === (ex.rank ?? null);
    if (isPastBucket || unchanged) {
      snapshotsSkipped++;
      continue;
    }

    snapshotsUpdated++;
    stmts.push(
      db
        .prepare('UPDATE heat_snapshots SET heat=?, rank=?, slope=?, sample_count=sample_count+1 WHERE id=?')
        .bind(s.heat, s.rank, s.slope, ex.id)
    );
  }

  let alertsNew = 0;
  let alertsUpdated = 0;
  let alertsSkipped = 0;
  const newAlerts: { id: string; severity: string; type: string; title: string }[] = [];
  const summaries = new Map<string, { text: string; source: 'rule' | 'workers_ai' }>();

  for (const a of batch.alerts) {
    const ex = existingAlertById.get(a.id);
    if (!ex) {
      alertsNew++;
      const summary = a.ai_summary ?? ruleSummary(a);
      const summarySource = a.ai_summary ? (a.ai_summary_source ?? 'rule') : 'rule';
      newAlerts.push({ id: a.id, severity: a.severity, type: a.type, title: a.title });
      summaries.set(a.id, { text: summary, source: summarySource });
      stmts.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO anomaly_alerts
               (id,type,severity,subject_type,subject_id,title,metric,z_score,baseline_mean,observed_value,surge_ratio,status,ai_summary,ai_summary_source,simulated,triggered_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?)`
          )
          .bind(
            a.id,
            a.type,
            a.severity,
            a.subject_type,
            a.subject_id,
            a.title,
            a.metric,
            a.z_score,
            a.baseline_mean,
            a.observed_value,
            a.surge_ratio,
            a.status ?? 'active',
            summary,
            summarySource,
            a.triggered_at
          )
      );
      continue;
    }

    const changed =
      ex.severity !== a.severity ||
      ex.title !== a.title ||
      Math.abs(ex.observed_value - a.observed_value) >= HEAT_DIFF_EPSILON ||
      Math.abs((ex.z_score ?? 0) - (a.z_score ?? 0)) >= 0.05 ||
      Math.abs((ex.surge_ratio ?? 0) - (a.surge_ratio ?? 0)) >= 0.05;

    if (!changed) {
      alertsSkipped++;
      continue;
    }

    alertsUpdated++;
    // 仅刷新客观指标，绝不覆盖值班员已设置的 status / note
    stmts.push(
      db
        .prepare(
          `UPDATE anomaly_alerts
           SET severity=?, z_score=?, baseline_mean=?, observed_value=?, surge_ratio=?, title=?
           WHERE id=?`
        )
        .bind(a.severity, a.z_score, a.baseline_mean, a.observed_value, a.surge_ratio, a.title, a.id)
    );
  }

  if (batch.sources.length > 0) {
    const srcQuery = await allWithMeta<ExistingSourceRow>(
      db,
      'SELECT id, health_status, circuit_state, consecutive_failures, last_error_message, last_success_at FROM sources'
    );
    d1RowsRead += srcQuery.rowsRead;
    const existingSrcById = new Map(srcQuery.results.map((s) => [s.id, s]));

    for (const s of batch.sources) {
      const ex = existingSrcById.get(s.id);
      const prevTs = ex?.last_success_at ? Date.parse(ex.last_success_at) : 0;
      const nextTs = s.last_success_at ? Date.parse(s.last_success_at) : 0;
      const syncStale = nextTs > 0 && (!prevTs || nextTs - prevTs >= 15 * 60_000);
      const stateChanged =
        !ex ||
        ex.health_status !== s.health_status ||
        ex.circuit_state !== s.circuit_state ||
        ex.consecutive_failures !== s.consecutive_failures ||
        (ex.last_error_message ?? null) !== (s.last_error_message ?? null);

      if (!stateChanged && !syncStale) continue;

      stmts.push(
        db
          .prepare(
            `UPDATE sources
             SET health_status=?, circuit_state=?, last_success_at=COALESCE(?, last_success_at),
                 last_error_at=COALESCE(?, last_error_at), last_error_message=?, consecutive_failures=?
             WHERE id=?`
          )
          .bind(
            s.health_status,
            s.circuit_state,
            s.last_success_at,
            s.last_error_at,
            s.last_error_message,
            s.consecutive_failures,
            s.id
          )
      );
    }
  }

  if (batch.run) {
    const r = batch.run;
    const errorRate = r.fetched_count > 0 ? Math.min(1, r.error_count / r.fetched_count) : r.error_count > 0 ? 1 : 0;
    stmts.push(
      db
        .prepare(
          `INSERT INTO crawl_runs
             (id,source_id,trigger,status,started_at,finished_at,duration_ms,fetched_count,inserted_count,duplicate_count,error_count,error_rate,bytes_raw,bytes_content,etl_ms_per_10k,note)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET
             status=excluded.status, finished_at=excluded.finished_at, duration_ms=excluded.duration_ms,
             fetched_count=excluded.fetched_count, inserted_count=excluded.inserted_count,
             duplicate_count=excluded.duplicate_count, error_count=excluded.error_count,
             error_rate=excluded.error_rate, bytes_raw=excluded.bytes_raw, bytes_content=excluded.bytes_content,
             etl_ms_per_10k=excluded.etl_ms_per_10k, note=excluded.note`
        )
        .bind(
          r.id ?? batch.batch_id,
          r.source_id,
          r.trigger,
          r.status,
          r.started_at,
          r.finished_at,
          r.duration_ms,
          r.fetched_count,
          r.inserted_count ?? itemsInserted,
          r.duplicate_count,
          r.error_count,
          errorRate,
          r.bytes_raw,
          r.bytes_content,
          r.etl_ms_per_10k,
          r.note
        )
    );
  }

  // 仅当某数据源本批次真有新增条目时才刷新累计计数，杜绝每分片重复写 sources 表
  for (const sid of insertedSources) {
    stmts.push(
      db.prepare('UPDATE sources SET total_items=(SELECT COUNT(*) FROM news_items WHERE source_id=?) WHERE id=?').bind(sid, sid)
    );
  }

  // ── 4. D1 批量提交并汇总真实 rows_written / changes 配额指标 ──────────────────
  for (const part of chunk(stmts, D1_BATCH_CHUNK)) {
    if (part.length === 0) continue;
    const results = await db.batch(part);
    for (const res of results) {
      const meta = res.meta as { changes?: number; rows_written?: number; rows_read?: number } | undefined;
      const ch = meta?.changes ?? 0;
      d1Changes += ch;
      d1RowsWritten += meta?.rows_written ?? ch;
      d1RowsRead += meta?.rows_read ?? 0;
    }
  }

  // ── 5. 事件 + 缓存失效（无实质变更时跳过 KV 写入）────────────────────────────
  const at = nowIso();
  const events: SseEvent[] = [];
  if (itemsInserted > 0 || itemsUpdated > 0) {
    events.push({
      type: 'heat_update',
      batch_id: batch.batch_id,
      new_items: itemsInserted,
      updated_items: itemsUpdated,
      at
    });
  }
  for (const a of newAlerts) {
    events.push({
      type: 'alert',
      alert_id: a.id,
      severity: a.severity as 'P1',
      alert_type: a.type as 'burst_spike',
      title: a.title,
      simulated: false,
      at
    });
  }
  if (batch.run) {
    events.push({
      type: 'crawl_run',
      run_id: batch.run.id ?? batch.batch_id,
      source_id: batch.run.source_id,
      status: batch.run.status,
      at
    });
  }

  const state = stmts.length > 0 || events.length > 0 ? await bumpEpoch(env, events) : await readState(env);

  // ── 6. 异步增强：高危新告警升级为 Workers AI 摘要（失败静默保留规则摘要）──────
  if (env.FEATURE_WORKERS_AI === 'true' && env.AI) {
    const hot = batch.alerts.filter((a) => a.severity !== 'P3' && !a.ai_summary && summaries.has(a.id)).slice(0, 5);
    if (hot.length > 0) {
      ctx.waitUntil(
        Promise.all(
          hot.map(async (a) => {
            const res = await summarizeAlert(env, a);
            if (res.source === 'workers_ai') {
              await env.DB.prepare('UPDATE anomaly_alerts SET ai_summary=?, ai_summary_source=? WHERE id=?')
                .bind(res.text, res.source, a.id)
                .run();
            }
          })
        ).then(
          () => undefined,
          () => undefined
        )
      );
    }
  }

  const received = batch.items.length + batch.topics.length + batch.snapshots.length + batch.alerts.length;
  const skipped = itemsSkipped + topicsSkipped + snapshotsSkipped + alertsSkipped;
  const inserted = itemsInserted + topicsInserted + snapshotsInserted + alertsNew;
  const updated = itemsUpdated + topicsUpdated + snapshotsUpdated + alertsUpdated;

  return {
    batch_id: batch.batch_id,
    received,
    skipped,
    inserted,
    updated,
    items_received: batch.items.length,
    items_inserted: itemsInserted,
    items_updated: itemsUpdated,
    items_skipped: itemsSkipped,
    topics_upserted: topicsInserted + topicsUpdated,
    topics_skipped: topicsSkipped,
    snapshots_upserted: snapshotsInserted + snapshotsUpdated,
    snapshots_skipped: snapshotsSkipped,
    alerts_new: alertsNew,
    alerts_updated: alertsUpdated,
    alerts_skipped: alertsSkipped,
    d1_rows_written: d1RowsWritten,
    d1_rows_read: d1RowsRead,
    d1_changes: d1Changes,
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
