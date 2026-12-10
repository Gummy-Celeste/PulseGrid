import { peekCache } from '$lib/api/client';
import type { ResonanceData, SourceId, TrendsData } from '$lib/api/types';
import type { TrendMarker, TrendSeries } from '$lib/charts/types';
import { SOURCE_IDS, sourceName, sourcePlat } from '$lib/format';
import { fetchResonance, fetchTrends, type TrendWindow } from '../api/trends.api';

export class TrendAnalyticsStore {
  window = $state<TrendWindow>('7d');
  metricMode = $state<'heat' | 'items'>('heat');
  topologyMode = $state<'matrix' | 'force'>('matrix');

  trends = $state<TrendsData | null>(null);
  resonance = $state<ResonanceData | null>(null);
  loading = $state(false);
  error = $state<string | null>(null);

  #seq = 0;

  readonly chartSeries = $derived.by<TrendSeries[]>(() => {
    const t = this.trends;
    if (!t) return [];
    // 优先使用按真实发布时间分桶的完整多日多平台序列；若快照点更密集则采用快照序列
    const pubSeries = t.published_series ?? [];
    const snapSeries = t.snapshots ?? [];
    const raw = pubSeries.length >= snapSeries.length ? pubSeries : snapSeries;
    const bySource = new Map<string, Map<number, number>>();
    for (const row of raw) {
      const ms = Date.parse(row.bucket_start);
      if (Number.isNaN(ms)) continue;
      // 过滤极端历史年份（如 HN 早期经典帖回溯到 2011 年）在 'all' 模式下把时间轴拉成 15 年的问题：仅聚焦近 14 天活跃演化
      if (this.window === 'all' && Date.now() - ms > 14 * 86_400_000) continue;
      let m = bySource.get(row.source_id);
      if (!m) bySource.set(row.source_id, (m = new Map()));
      const val = this.metricMode === 'heat' ? row.heat : row.items;
      m.set(ms, (m.get(ms) ?? 0) + val);
    }

    return SOURCE_IDS.map((sid: SourceId) => {
      const pts = [...(bySource.get(sid)?.entries() ?? [])]
        .sort((a, b) => a[0] - b[0])
        .map(([ms, v]) => ({ t: ms, v }));
      return {
        key: sid,
        label: sourceName(sid),
        plat: sourcePlat(sid),
        points: pts
      };
    }).filter((s) => s.points.length > 0);
  });

  readonly chartMarkers = $derived.by<TrendMarker[]>(() => {
    const t = this.trends;
    if (!t) return [];
    return (t.anomalies ?? [])
      .map((a) => ({
        id: a.id,
        t: Date.parse(a.triggered_at),
        severity: a.severity,
        title: a.title,
        simulated: a.simulated
      }))
      .filter((m) => !Number.isNaN(m.t));
  });

  async load(force = false): Promise<void> {
    const seq = ++this.#seq;
    const cachedTrends = !force ? peekCache<TrendsData>(`/api/stats/trends?window=${this.window}&granularity=hour`, Infinity) : null;
    const cachedRes = !force ? peekCache<ResonanceData>('/api/stats/resonance', Infinity) : null;
    if (cachedTrends) this.trends = cachedTrends.data;
    if (cachedRes) this.resonance = cachedRes.data;
    this.loading = !this.trends || !this.resonance;
    this.error = null;
    try {
      const [tr, rs] = await Promise.all([fetchTrends(this.window, force), fetchResonance(force)]);
      if (seq !== this.#seq) return;
      this.trends = tr.data;
      this.resonance = rs.data;
    } catch (e) {
      if (seq === this.#seq && !this.trends) {
        this.error = e instanceof Error ? e.message : '加载趋势分析数据失败';
      }
    } finally {
      if (seq === this.#seq) this.loading = false;
    }
  }
}

export const trendAnalyticsStore = new TrendAnalyticsStore();
