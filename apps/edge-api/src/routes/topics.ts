import { Hono } from 'hono';
import { notFound, ok, parseJson } from '../lib/http';
import { parseParam, parseQuery, SAFE_ID_RE } from '../lib/validate';
import { topicsQuery } from '../schemas/query';
import { all, first } from '../storage/d1';
import { cached } from '../storage/kv';
import type { AppEnv } from '../types';
import { NEWS_COLS, type NewsListRow } from './_shared';

export const topics = new Hono<AppEnv>();

interface TopicRow {
  id: string;
  label: string;
  keywords_json: string;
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

const shape = ({ keywords_json, ...t }: TopicRow) => ({ ...t, keywords: parseJson<{ term: string; weight: number }[]>(keywords_json, []) });

topics.get('/', async (c) => {
  const q = parseQuery(c, topicsQuery);
  const { value, state } = await cached(c.env, `topics:${q.min_platforms}:${q.sort}:${q.limit}`, 60, async () => {
    const order = q.sort === 'recent' ? 'last_seen_at DESC' : q.sort === 'heat' ? 'heat_total DESC' : 'resonance_index DESC, last_seen_at DESC';
    const rows = await all<TopicRow>(c.env.DB, `SELECT * FROM topic_clusters WHERE platform_count >= ? ORDER BY ${order} LIMIT ?`, [q.min_platforms, q.limit]);
    return rows.map(shape);
  });
  c.set('cacheState', state);
  return ok(c, { items: value });
});

/** 话题详情：跨平台报道聚合（按平台分组）+ 话题热度时序 + 关联告警 */
topics.get('/:id', async (c) => {
  const id = parseParam(c.req.param('id'), SAFE_ID_RE, 'id');
  const db = c.env.DB;
  const topic = await first<TopicRow>(db, 'SELECT * FROM topic_clusters WHERE id = ?', [id]);
  if (!topic) throw notFound('话题');

  const [items, perPlatform, series, alerts] = await Promise.all([
    all<NewsListRow>(db, `SELECT ${NEWS_COLS} FROM news_items n WHERE n.topic_id = ? ORDER BY n.heat DESC LIMIT 60`, [id]),
    all(db, 'SELECT source_id, COUNT(*) AS items, SUM(heat) AS heat, MIN(published_at) AS first_at, MAX(published_at) AS last_at FROM news_items WHERE topic_id = ? GROUP BY source_id ORDER BY heat DESC', [id]),
    all<{ bucket_start: string; heat: number }>(db, `SELECT bucket_start, MAX(heat) AS heat FROM heat_snapshots WHERE subject_type='topic' AND subject_id = ? AND granularity='hour' GROUP BY bucket_start ORDER BY bucket_start DESC LIMIT 72`, [id]),
    all(db, 'SELECT id, type, severity, title, status, z_score, surge_ratio, simulated, triggered_at FROM anomaly_alerts WHERE subject_type = ? AND subject_id = ? ORDER BY triggered_at DESC LIMIT 20', ['topic', id])
  ]);
  return ok(c, {
    topic: shape(topic),
    items: items.map((r) => ({ ...r, has_body: !!r.has_body, has_image: !!r.has_image })),
    per_platform: perPlatform,
    series: series.reverse(),
    alerts: alerts.map((a) => ({ ...(a as Record<string, unknown>), simulated: !!(a as { simulated: number }).simulated }))
  });
});
