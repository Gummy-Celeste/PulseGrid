import { allIn } from '../storage/d1';

/** 列表层只返回高信噪比字段（渐进式披露：重内容留给 Inspector 的详情接口） */
export const NEWS_COLS = `
  n.id, n.source_id, n.url, n.title, n.summary, n.category, n.author, n.published_at, n.last_seen_at,
  n.heat, n.rank_current, n.rank_best, n.sentiment_score, n.sentiment_label, n.topic_id, n.comment_count,
  n.has_body, (n.r2_image_key IS NOT NULL) AS has_image, n.content_chars,
  (SELECT MIN(a.severity) FROM anomaly_alerts a WHERE a.subject_type = 'item' AND a.subject_id = n.id AND a.status = 'active') AS alert_severity`;

export interface NewsListRow {
  id: string;
  source_id: string;
  url: string;
  title: string;
  summary: string | null;
  category: string;
  author: string | null;
  published_at: string;
  last_seen_at: string;
  heat: number;
  rank_current: number | null;
  rank_best: number | null;
  sentiment_score: number;
  sentiment_label: string;
  topic_id: string | null;
  comment_count: number;
  has_body: number;
  has_image: number;
  content_chars: number;
  alert_severity: string | null;
}

export type NewsListItem = Omit<NewsListRow, 'has_body' | 'has_image'> & {
  has_body: boolean;
  has_image: boolean;
  spark: number[];
  delta_pct: number | null;
};

const SPARK_POINTS = 24;

/** 为条目批量附加迷你热度曲线（最近 24 个小时桶）与环比增幅；一次（分块）查询，无 N+1 */
export async function attachSparks(db: D1Database, rows: NewsListRow[]): Promise<NewsListItem[]> {
  const since = new Date(Date.now() - SPARK_POINTS * 3_600_000 * 2).toISOString();
  const snaps = await allIn<{ subject_id: string; bucket_start: string; heat: number }>(
    db,
    (ph) =>
      `SELECT subject_id, bucket_start, heat FROM heat_snapshots
       WHERE subject_type='item' AND subject_id IN (${ph}) AND +granularity='hour' AND bucket_start >= ?
       ORDER BY bucket_start ASC`,
    rows.map((r) => r.id),
    [since],
    60
  );
  const byItem = new Map<string, Map<string, number>>();
  for (const s of snaps) {
    let m = byItem.get(s.subject_id);
    if (!m) byItem.set(s.subject_id, (m = new Map()));
    m.set(s.bucket_start, s.heat); // 同桶多条（来源维度重复）取后写入者，保证每桶一个点
  }
  return rows.map((r) => {
    const series = [...(byItem.get(r.id)?.entries() ?? [])].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((e) => e[1]).slice(-SPARK_POINTS);
    const last = series.at(-1);
    const prev = series.length >= 2 ? series.at(-2) : undefined;
    const delta = last !== undefined && prev !== undefined && prev > 0 ? Math.round(((last - prev) / prev) * 1000) / 10 : null;
    const { has_body, has_image, ...rest } = r;
    return { ...rest, has_body: !!has_body, has_image: !!has_image, spark: series, delta_pct: delta };
  });
}
