import type { AlertType, Severity } from '@pulsegrid/shared-types';
import { ApiError } from '../lib/http';
import { first, nowIso } from '../storage/d1';
import { bumpEpoch } from '../storage/kv';
import type { Env } from '../types';
import { summarizeAlert } from './ai-summary';

interface SimItem {
  id: string;
  title: string;
  heat: number;
}

/**
 * [模拟演练模式] 异常注入：
 *  · 仅写入一条 simulated=1 的告警 + SSE 事件，**不修改任何真实新闻 / 热度数据**
 *  · 数值基于目标条目当前真实热度合成（突增倍率 / Z 值取演示区间）
 *  · UI 必须对 simulated 告警显著标注；可通过 DELETE /api/admin/alerts/simulated 一键清除
 */
export async function injectSimulatedAlert(
  env: Env,
  opts: { kind: AlertType; severity: Severity; item_id?: string | undefined }
) {
  const target = opts.item_id
    ? await first<SimItem>(env.DB, 'SELECT id, title, heat FROM news_items WHERE id = ?', [opts.item_id])
    : await first<SimItem>(env.DB, 'SELECT id, title, heat FROM news_items ORDER BY heat DESC LIMIT 1');
  if (!target) throw new ApiError(409, 'NO_DATA', opts.item_id ? '指定的条目不存在' : '数据库中暂无新闻条目，无法注入演练告警');

  const rnd = crypto.getRandomValues(new Uint32Array(3));
  const surge = 3.5 + ((rnd[0] ?? 0) % 650) / 100; // 3.5× ~ 10×
  const z = 4 + ((rnd[1] ?? 0) % 900) / 100; // 4.0 ~ 13.0
  const observed = Math.max(target.heat, 1000);
  const baseline = observed / surge;
  const id = `sim-${Date.now().toString(36)}-${(rnd[2] ?? 0).toString(36)}`;
  const at = nowIso();

  const facts = {
    type: opts.kind,
    severity: opts.severity,
    title: target.title,
    metric: opts.kind === 'burst_spike' ? 'heat' : opts.kind === 'rank_velocity' ? 'rank' : opts.kind === 'cross_platform' ? 'platform_count' : 'neg_ratio',
    z_score: opts.kind === 'burst_spike' ? Math.round(z * 100) / 100 : null,
    baseline_mean: Math.round(baseline),
    observed_value: observed,
    surge_ratio: Math.round(surge * 100) / 100
  };
  const summary = await summarizeAlert(env, facts);

  await env.DB.prepare(
    `INSERT INTO anomaly_alerts (id,type,severity,subject_type,subject_id,title,metric,z_score,baseline_mean,observed_value,surge_ratio,status,ai_summary,ai_summary_source,simulated,triggered_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,'active',?,?,1,?)`
  )
    .bind(id, facts.type, facts.severity, 'item', target.id, `[模拟演练] ${target.title}`.slice(0, 500), facts.metric, facts.z_score, facts.baseline_mean, facts.observed_value, facts.surge_ratio, summary.text, summary.source, at)
    .run();

  await bumpEpoch(env, [
    { type: 'alert', alert_id: id, severity: opts.severity, alert_type: opts.kind, title: `[模拟演练] ${target.title}`, simulated: true, at }
  ]);
  return { id, subject_id: target.id, ...facts, triggered_at: at, simulated: true };
}

export async function clearSimulatedAlerts(env: Env): Promise<number> {
  const res = await env.DB.prepare('DELETE FROM anomaly_alerts WHERE simulated = 1').run();
  await bumpEpoch(env);
  return res.meta.changes ?? 0;
}
