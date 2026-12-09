import { apiGet, type Envelope } from '$lib/api/client';
import type { ResonanceData, TrendsData } from '$lib/api/types';

export type TrendWindow = '6h' | '24h' | '7d' | 'all';

export function fetchTrends(window: TrendWindow, force = false): Promise<Envelope<TrendsData>> {
  return apiGet<TrendsData>(`/api/stats/trends?window=${window}&granularity=hour`, { ttl: 30_000, force });
}

export function fetchResonance(force = false): Promise<Envelope<ResonanceData>> {
  return apiGet<ResonanceData>('/api/stats/resonance', { ttl: 30_000, force });
}
