/**
 * Edge API 响应 DTO（与 apps/edge-api/src/routes/* 的实际输出逐字段对应；snake_case 保持不变）。
 */
import type {
  AlertStatus,
  AlertType,
  AnomalyRulesConfig,
  Category,
  SentimentLabel,
  Severity,
  SourceId
} from '@pulsegrid/shared-types';

export type { AlertStatus, AlertType, AnomalyRulesConfig, Category, SentimentLabel, Severity, SourceId };

export interface ApiMeta {
  cache: 'HIT' | 'MISS' | 'BYPASS';
  took_ms: number;
  next_cursor?: string | null;
}

export interface NewsListItem {
  id: string;
  source_id: SourceId;
  url: string;
  title: string;
  summary: string | null;
  category: Category;
  author: string | null;
  published_at: string;
  last_seen_at: string;
  heat: number;
  rank_current: number | null;
  rank_best: number | null;
  sentiment_score: number;
  sentiment_label: SentimentLabel;
  topic_id: string | null;
  comment_count: number;
  has_body: boolean;
  has_image: boolean;
  content_chars: number;
  alert_severity: Severity | null;
  spark: number[];
  delta_pct: number | null;
}

export interface BoardData {
  scope: string;
  window: string;
  generated_at: string;
  items: NewsListItem[];
}

export interface KpiData {
  generated_at: string;
  items: {
    total: number;
    new_1h: number;
    new_24h: number;
    with_body: number;
    with_image: number;
    content_chars: number;
    heat_total: number;
    sentiment_avg: number;
    neg: number;
    neu: number;
    pos: number;
    earliest: string | null;
    latest: string | null;
    last_ingest_at: string | null;
  };
  by_source: { source_id: SourceId; n: number }[];
  alerts: { active: Record<Severity, number>; by_status: Record<AlertStatus, number>; simulated_active: number };
  sources: { total: number; health: Record<string, number> };
  topics: { n: number; max_resonance: number | null; multi: number };
  last_run: { id: string; status: string; finished_at: string | null; etl_ms_per_10k: number | null } | null;
}

export interface AlertItem {
  id: string;
  type: AlertType;
  severity: Severity;
  subject_type: 'item' | 'topic';
  subject_id: string;
  title: string;
  metric: string;
  z_score: number | null;
  baseline_mean: number | null;
  observed_value: number;
  surge_ratio: number | null;
  status: AlertStatus;
  note: string | null;
  ai_summary: string | null;
  ai_summary_source: 'workers_ai' | 'rule' | null;
  simulated: boolean;
  triggered_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
}

export interface TopicBrief {
  id: string;
  label: string;
  platform_count: number;
  resonance_index: number;
  item_count: number;
  summary: string | null;
  summary_source: string | null;
}

export interface NewsDetail {
  id: string;
  source_id: SourceId;
  source_item_id: string | null;
  url: string;
  title: string;
  summary: string | null;
  category: Category;
  author: string | null;
  published_at: string;
  first_seen_at: string;
  last_seen_at: string;
  heat: number;
  rank_current: number | null;
  rank_best: number | null;
  sentiment_score: number;
  sentiment_label: SentimentLabel;
  entities: string[];
  topic_id: string | null;
  comment_count: number;
  r2_raw_key: string | null;
  r2_content_key: string | null;
  r2_image_key: string | null;
  content_chars: number;
  has_body: number;
  topic: TopicBrief | null;
  related: (NewsListItem & { spark?: number[] })[];
  alerts: AlertItem[];
  links: { content: string | null; raw: string | null; image: string | null };
}

export interface SeriesPoint {
  bucket_start: string;
  heat: number;
  rank?: number | null;
  slope?: number | null;
}

export interface TopicKeyword {
  term: string;
  weight: number;
}

export interface TopicCluster {
  id: string;
  label: string;
  keywords: TopicKeyword[];
  item_count: number;
  platform_count: number;
  resonance_index: number;
  heat_total: number;
  sentiment_avg: number;
  first_seen_at: string;
  last_seen_at: string;
  summary: string | null;
  summary_source: string | null;
}

export interface TopicDetail {
  topic: TopicCluster;
  items: NewsListItem[];
  per_platform: { source_id: SourceId; items: number; heat: number; first_at: string; last_at: string }[];
  series: SeriesPoint[];
  alerts: Pick<AlertItem, 'id' | 'type' | 'severity' | 'title' | 'status' | 'z_score' | 'surge_ratio' | 'simulated' | 'triggered_at'>[];
}

export interface TrendsData {
  window: string;
  granularity: string;
  since: string;
  snapshots: { bucket_start: string; source_id: string; heat: number; items: number }[];
  published_series: { bucket_start: string; source_id: SourceId; heat: number; items: number; sentiment_avg: number }[];
  anomalies: {
    id: string;
    type: AlertType;
    severity: Severity;
    title: string;
    observed_value: number;
    z_score: number | null;
    surge_ratio: number | null;
    simulated: boolean;
    triggered_at: string;
  }[];
}

export interface ResonanceData {
  clusters: (Omit<TopicCluster, 'first_seen_at' | 'summary' | 'summary_source'>)[];
  matrix: { topic_id: string; source_id: SourceId; item_count: number; heat_sum: number; sentiment_avg: number }[];
  platform_links: { source_a: SourceId; source_b: SourceId; shared_topics: number; shared_heat: number }[];
}

export interface FacetsData {
  by_source: { source_id: SourceId; count: number; with_body: number }[];
  by_category: { category: Category; count: number }[];
  by_sentiment: { sentiment_label: SentimentLabel; count: number }[];
  coverage: { total: number; with_body: number; with_raw: number; with_image: number; with_topic: number };
}

export interface SourceRecord {
  id: SourceId;
  name: string;
  kind: 'ranking' | 'feed';
  homepage_url: string;
  endpoint_url: string;
  enabled: number;
  health_status: 'healthy' | 'degraded' | 'down' | 'unknown';
  circuit_state: 'closed' | 'open' | 'half_open';
  last_success_at: string | null;
  last_error_at: string | null;
  last_error_message: string | null;
  consecutive_failures: number;
  total_items: number;
}

export interface CrawlRun {
  id: string;
  source_id: SourceId | null;
  trigger: 'schedule' | 'manual' | 'backfill';
  status: 'running' | 'success' | 'partial' | 'failed';
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  fetched_count: number;
  inserted_count: number;
  duplicate_count: number;
  error_count: number;
  error_rate: number;
  bytes_raw: number;
  bytes_content: number;
  etl_ms_per_10k: number | null;
  note: string | null;
}

export interface HealthData {
  service: string;
  version: string;
  env: string;
  d1_ready: boolean;
  sources_registered: number;
  total_items: number;
  last_ingest_at: string | null;
  stream_epoch: number;
  stream_seq: number;
  features: { workers_ai: boolean; durable_objects: boolean; queues: boolean; simulation: boolean };
  time: string;
}

export interface RulesData {
  rules: AnomalyRulesConfig;
  updated_at: string | null;
  is_default: boolean;
}

export interface RawSnapshot {
  r2_key: string;
  batch: Record<string, unknown>;
  record: Record<string, unknown> | null;
  record_found: boolean;
}

export type SseSignal =
  | { type: 'hello'; server_time: string; client_id: string }
  | { type: 'heat_update'; batch_id: string; new_items: number; updated_items: number; at: string }
  | { type: 'alert'; alert_id: string; severity: Severity; alert_type: AlertType; title: string; simulated: boolean; at: string }
  | { type: 'crawl_run'; run_id: string; source_id: SourceId | null; status: string; at: string }
  | { type: 'ping'; at: string };
