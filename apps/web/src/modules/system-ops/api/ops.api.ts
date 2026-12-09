import { apiGet, apiPost, downloadUrl } from '$lib/api/client';
import type { CrawlRun, HealthData, SourceRecord } from '$lib/api/types';

export interface DatasetReportSummary {
  generated_at: string;
  volume: {
    total_items: number;
    heat_snapshots: number;
    topic_clusters: number;
    multi_platform_clusters: number;
    max_resonance_index: number;
  };
  completeness: {
    required_core_fields_pct: number;
    summary_pct: number;
    entities_pct: number;
    topic_assigned_pct: number;
    r2_body_pct: number;
    r2_raw_snapshot_pct: number;
    r2_image_pct: number;
  };
  unstructured_lake: {
    articles_count: number;
    images_count: number;
    total_content_chars: number;
    avg_article_chars: number;
    max_article_chars: number;
    bytes_raw_gz: number;
    bytes_articles_md: number;
    bytes_total_known: number;
  };
  etl_audit: {
    total_runs: number;
    deduplicated_items: number;
    avg_etl_ms_per_10k: number | null;
  };
}

export const fetchHealth = (force = false) => apiGet<HealthData>('/api/health', { ttl: 10_000, force });
export const fetchSources = (force = false) => apiGet<{ items: SourceRecord[] }>('/api/ops/sources', { ttl: 15_000, force });
export const fetchRuns = (force = false) => apiGet<{ items: CrawlRun[] }>('/api/ops/runs?limit=30', { ttl: 15_000, force });
export const fetchReportJson = (force = false) => apiGet<DatasetReportSummary>('/api/export/report', { ttl: 30_000, force });
export const purgeEdgeCache = () => apiPost<{ purged: boolean; epoch: number }>('/api/admin/cache/purge');

export const EXPORT_LINKS = {
  top100Csv: downloadUrl('/api/export/top100?format=csv'),
  top100Json: downloadUrl('/api/export/top100?format=json&download=1'),
  top100Md: downloadUrl('/api/export/top100?format=md'),
  reportMd: downloadUrl('/api/export/report?format=md'),
  reportJson: downloadUrl('/api/export/report?format=json&download=1')
};
