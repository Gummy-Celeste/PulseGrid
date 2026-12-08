import { apiDelete, apiGet, apiPost, apiPut, type Envelope } from '$lib/api/client';
import type { AlertItem, AlertStatus, AlertType, AnomalyRulesConfig, RulesData, Severity } from '$lib/api/types';

export function fetchAlerts(params: {
  status?: AlertStatus | 'all';
  severity?: Severity | 'all';
  type?: AlertType | 'all';
  simulated?: 'all' | 'real' | 'sim';
  cursor?: string | null;
  limit?: number;
  force?: boolean;
}): Promise<Envelope<{ items: AlertItem[] }>> {
  const qs = new URLSearchParams({ limit: String(params.limit ?? 50) });
  if (params.status && params.status !== 'all') qs.set('status', params.status);
  if (params.severity && params.severity !== 'all') qs.set('severity', params.severity);
  if (params.type && params.type !== 'all') qs.set('type', params.type);
  if (params.simulated === 'real') qs.set('simulated', '0');
  else if (params.simulated === 'sim') qs.set('simulated', '1');
  if (params.cursor) qs.set('cursor', params.cursor);
  return apiGet<{ items: AlertItem[] }>(`/api/alerts?${qs.toString()}`, { ttl: 10_000, force: params.force });
}

export const fetchRules = (force = false) => apiGet<RulesData>('/api/admin/rules', { ttl: 30_000, force });
export const updateRules = (rules: AnomalyRulesConfig) => apiPut<RulesData>('/api/admin/rules', rules);
export const triggerSimulatedAlert = (kind: AlertType, severity: Severity) =>
  apiPost<{ id: string; title: string }>('/api/admin/alerts/simulate', { kind, severity });
export const removeSimulatedAlerts = () => apiDelete<{ removed: number }>('/api/admin/alerts/simulated');
