import { apiGet, type Envelope } from '$lib/api/client';
import type { BoardData, Category, KpiData, SourceId } from '$lib/api/types';

export type BoardWindow = '1h' | '6h' | '24h' | '7d' | 'all';
export type BoardScope = 'all' | SourceId;

export function fetchBoard(params: {
  scope: BoardScope;
  window: BoardWindow;
  category?: Category | 'all';
  limit?: number;
  force?: boolean;
}): Promise<Envelope<BoardData>> {
  const qs = new URLSearchParams({
    scope: params.scope,
    window: params.window,
    limit: String(params.limit ?? 80)
  });
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  return apiGet<BoardData>(`/api/board?${qs.toString()}`, { ttl: 15_000, force: params.force });
}

export function fetchKpi(force = false): Promise<Envelope<KpiData>> {
  return apiGet<KpiData>('/api/kpi', { ttl: 20_000, force });
}
