import { ANOMALY_DEFAULTS } from '@pulsegrid/shared-types';
import { invalidateCache, peekCache } from '$lib/api/client';
import { stream } from '$lib/api/sse.svelte';
import type { AlertItem, AlertStatus, AlertType, AnomalyRulesConfig, Severity } from '$lib/api/types';
import { fetchAlerts, fetchRules, removeSimulatedAlerts, triggerSimulatedAlert, updateRules } from '../api/alerts.api';

export class AnomalyAlertsStore {
  viewTab = $state<'queue' | 'rules'>('queue');
  status = $state<AlertStatus | 'all'>('all');
  severity = $state<Severity | 'all'>('all');
  type = $state<AlertType | 'all'>('all');
  simFilter = $state<'all' | 'real' | 'sim'>('all');

  items = $state<AlertItem[]>([]);
  nextCursor = $state<string | null>(null);
  loading = $state(false);
  loadingMore = $state(false);
  error = $state<string | null>(null);
  pendingCount = $state(0);

  rulesDraft = $state<AnomalyRulesConfig>(structuredClone(ANOMALY_DEFAULTS));
  rulesUpdatedAt = $state<string | null>(null);
  rulesIsDefault = $state(true);
  savingRules = $state(false);
  rulesMsg = $state<string | null>(null);

  #seq = 0;

  async load(force = false): Promise<void> {
    const seq = ++this.#seq;
    const qs = new URLSearchParams({ limit: '50' });
    if (this.status !== 'all') qs.set('status', this.status);
    if (this.severity !== 'all') qs.set('severity', this.severity);
    if (this.type !== 'all') qs.set('type', this.type);
    if (this.simFilter === 'real') qs.set('simulated', '0');
    else if (this.simFilter === 'sim') qs.set('simulated', '1');
    const cached = !force ? peekCache<{ items: AlertItem[] }>(`/api/alerts?${qs.toString()}`, Infinity) : null;
    if (cached) {
      this.items = cached.data.items;
      this.nextCursor = cached.meta.next_cursor ?? null;
    }
    this.loading = this.items.length === 0;
    this.error = null;
    try {
      const res = await fetchAlerts({
        status: this.status,
        severity: this.severity,
        type: this.type,
        simulated: this.simFilter,
        limit: 50,
        force
      });
      if (seq !== this.#seq) return;
      this.items = res.data.items;
      this.nextCursor = res.meta.next_cursor ?? null;
    } catch (e) {
      if (seq === this.#seq && this.items.length === 0) {
        this.error = e instanceof Error ? e.message : '加载告警队列失败';
      }
    } finally {
      if (seq === this.#seq) this.loading = false;
    }
  }

  async loadMore(): Promise<void> {
    if (!this.nextCursor || this.loadingMore) return;
    this.loadingMore = true;
    try {
      const res = await fetchAlerts({
        status: this.status,
        severity: this.severity,
        type: this.type,
        simulated: this.simFilter,
        cursor: this.nextCursor,
        limit: 50
      });
      const existing = new Set(this.items.map((x) => x.id));
      this.items = [...this.items, ...res.data.items.filter((x) => !existing.has(x.id))];
      this.nextCursor = res.meta.next_cursor ?? null;
    } finally {
      this.loadingMore = false;
    }
  }

  async loadRules(force = false): Promise<void> {
    try {
      const res = await fetchRules(force);
      this.rulesDraft = structuredClone(res.data.rules);
      this.rulesUpdatedAt = res.data.updated_at;
      this.rulesIsDefault = res.data.is_default;
    } catch {
      /* 保留默认阈值 */
    }
  }

  async saveRules(): Promise<void> {
    this.savingRules = true;
    this.rulesMsg = null;
    try {
      const saved = await updateRules(this.rulesDraft);
      this.rulesDraft = structuredClone(saved.rules);
      this.rulesUpdatedAt = saved.updated_at;
      this.rulesIsDefault = false;
      invalidateCache('/api/admin/rules');
      this.rulesMsg = '预警阈值配置已保存，将在下一轮采集中自动生效';
    } catch (e) {
      this.rulesMsg = e instanceof Error ? e.message : '保存规则失败';
    } finally {
      this.savingRules = false;
    }
  }

  resetRulesToDefault(): void {
    this.rulesDraft = structuredClone(ANOMALY_DEFAULTS);
    this.rulesMsg = '已恢复默认阈值草案（点击「保存阈值配置」生效）';
  }

  async injectSim(kind: AlertType, severity: Severity): Promise<string | null> {
    const res = await triggerSimulatedAlert(kind, severity);
    invalidateCache();
    this.pendingCount = 0;
    await this.load(true);
    return res.id;
  }

  async clearSim(): Promise<number> {
    const res = await removeSimulatedAlerts();
    invalidateCache();
    await this.load(true);
    return res.removed;
  }

  connectStream(): () => void {
    return stream.on('alert', () => {
      this.pendingCount += 1;
    });
  }
}

export const anomalyAlertsStore = new AnomalyAlertsStore();
