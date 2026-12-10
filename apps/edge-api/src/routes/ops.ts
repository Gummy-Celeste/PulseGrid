import { Hono } from 'hono';
import { ok } from '../lib/http';
import { parseQuery } from '../lib/validate';
import { runsQuery } from '../schemas/query';
import { all } from '../storage/d1';
import { cached } from '../storage/kv';
import type { AppEnv } from '../types';

export const ops = new Hono<AppEnv>();

/** 节点健康：数据源注册表 + 采集健康状态 */
ops.get('/sources', async (c) => {
  const { value, state } = await cached(c.env, 'ops:sources', 300, () =>
    all(c.env.DB, 'SELECT * FROM sources ORDER BY enabled DESC, total_items DESC, id ASC')
  );
  c.set('cacheState', state);
  return ok(c, { items: value });
});

/** 采集 / ETL 批次审计 */
ops.get('/runs', async (c) => {
  const q = parseQuery(c, runsQuery);
  const key = `ops:runs:${q.source ?? 'all'}:${q.limit}`;
  const { value, state } = await cached(c.env, key, 300, () =>
    all(
      c.env.DB,
      `SELECT * FROM crawl_runs ${q.source ? 'WHERE source_id = ?' : ''} ORDER BY started_at DESC LIMIT ?`,
      q.source ? [q.source, q.limit] : [q.limit]
    )
  );
  c.set('cacheState', state);
  return ok(c, { items: value });
});
