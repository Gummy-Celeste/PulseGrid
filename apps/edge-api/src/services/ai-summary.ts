import type { AlertType, Severity } from '@pulsegrid/shared-types';
import type { Env } from '../types';

export interface AlertFacts {
  type: AlertType;
  severity: Severity;
  title: string;
  metric: string;
  z_score: number | null;
  baseline_mean: number | null;
  observed_value: number;
  surge_ratio: number | null;
}

const fmt = (n: number | null, digits = 1) => (n === null || Number.isNaN(n) ? '—' : n.toFixed(digits));

/**
 * 规则摘要（离线、确定性、零依赖）。同时是 Workers AI 不可用 / 额度耗尽 / 超时时的降级路径。
 */
export function ruleSummary(a: AlertFacts): string {
  const t = a.title.length > 40 ? `${a.title.slice(0, 40)}…` : a.title;
  switch (a.type) {
    case 'burst_spike':
      return `「${t}」热度短时爆发：当前 ${fmt(a.observed_value, 0)}，基线均值 ${fmt(a.baseline_mean, 0)}，突增 ${fmt(a.surge_ratio)}×（Modified Z=${fmt(a.z_score)}）。${a.severity === 'P1' ? '建议立即核查事件来源与扩散路径。' : '建议持续观察后续走势。'}`;
    case 'rank_velocity':
      return `「${t}」排名快速跃升至 ${fmt(a.observed_value, 0)} 位，较前序明显抬升，属于新词 / 冷门跃升信号，需确认是否为突发事件或运营推荐。`;
    case 'cross_platform':
      return `「${t}」在 2 小时内同时登上 ${fmt(a.observed_value, 0)} 个平台热榜，跨平台共振显著，事件已进入多渠道扩散阶段。`;
    case 'sentiment_shock':
      return `「${t}」所属高热事件的负面情感占比骤升（当前 ${fmt(a.observed_value * 100, 0)}%，基线 ${fmt((a.baseline_mean ?? 0) * 100, 0)}%），存在舆情风险，建议关注评论倾向。`;
  }
}

export interface SummaryResult {
  text: string;
  source: 'workers_ai' | 'rule';
}

/**
 * 事件脉络与舆情研判一句话摘要。
 *   FEATURE_WORKERS_AI=true 且 AI 绑定存在 → 调用边缘 LLM（4s 超时）
 *   任何失败（额度耗尽 / 超时 / 绑定缺失 / 返回为空）→ 静默降级为规则摘要，绝不抛错。
 */
export async function summarizeAlert(env: Env, facts: AlertFacts): Promise<SummaryResult> {
  const fallback: SummaryResult = { text: ruleSummary(facts), source: 'rule' };
  if (env.FEATURE_WORKERS_AI !== 'true' || !env.AI) return fallback;

  try {
    const prompt =
      `你是舆情分析师。请用一句话（不超过 60 个汉字）概括下列异常事件的脉络与研判。\n` +
      `事件：${facts.title}\n类型：${facts.type}\n级别：${facts.severity}\n` +
      `观测值：${fmt(facts.observed_value, 0)}；基线：${fmt(facts.baseline_mean, 0)}；突增倍率：${fmt(facts.surge_ratio)}；Z：${fmt(facts.z_score)}`;
    const run = env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
      messages: [
        { role: 'system', content: '只输出一句中文研判，不要前缀、不要换行。' },
        { role: 'user', content: prompt }
      ],
      max_tokens: 120
    }) as Promise<{ response?: string }>;
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('ai timeout')), 4000));
    const res = await Promise.race([run, timeout]);
    const text = res.response?.trim().replace(/\s+/g, ' ');
    if (!text) return fallback;
    return { text: text.slice(0, 300), source: 'workers_ai' };
  } catch {
    return fallback;
  }
}
