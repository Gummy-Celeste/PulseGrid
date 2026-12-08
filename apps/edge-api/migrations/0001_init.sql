-- ═══════════════════════════════════════════════════════════════════════════
-- PulseGrid · D1 schema v1
-- 约定：时间一律 UTC ISO-8601 文本（可字典序比较）；JSON 列以 TEXT 存储；布尔以 0/1 存储。
-- 索引取舍：D1 免费额度按“写入行数（含索引行）”计量，故 news_items 仅保留高频查询所需的最小索引集。
-- ═══════════════════════════════════════════════════════════════════════════

-- ── sources：数据源注册表与采集健康状态 ──────────────────────────────────
CREATE TABLE sources (
  id                    TEXT PRIMARY KEY,
  name                  TEXT NOT NULL,
  kind                  TEXT NOT NULL CHECK (kind IN ('ranking', 'feed')),
  homepage_url          TEXT NOT NULL,
  endpoint_url          TEXT NOT NULL,
  enabled               INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  health_status         TEXT NOT NULL DEFAULT 'unknown' CHECK (health_status IN ('healthy', 'degraded', 'down', 'unknown')),
  circuit_state         TEXT NOT NULL DEFAULT 'closed' CHECK (circuit_state IN ('closed', 'open', 'half_open')),
  last_success_at       TEXT,
  last_error_at         TEXT,
  last_error_message    TEXT,
  consecutive_failures  INTEGER NOT NULL DEFAULT 0,
  total_items           INTEGER NOT NULL DEFAULT 0,
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_sources_enabled_health ON sources (enabled, health_status);

-- ── topic_clusters：跨平台事件聚类 ───────────────────────────────────────
CREATE TABLE topic_clusters (
  id               TEXT PRIMARY KEY,
  label            TEXT NOT NULL,
  keywords_json    TEXT NOT NULL DEFAULT '[]',
  item_count       INTEGER NOT NULL DEFAULT 0,
  platform_count   INTEGER NOT NULL DEFAULT 0,
  resonance_index  REAL NOT NULL DEFAULT 0 CHECK (resonance_index BETWEEN 0 AND 100),
  heat_total       INTEGER NOT NULL DEFAULT 0,
  sentiment_avg    REAL NOT NULL DEFAULT 0,
  first_seen_at    TEXT NOT NULL,
  last_seen_at     TEXT NOT NULL,
  summary          TEXT,
  summary_source   TEXT CHECK (summary_source IN ('workers_ai', 'rule'))
);
CREATE INDEX idx_topics_last_seen ON topic_clusters (last_seen_at DESC);
CREATE INDEX idx_topics_resonance ON topic_clusters (resonance_index DESC);
CREATE INDEX idx_topics_platforms ON topic_clusters (platform_count DESC, last_seen_at DESC);

-- ── news_items：标准化新闻实体 ───────────────────────────────────────────
-- seq 为稳定的整数主键（FTS5 的 rowid 映射依赖它；TEXT 主键表的隐式 rowid 在 VACUUM 后可能漂移）。
-- id = fingerprint 前 24 位 hex → 确定性，保证 R2 key（articles/{id}.md）在重复推送下幂等。
CREATE TABLE news_items (
  seq               INTEGER PRIMARY KEY AUTOINCREMENT,
  id                TEXT NOT NULL UNIQUE,
  fingerprint       TEXT NOT NULL UNIQUE,   -- SHA-256(source_id + ':' + 规范化标题)：同源同标题唯一
  content_hash      TEXT NOT NULL,          -- SHA-256(规范化标题 + 正文前 N 字)：跨源精确重复检测（聚类使用）
  simhash           TEXT NOT NULL,          -- 64-bit SimHash (hex)：跨源近似去重
  source_id         TEXT NOT NULL REFERENCES sources (id),
  source_item_id    TEXT,
  url               TEXT NOT NULL,
  title             TEXT NOT NULL,
  summary           TEXT,
  category          TEXT NOT NULL DEFAULT 'other',
  author            TEXT,
  published_at      TEXT NOT NULL,
  first_seen_at     TEXT NOT NULL,
  last_seen_at      TEXT NOT NULL,
  heat              INTEGER NOT NULL DEFAULT 0,
  rank_current      INTEGER,
  rank_best         INTEGER,
  sentiment_score   REAL NOT NULL DEFAULT 0 CHECK (sentiment_score BETWEEN -1 AND 1),
  sentiment_label   TEXT NOT NULL DEFAULT 'neutral' CHECK (sentiment_label IN ('negative', 'neutral', 'positive')),
  entities_json     TEXT NOT NULL DEFAULT '[]',
  topic_id          TEXT REFERENCES topic_clusters (id),
  comment_count     INTEGER NOT NULL DEFAULT 0,
  r2_raw_key        TEXT,
  r2_content_key    TEXT,
  r2_image_key      TEXT,
  content_chars     INTEGER NOT NULL DEFAULT 0,
  has_body          INTEGER NOT NULL DEFAULT 0 CHECK (has_body IN (0, 1))
);
CREATE INDEX idx_news_published ON news_items (published_at DESC);
CREATE INDEX idx_news_source_published ON news_items (source_id, published_at DESC);
CREATE INDEX idx_news_heat ON news_items (heat DESC);
CREATE INDEX idx_news_topic ON news_items (topic_id, heat DESC);

-- ── news_fts：中文全文检索（容器侧 jieba 预分词，空格分隔后写入）────────
-- 仅索引标题 + 实体关键词（正文检索由 R2 原文页签承担），以控制 D1 写入行数。
CREATE VIRTUAL TABLE news_fts USING fts5 (
  title_tokens,
  entity_tokens,
  tokenize = 'unicode61 remove_diacritics 2'
);

-- ── heat_snapshots：时序热度快照（按分钟 / 小时粒度）────────────────────
-- source_id 对 topic 维度或跨源汇总使用 '_all'（而非 NULL），使唯一约束对 UPSERT 生效。
CREATE TABLE heat_snapshots (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_type  TEXT NOT NULL CHECK (subject_type IN ('item', 'topic')),
  subject_id    TEXT NOT NULL,
  source_id     TEXT NOT NULL DEFAULT '_all',
  granularity   TEXT NOT NULL CHECK (granularity IN ('minute', 'hour')),
  bucket_start  TEXT NOT NULL,
  heat          INTEGER NOT NULL,
  rank          INTEGER,
  slope         REAL,
  sample_count  INTEGER NOT NULL DEFAULT 1,
  UNIQUE (subject_type, subject_id, source_id, granularity, bucket_start)
);
CREATE INDEX idx_snap_series ON heat_snapshots (subject_type, subject_id, granularity, bucket_start DESC);
CREATE INDEX idx_snap_bucket ON heat_snapshots (granularity, bucket_start);

-- ── anomaly_alerts：异常告警记录 ─────────────────────────────────────────
CREATE TABLE anomaly_alerts (
  id                 TEXT PRIMARY KEY,
  type               TEXT NOT NULL CHECK (type IN ('burst_spike', 'rank_velocity', 'cross_platform', 'sentiment_shock')),
  severity           TEXT NOT NULL CHECK (severity IN ('P1', 'P2', 'P3')),
  subject_type       TEXT NOT NULL CHECK (subject_type IN ('item', 'topic')),
  subject_id         TEXT NOT NULL,
  title              TEXT NOT NULL,
  metric             TEXT NOT NULL,
  z_score            REAL,
  baseline_mean      REAL,
  observed_value     REAL NOT NULL,
  surge_ratio        REAL,
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'acknowledged', 'resolved')),
  note               TEXT,
  ai_summary         TEXT,
  ai_summary_source  TEXT CHECK (ai_summary_source IN ('workers_ai', 'rule')),
  simulated          INTEGER NOT NULL DEFAULT 0 CHECK (simulated IN (0, 1)),
  triggered_at       TEXT NOT NULL,
  acknowledged_at    TEXT,
  resolved_at        TEXT
);
CREATE INDEX idx_alerts_status_sev ON anomaly_alerts (status, severity, triggered_at DESC);
CREATE INDEX idx_alerts_subject ON anomaly_alerts (subject_type, subject_id);
CREATE INDEX idx_alerts_type ON anomaly_alerts (type, triggered_at DESC);

