import { Hono } from 'hono';
import { ok } from '../lib/http';
import { all, first } from '../storage/d1';
import { cached } from '../storage/kv';
import type { AppEnv } from '../types';

export const kpi = new Hono<AppEnv>();

kpi.get('/', async (c) => {
  const ttl = Number(c.env.CACHE_TTL_KPI || '60');
  const { value, state } = await cached(c.env, 'kpi:summary', ttl, async () => {
    const db = c.env.DB;
    const now = Date.now();
    const h1 = new Date(now - 3_600_000).toISOString();
    const h24 = new Date(now - 86_400_000).toISOString();

    const [agg, bySource, alertRows, simCount, sources, topics, lastRun] = await Promise.all([
      first<Record<string, number | string | null>>(
        db,
        `SELECT COUNT(*) AS total, COALESCE(SUM(first_seen_at >= ?), 0) AS new_1h, COALESCE(SUM(first_seen_at >= ?), 0) AS new_24h,
                COALESCE(SUM(has_body), 0) AS with_body, COALESCE(SUM(r2_image_key IS NOT NULL), 0) AS with_image,
                COALESCE(SUM(content_chars), 0) AS content_chars, COALESCE(SUM(heat), 0) AS heat_total,
                COALESCE(AVG(sentiment_score), 0) AS sentiment_avg,
                COALESCE(SUM(sentiment_label='negative'), 0) AS neg, COALESCE(SUM(sentiment_label='neutral'), 0) AS neu,
                COALESCE(SUM(sentiment_label='positive'), 0) AS pos,
                MIN(published_at) AS earliest, MAX(published_at) AS latest, MAX(last_seen_at) AS last_ingest_at
         FROM news_items`,
        [h1, h24]
      ),
      all<{ source_id: string; n: number }>(db, 'SELECT source_id, COUNT(*) AS n FROM news_items GROUP BY source_id ORDER BY n DESC'),
      all<{ severity: string; status: string; n: number }>(
        db,
        'SELECT severity, status, COUNT(*) AS n FROM anomaly_alerts WHERE simulated = 0 GROUP BY severity, status'
      ),
      first<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM anomaly_alerts WHERE simulated = 1 AND status = ?', ['active']),
      all<{ health_status: string; n: number }>(db, 'SELECT health_status, COUNT(*) AS n FROM sources WHERE enabled = 1 GROUP BY health_status'),
      first<{ n: number; max_resonance: number | null; multi: number }>(
        db,
        'SELECT COUNT(*) AS n, MAX(resonance_index) AS max_resonance, COALESCE(SUM(platform_count >= 3), 0) AS multi FROM topic_clusters'
      ),
      first<{ id: string; status: string; finished_at: string | null; etl_ms_per_10k: number | null }>(
        db,
        'SELECT id, status, finished_at, etl_ms_per_10k FROM crawl_runs ORDER BY started_at DESC LIMIT 1'
      )
    ]);

    const active = { P1: 0, P2: 0, P3: 0 };
    const byStatus = { active: 0, acknowledged: 0, resolved: 0 };
    for (const r of alertRows) {
      byStatus[r.status as keyof typeof byStatus] += r.n;
      if (r.status === 'active') active[r.severity as keyof typeof active] += r.n;
    }
    const health: Record<string, number> = { healthy: 0, degraded: 0, down: 0, unknown: 0 };
    for (const r of sources) health[r.health_status] = r.n;

    return {
      generated_at: new Date().toISOString(),
      items: agg,
      by_source: bySource,
      alerts: { active, by_status: byStatus, simulated_active: simCount?.n ?? 0 },
      sources: { total: Object.values(health).reduce((a, b) => a + b, 0), health },
      topics: topics ?? { n: 0, max_resonance: null, multi: 0 },
      last_run: lastRun
    };
  });
  c.set('cacheState', state);
  return ok(c, value);
});
