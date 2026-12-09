import { Hono } from 'hono';
import { ApiError, ok, parseJson } from '../lib/http';
import { parseBody } from '../lib/validate';
import { adminAuth } from '../middleware/admin';
import { simulateBody } from '../schemas/query';
import { anomalyRulesSchema, getAnomalyRules, saveAnomalyRules } from '../services/rules';
import { clearSimulatedAlerts, injectSimulatedAlert } from '../services/simulate';
import { purgeCache } from '../storage/kv';
import type { AppEnv } from '../types';

export const admin = new Hono<AppEnv>();

/** 公开可读：查询当前生效的四维异常告警阈值（前端规则面板与爬虫同步阈值） */
admin.get('/rules', async (c) => {
  return ok(c, await getAnomalyRules(c.env));
});

/** 以下所有端点均需右上角 API Token 解锁（Bearer ADMIN_API_TOKEN） */
admin.get('/verify', adminAuth, (c) => {
  return ok(c, { unlocked: true, environment: c.env.ENVIRONMENT, simulation_enabled: c.env.FEATURE_SIMULATION === 'true' });
});

admin.put('/rules', adminAuth, async (c) => {
  const raw = parseJson<unknown>(await c.req.text(), null);
  const rules = parseBody(raw, anomalyRulesSchema);
  return ok(c, await saveAnomalyRules(c.env, rules));
});

admin.post('/cache/purge', adminAuth, async (c) => {
  const epoch = await purgeCache(c.env);
  return ok(c, { purged: true, epoch, at: new Date().toISOString() });
});

admin.post('/alerts/simulate', adminAuth, async (c) => {
  if (c.env.FEATURE_SIMULATION !== 'true') {
    throw new ApiError(403, 'SIMULATION_DISABLED', '当前环境已关闭 [模拟演练模式]');
  }
  const text = await c.req.text();
  const raw = text.trim() ? parseJson<unknown>(text, null) : {};
  if (raw === null) throw new ApiError(400, 'BAD_JSON', '请求体不是合法 JSON');
  const opts = parseBody(raw, simulateBody);
  const injected = await injectSimulatedAlert(c.env, opts);
  return ok(c, injected);
});

admin.delete('/alerts/simulated', adminAuth, async (c) => {
  const removed = await clearSimulatedAlerts(c.env);
  return ok(c, { removed, at: new Date().toISOString() });
});
