import { Hono } from 'hono';
import { ok } from '../lib/http';
import { parseQuery } from '../lib/validate';
import { boardQuery, WINDOW_MS } from '../schemas/query';
import { all } from '../storage/d1';
import { cached } from '../storage/kv';
import type { AppEnv } from '../types';
import { attachSparks, NEWS_COLS, type NewsListRow } from './_shared';

export const board = new Hono<AppEnv>();

/**
 * 实时热榜：按热度倒序、时间窗内被观测到的条目。KV 缓存（epoch 失效），命中 <50ms。
 */
board.get('/', async (c) => {
  const q = parseQuery(c, boardQuery);
  const key = `board:${q.scope}:${q.category ?? '-'}:${q.window}:${q.limit}`;
  const ttl = Number(c.env.CACHE_TTL_HOT_BOARD || '30');

  const { value, state } = await cached(c.env, key, ttl, async () => {
    const where: string[] = [];
    const params: unknown[] = [];
    const ms = WINDOW_MS[q.window];
    if (ms) {
      where.push('n.published_at >= ?');
      params.push(new Date(Date.now() - ms).toISOString());
    }
    if (q.scope !== 'all') {
      where.push('n.source_id = ?');
      params.push(q.scope);
    }
    if (q.category) {
      where.push('n.category = ?');
      params.push(q.category);
    }
    const rows = await all<NewsListRow>(
      c.env.DB,
      `SELECT ${NEWS_COLS} FROM news_items n ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY n.heat DESC, n.id DESC LIMIT ?`,
      [...params, q.limit]
    );
    const items = await attachSparks(c.env.DB, rows);
    return { scope: q.scope, window: q.window, generated_at: new Date().toISOString(), items };
  });
  c.set('cacheState', state);
  return ok(c, value);
});