-- ── crawl_runs：采集 / ETL 批次审计日志 ──────────────────────────────────
CREATE TABLE crawl_runs (
  id               TEXT PRIMARY KEY,
  source_id        TEXT,
  trigger          TEXT NOT NULL CHECK (trigger IN ('schedule', 'manual', 'backfill')),
  status           TEXT NOT NULL CHECK (status IN ('running', 'success', 'partial', 'failed')),
  started_at       TEXT NOT NULL,
  finished_at      TEXT,
  duration_ms      INTEGER,
  fetched_count    INTEGER NOT NULL DEFAULT 0,
  inserted_count   INTEGER NOT NULL DEFAULT 0,
  duplicate_count  INTEGER NOT NULL DEFAULT 0,
  error_count      INTEGER NOT NULL DEFAULT 0,
  error_rate       REAL NOT NULL DEFAULT 0,
  bytes_raw        INTEGER NOT NULL DEFAULT 0,
  bytes_content    INTEGER NOT NULL DEFAULT 0,
  etl_ms_per_10k   REAL,
  note             TEXT
);
CREATE INDEX idx_runs_started ON crawl_runs (started_at DESC);
CREATE INDEX idx_runs_source_started ON crawl_runs (source_id, started_at DESC);

-- ── ingest_nonces：Ingestion 防重放（放 D1 而非 KV：KV 免费写额度仅 1,000 次/天）──
CREATE TABLE ingest_nonces (
  nonce  TEXT PRIMARY KEY,
  ts     INTEGER NOT NULL
);
CREATE INDEX idx_nonces_ts ON ingest_nonces (ts);
