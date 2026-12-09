-- ═══════════════════════════════════════════════════════════════════════════
-- PulseGrid · D1 schema v3 — 裁剪高频入库表上的冗余二级索引以降低 rows_written 写放大
-- ───────────────────────────────────────────────────────────────────────────
-- 背景：Cloudflare D1 免费版按“表行写入 + 每个受影响二级索引行更新”累计每日 10 万行上限。
-- 依据：
--   1. heat_snapshots 的 UNIQUE(subject_type, subject_id, source_id, granularity, bucket_start)
--      前导列已覆盖按 (subject_type, subject_id) 的单条目/单话题时序查询，idx_snap_series 属于前缀重复索引。
--   2. topic_clusters / anomaly_alerts / crawl_runs 总行数长期保持在百～千行级，保留核心索引即可毫秒级扫描。
-- ═══════════════════════════════════════════════════════════════════════════

DROP INDEX IF EXISTS idx_snap_series;
DROP INDEX IF EXISTS idx_topics_last_seen;
DROP INDEX IF EXISTS idx_topics_platforms;
DROP INDEX IF EXISTS idx_runs_source_started;
DROP INDEX IF EXISTS idx_alerts_type;
