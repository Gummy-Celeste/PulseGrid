/**
 * @pulsegrid/shared-types
 * ─────────────────────────────────────────────────────────────────────────
 * 单一事实来源（Single Source of Truth）：
 *   · 与 apps/edge-api/migrations/*.sql 的 D1 列一一对应的行类型
 *   · 前端 / 边缘 API / 爬虫（Python 侧通过 JSON Schema 镜像）共同遵守的枚举
 *   · SSE 事件契约
 *
 * 命名约定：数据库列 snake_case（Row 类型）；对外 API 的 DTO 同样沿用 snake_case，
 * 避免两端 camelCase 映射带来的隐性 bug。
 */

/* ───────────────────────────── 枚举与常量 ───────────────────────────── */

/** 数据源 ID（sources.id）。Phase 2 将逐一实测稳定性，最终保留 ≥ 6 个。 */
export const SOURCE_IDS = [
  'thepaper', //  澎湃新闻 · 热点
  'baidu', //     百度热搜
  'weibo', //     微博热搜（公开聚合接口）
  'zhihu', //     知乎热榜（公开聚合接口）
  'kr36', //      36氪 快讯 / RSS
  'ithome', //    IT之家 RSS
  'chinanews', // 中新网 RSS 频道
  'bbc', //       BBC News RSS
  'hackernews', // Hacker News (Firebase API)
] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

/** 源类型：热榜型（带排名，可做 Rank Velocity）/ 流型（RSS 时间线，仅发布时间序） */
export type SourceKind = 'ranking' | 'feed';

