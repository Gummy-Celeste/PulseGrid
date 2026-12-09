import { z } from 'zod';
import { ANOMALY_DEFAULTS, type AnomalyRulesConfig } from '@pulsegrid/shared-types';
import { bumpEpoch } from '../storage/kv';
import type { Env } from '../types';

const RULES_KEY = 'cfg:rules';

export const anomalyRulesSchema = z.object({
  burst: z.object({
    modifiedZ: z.number().min(1.5).max(20),
    growthPct: z.number().min(50).max(5000),
    windowMinutes: z.number().int().min(15).max(1440),
    ewmaAlpha: z.number().min(0.05).max(0.95)
  }),
  rankVelocity: z.object({
    jump: z.number().int().min(3).max(100),
    topN: z.number().int().min(1).max(50)
  }),
  crossPlatform: z.object({
    minPlatforms: z.number().int().min(2).max(9),
    windowMinutes: z.number().int().min(15).max(1440)
  }),
  sentimentShock: z.object({
    heatTopPct: z.number().min(1).max(100),
    negativeDeltaPct: z.number().min(5).max(100)
  })
});

export async function getAnomalyRules(env: Env): Promise<{ rules: AnomalyRulesConfig; updated_at: string | null; is_default: boolean }> {
  try {
    const stored = await env.CACHE.get<{ rules: AnomalyRulesConfig; updated_at: string }>(RULES_KEY, 'json');
    if (stored?.rules) {
      const parsed = anomalyRulesSchema.safeParse(stored.rules);
      if (parsed.success) return { rules: parsed.data, updated_at: stored.updated_at, is_default: false };
    }
  } catch {
    /* 降级返回默认阈值 */
  }
  return { rules: ANOMALY_DEFAULTS, updated_at: null, is_default: true };
}

export async function saveAnomalyRules(env: Env, rules: AnomalyRulesConfig): Promise<{ rules: AnomalyRulesConfig; updated_at: string; is_default: false }> {
  const updated_at = new Date().toISOString();
  await env.CACHE.put(RULES_KEY, JSON.stringify({ rules, updated_at }));
  await bumpEpoch(env);
  return { rules, updated_at, is_default: false };
}
