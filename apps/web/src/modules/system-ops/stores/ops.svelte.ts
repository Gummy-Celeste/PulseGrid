import { invalidateCache, peekCache } from '$lib/api/client';
import { stream } from '$lib/api/sse.svelte';
import type { CrawlRun, HealthData, SourceRecord } from '$lib/api/types';
import {
  fetchHealth,
  fetchReportJson,
  fetchRuns,
  fetchSources,
  purgeEdgeCache,
  type DatasetReportSummary
} from '../api/ops.api';

export class SystemOpsStore {
  health = $state<HealthData | null>(null);
  sources = $state<SourceRecord[]>([]);
  runs = $state<CrawlRun[]>([]);
  report = $state<DatasetReportSummary | null>(null);

  loading = $state(false);
  error = $state<string | null>(null);
  purging = $state(false);
  opsMsg = $state<string | null>(null);

  async load(force = false): Promise<void> {
    if (!force) {
      const ch = peekCache<HealthData>('/api/health', Infinity);
      const cs = peekCache<{ items: SourceRecord[] }>('/api/ops/sources', Infinity);
      const cr = peekCache<{ items: CrawlRun[] }>('/api/ops/runs?limit=30', Infinity);
      const crep = peekCache<DatasetReportSummary>('/api/export/report', Infinity);
      if (ch) this.health = ch.data;
      if (cs) this.sources = cs.data.items;
      if (cr) this.runs = cr.data.items;
      if (crep) this.report = crep.data;
    }
    this.loading = this.sources.length === 0 && this.runs.length === 0;
    this.error = null;
    try {
      const [h, s, r, rep] = await Promise.all([
        fetchHealth(force),
        fetchSources(force),
        fetchRuns(force),
        fetchReportJson(force)
      ]);
      this.health = h.data;
      this.sources = s.data.items;
      this.runs = r.data.items;
      this.report = rep.data;
    } catch (e) {
      if (this.sources.length === 0) {
        this.error = e instanceof Error ? e.message : '加载系统运行状态失败';
      }
    } finally {
      this.loading = false;
    }
  }

  async purgeCache(): Promise<void> {
    this.purging = true;
    this.opsMsg = null;
    try {
      const res = await purgeEdgeCache();
      invalidateCache();
      this.opsMsg = `云端数据缓存已刷新（版本 #${res.epoch}）`;
      await this.load(true);
    } catch (e) {
      this.opsMsg = e instanceof Error ? e.message : '刷新缓存失败';
    } finally {
      this.purging = false;
    }
  }

  connectStream(): () => void {
    return stream.on('crawl_run', () => {
      void this.load(true);
    });
  }
}

export const systemOpsStore = new SystemOpsStore();
