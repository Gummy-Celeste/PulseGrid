import { Hono } from 'hono';
import { z } from 'zod';
import { ok, parseJson } from '../lib/http';
import { parseQuery } from '../lib/validate';
import { WINDOW_MS } from '../schemas/query';
import { all, first } from '../storage/d1';
import { cached } from '../storage/kv';
import type { AppEnv } from '../types';

export const stats = new Hono<AppEnv>();

const trendsQuery = z.object({
  window: z.enum(['6h', '24h', '7d', 'all']).default('24h'),
  granularity: z.enum(['minute', 'hour']).default('hour')
});

/**
 * GET /api/stats/trends — 多平台热度演化时序 + 窗口内异常突变打点
 * 供前端 `trend-analytics` 自定义 Canvas/SVG 多平台面积/折线图直接消费。
 */
stats.get('/trends', async (c) => {
  const q = parseQuery(c, trendsQuery);
  const key = `stats:trends:${q.window}:${q.granularity}`;

  const { value, state } = await cached(c.env, key, 600, async () => {
    const db = c.env.DB;
    const ms = WINDOW_MS[q.window];
    const since = ms ? new Date(Date.now() - ms).toISOString() : '1970-01-01T00:00:00.000Z';

    // 优先聚合 heat_snapshots；同时提供按 news_items.published_at 分桶的回退序列，确保首次全量入库即有完整曲线
    const [snapRows, pubRows, anomalyMarkers] = await Promise.all([
      all<{ bucket_start: string; source_id: string; heat: number; items: number }>(
        db,
        `SELECT hs.bucket_start,
                CASE WHEN hs.source_id = '_all' THEN COALESCE(n.source_id, '_all') ELSE hs.source_id END AS source_id,
                SUM(hs.heat) AS heat,
                COUNT(*) AS items
         FROM heat_snapshots hs
         LEFT JOIN news_items n ON hs.subject_type = 'item' AND hs.subject_id = n.id
         WHERE hs.subject_type = 'item' AND hs.granularity = ? AND hs.bucket_start >= ?
         GROUP BY hs.bucket_start, 2
         ORDER BY hs.bucket_start ASC
         LIMIT 2000`,
        [q.granularity, since]
      ),
      all<{ bucket_start: string; source_id: string; heat: number; items: number; sentiment_avg: number }>(
        db,
        `SELECT strftime('%Y-%m-%dT%H:00:00.000Z', published_at) AS bucket_start,
                source_id,
                SUM(heat) AS heat,
                COUNT(*) AS items,
                AVG(sentiment_score) AS sentiment_avg
         FROM news_items
         WHERE published_at >= ?
         GROUP BY 1, source_id
         ORDER BY 1 ASC
         LIMIT 2000`,
        [since]
      ),
      all<{ id: string; type: string; severity: string; title: string; observed_value: number; z_score: number | null; surge_ratio: number | null; simulated: number; triggered_at: string }>(
        db,
        `SELECT id, type, severity, title, observed_value, z_score, surge_ratio, simulated, triggered_at
         FROM anomaly_alerts
         WHERE triggered_at >= ?
         ORDER BY triggered_at ASC
         LIMIT 200`,
        [since]
      )
    ]);

    return {
      window: q.window,
      granularity: q.granularity,
      since,
      snapshots: snapRows,
      published_series: pubRows,
      anomalies: anomalyMarkers.map((a) => ({ ...a, simulated: !!a.simulated }))
    };
  });

  c.set('cacheState', state);
  return ok(c, value);
});

/**
 * GET /api/stats/resonance — 跨平台话题共振矩阵与平台共现边
 * 供前端 `trend-analytics` 绘制话题×平台矩阵热力图与力导向聚类拓扑。
 */
stats.get('/resonance', async (c) => {
  const { value, state } = await cached(c.env, 'stats:resonance', 600, async () => {
    const db = c.env.DB;
    const [clusters, cells, cooccurrence] = await Promise.all([
      all<{
        id: string;
        label: string;
        keywords_json: string;
        item_count: number;
        platform_count: number;
        resonance_index: number;
        heat_total: number;
        sentiment_avg: number;
        last_seen_at: string;
      }>(db, 'SELECT id, label, keywords_json, item_count, platform_count, resonance_index, heat_total, sentiment_avg, last_seen_at FROM topic_clusters ORDER BY resonance_index DESC, heat_total DESC LIMIT 40'),
      all<{ topic_id: string; source_id: string; item_count: number; heat_sum: number; sentiment_avg: number }>(
        db,
        `SELECT topic_id, source_id, COUNT(*) AS item_count, SUM(heat) AS heat_sum, AVG(sentiment_score) AS sentiment_avg
         FROM news_items
         WHERE topic_id IN (SELECT id FROM topic_clusters ORDER BY resonance_index DESC, heat_total DESC LIMIT 40)
         GROUP BY topic_id, source_id`
      ),
      all<{ source_a: string; source_b: string; shared_topics: number; shared_heat: number }>(
        db,
        `SELECT a.source_id AS source_a, b.source_id AS source_b,
                COUNT(DISTINCT a.topic_id) AS shared_topics,
                SUM(a.heat + b.heat) AS shared_heat
         FROM news_items a
         JOIN news_items b ON a.topic_id = b.topic_id AND a.source_id < b.source_id
         WHERE a.topic_id IS NOT NULL
         GROUP BY a.source_id, b.source_id
         ORDER BY shared_topics DESC`
      )
    ]);

    return {
      clusters: clusters.map(({ keywords_json, ...rest }) => ({
        ...rest,
        keywords: parseJson<{ term: string; weight: number }[]>(keywords_json, [])
      })),
      matrix: cells,
      platform_links: cooccurrence
    };
  });

  c.set('cacheState', state);
  return ok(c, value);
});

/**
 * GET /api/stats/facets — 数据湖多维分面统计（供 `corpus-explorer` 筛选栏零延迟展示各维度计数）
 */
stats.get('/facets', async (c) => {
  const { value, state } = await cached(c.env, 'stats:facets', 600, async () => {
    const db = c.env.DB;
    const [bySource, byCategory, bySentiment, coverage] = await Promise.all([
      all<{ source_id: string; count: number; with_body: number }>(
        db,
        'SELECT source_id, COUNT(*) AS count, SUM(has_body) AS with_body FROM news_items GROUP BY source_id ORDER BY count DESC'
      ),
      all<{ category: string; count: number }>(
        db,
        'SELECT category, COUNT(*) AS count FROM news_items GROUP BY category ORDER BY count DESC'
      ),
      all<{ sentiment_label: string; count: number }>(
        db,
        'SELECT sentiment_label, COUNT(*) AS count FROM news_items GROUP BY sentiment_label'
      ),
      first<{ total: number; with_body: number; with_raw: number; with_image: number; with_topic: number }>(
        db,
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(has_body), 0) AS with_body,
                COALESCE(SUM(r2_raw_key IS NOT NULL), 0) AS with_raw,
                COALESCE(SUM(r2_image_key IS NOT NULL), 0) AS with_image,
                COALESCE(SUM(topic_id IS NOT NULL), 0) AS with_topic
         FROM news_items`
      )
    ]);

    return {
      by_source: bySource,
      by_category: byCategory,
      by_sentiment: bySentiment,
      coverage: coverage ?? { total: 0, with_body: 0, with_raw: 0, with_image: 0, with_topic: 0 }
    };
  });

  c.set('cacheState', state);
  return ok(c, value);
});