export const CATEGORIES = [
  'society', //   社会
  'politics', //  时政
  'finance', //   财经
  'tech', //      科技
  'entertainment', // 娱乐
  'sports', //    体育
  'world', //     国际
  'other',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const SENTIMENT_LABELS = ['negative', 'neutral', 'positive'] as const;
export type SentimentLabel = (typeof SENTIMENT_LABELS)[number];

/** 四维异常引擎 */
export const ALERT_TYPES = [
  'burst_spike', //          热度爆发（Modified Z-Score / EWMA 残差）
  'rank_velocity', //        排名跃升 / 空降 Top5
  'cross_platform', //       跨平台共振
  'sentiment_shock', //      负面舆情骤升
] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export const SEVERITIES = ['P1', 'P2', 'P3'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const ALERT_STATUSES = ['active', 'acknowledged', 'resolved'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

export const SNAPSHOT_GRANULARITIES = ['minute', 'hour'] as const;
export type SnapshotGranularity = (typeof SNAPSHOT_GRANULARITIES)[number];

export type CrawlRunStatus = 'running' | 'success' | 'partial' | 'failed';
export type CircuitState = 'closed' | 'open' | 'half_open';

/** 异常引擎阈值配置（默认值；可通过告警规则中心存储在 KV `cfg:rules` 动态覆盖） */
export interface AnomalyRulesConfig {
  burst: { modifiedZ: number; growthPct: number; windowMinutes: number; ewmaAlpha: number };
  rankVelocity: { jump: number; topN: number };
  crossPlatform: { minPlatforms: number; windowMinutes: number };
  sentimentShock: { heatTopPct: number; negativeDeltaPct: number };
}

export const ANOMALY_DEFAULTS: AnomalyRulesConfig = {
  burst: { modifiedZ: 3.5, growthPct: 300, windowMinutes: 120, ewmaAlpha: 0.3 },
  rankVelocity: { jump: 15, topN: 5 },
  crossPlatform: { minPlatforms: 3, windowMinutes: 120 },
  sentimentShock: { heatTopPct: 20, negativeDeltaPct: 25 },
};

/* ───────────────────────────── D1 行类型 ───────────────────────────── */
/* JSON 列在 D1 中以 TEXT 存储；Row 类型保持“落库形态”，解析后的形态见 *Parsed。 */

export interface SourceRow {
  id: SourceId;
  name: string;
  kind: SourceKind;
  homepage_url: string;
  endpoint_url: string;
  enabled: 0 | 1;
  health_status: 'healthy' | 'degraded' | 'down' | 'unknown';
  circuit_state: CircuitState;
  last_success_at: string | null; // UTC ISO-8601
  last_error_at: string | null;
  last_error_message: string | null;
  consecutive_failures: number;
  total_items: number;
  created_at: string;
}

export interface NewsItemRow {
  seq?: number; //                  D1 自增主键（映射 FTS5 rowid）
  id: string; //                    fingerprint 前 24 位 hex：确定性 ID，与 R2 key 同名
  fingerprint: string; //           SHA-256(source_id + ':' + 规范化标题) —— 同源唯一键
  content_hash: string; //          SHA-256(规范化标题 + 正文前 N 字) —— 跨源内容指纹
  simhash: string; //               64-bit SimHash 的 hex，近似去重
  source_id: SourceId;
  source_item_id: string | null; // 源站原始 ID
  url: string;
  title: string;
  summary: string | null;
  category: Category;
  author: string | null;
  published_at: string; //          UTC ISO-8601
  first_seen_at: string;
  last_seen_at: string;
  heat: number; //                  当前归一化热度（0–1_000_000）
  rank_current: number | null;
  rank_best: number | null;
  sentiment_score: number; //       [-1, 1]
  sentiment_label: SentimentLabel;
  entities_json: string; //         JSON: string[] 关键词 / 实体（TF-IDF 提取）
  topic_id: string | null; //       → topic_clusters.id
  comment_count: number;
  r2_raw_key: string | null; //     raw/{date}/{source}/{batch_id}.json.gz
  r2_content_key: string | null; // articles/{item_id}.md
  r2_image_key: string | null; //   media/{item_id}.{webp|jpg}
  content_chars: number; //         正文字数（统计“非结构化体量”）
  has_body: 0 | 1;
}

export interface HeatSnapshotRow {
  id: number;
  subject_type: 'item' | 'topic';
  subject_id: string; //            news_items.id 或 topic_clusters.id
  source_id: SourceId | '_all'; //  topic 维度或跨源汇总使用 '_all'以保证 UNIQUE 约束生效
  granularity: SnapshotGranularity;
  bucket_start: string; //          UTC ISO-8601，已按粒度对齐
  heat: number;
  rank: number | null;
  slope: number | null; //          相对前一桶的热度斜率
  sample_count: number;
}

export interface TopicClusterRow {
  id: string;
  label: string; //                 簇标签（Top-3 TF-IDF 关键词拼接）
  keywords_json: string; //         JSON: {term: string; weight: number}[]
  item_count: number;
  platform_count: number; //        参与的不同平台数
  resonance_index: number; //       跨平台共振指数 [0, 100]
  heat_total: number;
  sentiment_avg: number;
  first_seen_at: string;
  last_seen_at: string;
  summary: string | null; //        Workers AI 或规则摘要
  summary_source: 'workers_ai' | 'rule' | null;
}

export interface AnomalyAlertRow {
  id: string;
  type: AlertType;
  severity: Severity;
  subject_type: 'item' | 'topic';
  subject_id: string;
  title: string; //                 冗余存储，列表免联表
  metric: string; //                触发指标名，如 heat / rank / platform_count / neg_ratio
  z_score: number | null; //        Modified Z-Score（非 burst 类为 null）
  baseline_mean: number | null;
  observed_value: number;
  surge_ratio: number | null; //    突增倍率（观测 / 基线）
  status: AlertStatus;
  note: string | null; //           处置备注
  ai_summary: string | null;
  ai_summary_source: 'workers_ai' | 'rule' | null;
  simulated: 0 | 1; //              [模拟演练模式] 注入的告警，UI 必须显著标注
  triggered_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
}

export interface CrawlRunRow {
  id: string; //                    batch_id
  source_id: SourceId | null; //    null 表示全量编排批次
  trigger: 'schedule' | 'manual' | 'backfill';
  status: CrawlRunStatus;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  fetched_count: number;
  inserted_count: number;
  duplicate_count: number;
  error_count: number;
  error_rate: number; //            [0, 1]
  bytes_raw: number;
  bytes_content: number;
  etl_ms_per_10k: number | null; // 每万条 ETL 耗时（报告指标）
  note: string | null;
}

/* ───────────────────────────── SSE 事件契约 ───────────────────────────── */

export interface SseHelloEvent { type: 'hello'; server_time: string; client_id: string }
export interface SseHeatUpdateEvent { type: 'heat_update'; batch_id: string; new_items: number; updated_items: number; at: string }
export interface SseAlertEvent { type: 'alert'; alert_id: string; severity: Severity; alert_type: AlertType; title: string; simulated: boolean; at: string }
export interface SseCrawlEvent { type: 'crawl_run'; run_id: string; source_id: SourceId | null; status: CrawlRunStatus; at: string }
export interface SseHeartbeatEvent { type: 'ping'; at: string }
export type SseEvent = SseHelloEvent | SseHeatUpdateEvent | SseAlertEvent | SseCrawlEvent | SseHeartbeatEvent;

/** API 统一信封 */
export interface ApiOk<T> { ok: true; data: T; meta?: { cache: 'HIT' | 'MISS' | 'BYPASS'; took_ms: number; next_cursor?: string | null } }
export interface ApiErr { ok: false; error: { code: string; message: string; details?: unknown } }
export type ApiResponse<T> = ApiOk<T> | ApiErr;

/** Ingestion API 签名协议（HMAC-SHA256）：signature = hex(HMAC(secret, `${timestamp}.${nonce}.${METHOD}.${path}.${sha256(body)}`)) */
export const INGEST_HEADERS = {
  timestamp: 'x-pg-timestamp',
  nonce: 'x-pg-nonce',
  signature: 'x-pg-signature',
  batchId: 'x-pg-batch-id',
} as const;
