import { z } from 'zod';
import { alertStatusSchema, alertTypeSchema, categorySchema, hex, idSchema, isoUtc, sentimentSchema, severitySchema, sourceIdSchema } from './common';

/**
 * Ingestion 批次契约（POST /api/ingest/batches）。
 * 约束：
 *  - 一个批次 ≤ INGEST_MAX_ITEMS 条（默认 30，受 Free Tier 子请求上限 50 约束：每条正文 1 次 R2 put）
 *  - id 必须 = fingerprint.slice(0, 24)（确定性 ID → R2 key 与 D1 行幂等）
 *  - 所有字符串字段设置长度上限，防止异常大载荷拖垮 D1
 */

export const newsItemInput = z
  .object({
    id: idSchema,
    fingerprint: hex(64),
    content_hash: hex(64),
    simhash: hex(16),
    source_id: sourceIdSchema,
    source_item_id: z.string().max(200).nullable().default(null),
    url: z.string().url().max(2000),
    title: z.string().min(1).max(500),
    summary: z.string().max(2000).nullable().default(null),
    category: categorySchema.default('other'),
    author: z.string().max(200).nullable().default(null),
    published_at: isoUtc,
    first_seen_at: isoUtc,
    last_seen_at: isoUtc,
    heat: z.number().int().min(0).max(100_000_000),
    rank_current: z.number().int().min(1).max(10_000).nullable().default(null),
    rank_best: z.number().int().min(1).max(10_000).nullable().default(null),
    sentiment_score: z.number().min(-1).max(1),
    sentiment_label: sentimentSchema,
    entities: z.array(z.string().max(60)).max(30).default([]),
    /** jieba 预分词后以空格连接的标题词元，用于 FTS5 */
    title_tokens: z.string().max(1500).default(''),
    topic_id: z.string().max(64).nullable().default(null),
    comment_count: z.number().int().min(0).default(0),
    /** 清洗后的正文 Markdown（含评论抽样）；Worker 负责写入 R2 articles/{id}.md */
    content_md: z.string().max(200_000).nullable().default(null),
    /** 已通过 PUT /api/ingest/objects 直传的 R2 键（封面图） */
    r2_image_key: z.string().max(200).nullable().default(null)
  })
  .refine((v) => v.id === v.fingerprint.slice(0, 24), { message: 'id 必须等于 fingerprint 前 24 位', path: ['id'] });

export const snapshotInput = z.object({
  subject_type: z.enum(['item', 'topic']),
  subject_id: z.string().min(1).max(64),
  source_id: z.union([sourceIdSchema, z.literal('_all')]).default('_all'),
  granularity: z.enum(['minute', 'hour']),
  bucket_start: isoUtc,
  heat: z.number().int().min(0),
  rank: z.number().int().min(1).nullable().default(null),
  slope: z.number().nullable().default(null)
});

export const topicInput = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(200),
  keywords: z.array(z.object({ term: z.string().max(60), weight: z.number() })).max(30).default([]),
  item_count: z.number().int().min(0),
  platform_count: z.number().int().min(0),
  resonance_index: z.number().min(0).max(100),
  heat_total: z.number().int().min(0),
  sentiment_avg: z.number().min(-1).max(1),
  first_seen_at: isoUtc,
  last_seen_at: isoUtc,
  summary: z.string().max(600).nullable().default(null),
  summary_source: z.enum(['workers_ai', 'rule']).nullable().default(null)
});

export const alertInput = z.object({
  id: z.string().min(1).max(64),
  type: alertTypeSchema,
  severity: severitySchema,
  subject_type: z.enum(['item', 'topic']),
  subject_id: z.string().min(1).max(64),
  title: z.string().min(1).max(500),
  metric: z.string().min(1).max(60),
  z_score: z.number().nullable().default(null),
  baseline_mean: z.number().nullable().default(null),
  observed_value: z.number(),
  surge_ratio: z.number().nullable().default(null),
  ai_summary: z.string().max(600).nullable().default(null),
  ai_summary_source: z.enum(['workers_ai', 'rule']).nullable().default(null),
  triggered_at: isoUtc,
  status: alertStatusSchema.optional()
});

export const sourceHealthInput = z.object({
  id: sourceIdSchema,
  health_status: z.enum(['healthy', 'degraded', 'down', 'unknown']),
  circuit_state: z.enum(['closed', 'open', 'half_open']),
  last_success_at: isoUtc.nullable().default(null),
  last_error_at: isoUtc.nullable().default(null),
  last_error_message: z.string().max(500).nullable().default(null),
  consecutive_failures: z.number().int().min(0).default(0)
});

export const runInput = z.object({
  /** 多个 Ingestion 批次可归属同一采集任务；缺省时 run.id = batch_id */
  id: z.string().regex(/^[A-Za-z0-9_-]{6,64}$/).optional(),
  /** 缺省由 Worker 按本批次实际写入计算 */
  inserted_count: z.number().int().min(0).optional(),
  source_id: sourceIdSchema.nullable().default(null),
  trigger: z.enum(['schedule', 'manual', 'backfill']),
  status: z.enum(['running', 'success', 'partial', 'failed']),
  started_at: isoUtc,
  finished_at: isoUtc.nullable().default(null),
  duration_ms: z.number().int().min(0).nullable().default(null),
  fetched_count: z.number().int().min(0).default(0),
  duplicate_count: z.number().int().min(0).default(0),
  error_count: z.number().int().min(0).default(0),
  bytes_raw: z.number().int().min(0).default(0),
  bytes_content: z.number().int().min(0).default(0),
  etl_ms_per_10k: z.number().min(0).nullable().default(null),
  note: z.string().max(500).nullable().default(null)
});

export const batchInput = z.object({
  batch_id: z.string().regex(/^[A-Za-z0-9_-]{6,64}$/),
  /** 批次内条目默认归属的原始报文 R2 键（已通过对象通道上传） */
  r2_raw_key: z.string().max(200).nullable().default(null),
  items: z.array(newsItemInput).max(500).default([]),
  snapshots: z.array(snapshotInput).max(1500).default([]),
  topics: z.array(topicInput).max(200).default([]),
  alerts: z.array(alertInput).max(100).default([]),
  sources: z.array(sourceHealthInput).max(20).default([]),
  run: runInput.optional()
});

export type BatchInput = z.infer<typeof batchInput>;
export type NewsItemInput = z.infer<typeof newsItemInput>;
