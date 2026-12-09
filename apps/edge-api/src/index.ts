import { Hono } from 'hono';
import { ApiError, errBody, ok } from './lib/http';
import { corsMiddleware, timing } from './middleware/common';
import { admin } from './routes/admin';
import { alerts } from './routes/alerts';
import { board } from './routes/board';
import { exportRoute } from './routes/export';
import { ingest } from './routes/ingest';
import { kpi } from './routes/kpi';
import { media } from './routes/media';
import { news, search } from './routes/news';
import { ops } from './routes/ops';
import { stats } from './routes/stats';
import { stream } from './routes/stream';
import { topics } from './routes/topics';
import { lastIngestAt } from './services/ingest';
import { first } from './storage/d1';
import { readState } from './storage/kv';
import type { AppEnv } from './types';

export type { Env } from './types';

const app = new Hono<AppEnv>();

// ── 全局中间件 ─────────────────────────────────────────────────────────────
app.use('*', corsMiddleware);
app.use('*', timing);

// ── 健康探针（验证 D1 连通性与缓存纪元）─────────────────────────────────────
app.get('/api/health', async (c) => {
  const [counts, lastAt, state] = await Promise.all([
    first<{ sources: number; items: number }>(
      c.env.DB,
      'SELECT (SELECT COUNT(*) FROM sources) AS sources, (SELECT COUNT(*) FROM news_items) AS items'
    ).catch(() => null),
    lastIngestAt(c.env.DB).catch(() => null),
    readState(c.env).catch(() => ({ epoch: 0, seq: 0, events: [] }))
  ]);

  return ok(c, {
    service: 'pulsegrid-edge-api',
    version: '0.1.0',
    env: c.env.ENVIRONMENT,
    d1_ready: counts !== null,
    sources_registered: counts?.sources ?? 0,
    total_items: counts?.items ?? 0,
    last_ingest_at: lastAt,
    stream_epoch: state.epoch,
    stream_seq: state.seq,
    features: {
      workers_ai: c.env.FEATURE_WORKERS_AI === 'true',
      durable_objects: c.env.FEATURE_DURABLE_OBJECTS === 'true',
      queues: c.env.FEATURE_QUEUES === 'true',
      simulation: c.env.FEATURE_SIMULATION === 'true'
    },
    time: new Date().toISOString()
  });
});

// ── 业务路由挂载 ───────────────────────────────────────────────────────────
app.route('/api/board', board);
app.route('/api/kpi', kpi);
app.route('/api/news', news);
app.route('/api/search', search);
app.route('/api/topics', topics);
app.route('/api/alerts', alerts);
app.route('/api/stats', stats);
app.route('/api/ops', ops);
app.route('/api/ingest', ingest);
app.route('/api/stream', stream);
app.route('/api/media', media);
app.route('/api/admin', admin);
app.route('/api/export', exportRoute);

// ── 统一 404 与异常信封 ─────────────────────────────────────────────────────
app.notFound((c) => c.json(errBody('NOT_FOUND', `未找到路由 ${c.req.method} ${new URL(c.req.url).pathname}`), 404));

app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json(errBody(err.code, err.message, err.details), err.status);
  }
  console.error('[pulsegrid-edge-api] unhandled error:', err);
  const message = c.env.ENVIRONMENT === 'production' ? '服务器内部错误' : err.message || '服务器内部错误';
  return c.json(errBody('INTERNAL_ERROR', message), 500);
});

export default app;
