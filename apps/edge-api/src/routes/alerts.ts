import { Hono } from 'hono';
import { adminAuth } from '../middleware/admin';
import { notFound, ok, parseJson } from '../lib/http';
import { decodeCursor, encodeCursor } from '../lib/cursor';
import { parseBody, parseParam, parseQuery, SAFE_ID_RE } from '../lib/validate';
import { alertPatch, alertsQuery } from '../schemas/query';
import { all, first, nowIso } from '../storage/d1';
import { bumpEpoch, cached } from '../storage/kv';
import type { AppEnv } from '../types';

export const alerts = new Hono<AppEnv>();

interface AlertRow {
  id: string;
  type: string;
  severity: string;
  subject_type: string;
  subject_id: string;
  title: string;
  metric: string;
  z_score: number | null;
  baseline_mean: number | null;
  observed_value: number;
  surge_ratio: number | null;
  status: string;
  note: string | null;
  ai_summary: string | null;
  ai_summary_source: string | null;
  simulated: number;
  triggered_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
}

const shape = (a: AlertRow) => ({ ...a, simulated: !!a.simulated });

alerts.get('/', async (c) => {
  const q = parseQuery(c, alertsQuery);
  const loader = async () => {
    const where: string[] = [];
    const params: unknown[] = [];
    if (q.status) { where.push('status = ?'); params.push(q.status); }
    if (q.severity) { where.push('severity = ?'); params.push(q.severity); }
    if (q.type) { where.push('type = ?'); params.push(q.type); }
    if (q.simulated !== undefined) { where.push('simulated = ?'); params.push(q.simulated ? 1 : 0); }
    const cur = decodeCursor<{ v: string; id: string }>(q.cursor);
    if (cur) { where.push('(triggered_at < ? OR (triggered_at = ? AND id < ?))'); params.push(cur.v, cur.v, cur.id); }

    const rows = await all<AlertRow>(
      c.env.DB,
      `SELECT * FROM anomaly_alerts ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY triggered_at DESC, id DESC LIMIT ?`,
      [...params, q.limit + 1]
    );
    const hasMore = rows.length > q.limit;
    const page = hasMore ? rows.slice(0, q.limit) : rows;
    const last = page.at(-1);
    return {
      items: page.map(shape),
      next_cursor: hasMore && last ? encodeCursor({ v: last.triggered_at, id: last.id }) : null
    };
  };

  if (!q.cursor) {
    const key = `alerts:${q.status ?? '-'}:${q.severity ?? '-'}:${q.type ?? '-'}:${q.simulated === undefined ? '-' : q.simulated ? '1' : '0'}:${q.limit}`;
    const { value, state } = await cached(c.env, key, 300, loader);
    c.set('cacheState', state);
    return ok(c, { items: value.items }, { next_cursor: value.next_cursor });
  }

  const value = await loader();
  return ok(c, { items: value.items }, { next_cursor: value.next_cursor });
});

alerts.get('/:id', async (c) => {
  const id = parseParam(c.req.param('id'), SAFE_ID_RE, 'id');
  const row = await first<AlertRow>(c.env.DB, 'SELECT * FROM anomaly_alerts WHERE id = ?', [id]);
  if (!row) throw notFound('告警');
  return ok(c, shape(row));
});

/** 确认 / 解决 / 备注：管理写操作，需 Token 解锁 */
alerts.patch('/:id', adminAuth, async (c) => {
  const id = parseParam(c.req.param('id'), SAFE_ID_RE, 'id');
  const body = parseBody(parseJson<unknown>(await c.req.text(), null), alertPatch);
  const existing = await first<AlertRow>(c.env.DB, 'SELECT * FROM anomaly_alerts WHERE id = ?', [id]);
  if (!existing) throw notFound('告警');

  const sets: string[] = [];
  const params: unknown[] = [];
  if (body.status) {
    sets.push('status = ?');
    params.push(body.status);
    const at = nowIso();
    sets.push('acknowledged_at = ?');
    params.push(body.status === 'active' ? null : (existing.acknowledged_at ?? at));
    sets.push('resolved_at = ?');
    params.push(body.status === 'resolved' ? at : null);
  }
  if (body.note !== undefined) { sets.push('note = ?'); params.push(body.note); }
  await c.env.DB.prepare(`UPDATE anomaly_alerts SET ${sets.join(', ')} WHERE id = ?`).bind(...params, id).run();
  await bumpEpoch(c.env);
  const updated = await first<AlertRow>(c.env.DB, 'SELECT * FROM anomaly_alerts WHERE id = ?', [id]);
  return ok(c, shape(updated!));
});
