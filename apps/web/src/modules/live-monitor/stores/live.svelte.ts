import { peekCache } from '$lib/api/client';
import { stream } from '$lib/api/sse.svelte';
import type { ApiMeta, BoardData, Category, KpiData, NewsListItem } from '$lib/api/types';
import { fetchBoard, fetchKpi, type BoardScope, type BoardWindow } from '../api/board.api';

export type ClientSort = 'heat' | 'delta' | 'sentiment_neg' | 'time';

export class LiveMonitorStore {
  scope = $state<BoardScope>('all');
  window = $state<BoardWindow>('24h');
  category = $state<Category | 'all'>('all');
  sortBy = $state<ClientSort>('heat');
  keyword = $state('');

  /** false = 暂停锁定（新数据进入顶部非侵入胶囊）；true = 实时流自动合入 */
  followLive = $state(false);

  items = $state<NewsListItem[]>([]);
  kpi = $state<KpiData | null>(null);
  meta = $state<ApiMeta | null>(null);
  loading = $state(false);
  error = $state<string | null>(null);

  pendingNew = $state(0);
  pendingUpdated = $state(0);
  pendingAlerts = $state(0);

  #seq = 0;

  /** 客户端内存即时筛选与重排（0ms 延迟，触发 DataTable FLIP 平滑位移动画） */
  readonly visibleItems = $derived.by<NewsListItem[]>(() => {
    const kw = this.keyword.trim().toLowerCase();
    const filtered = kw
      ? this.items.filter((it) => it.title.toLowerCase().includes(kw) || (it.summary?.toLowerCase().includes(kw) ?? false))
      : this.items;

    const arr = [...filtered];
    if (this.sortBy === 'heat') arr.sort((a, b) => b.heat - a.heat);
    else if (this.sortBy === 'delta') arr.sort((a, b) => (b.delta_pct ?? -999) - (a.delta_pct ?? -999) || b.heat - a.heat);
    else if (this.sortBy === 'sentiment_neg') arr.sort((a, b) => a.sentiment_score - b.sentiment_score || b.heat - a.heat);
    else if (this.sortBy === 'time') arr.sort((a, b) => (a.published_at < b.published_at ? 1 : -1));
    return arr;
  });

  readonly hasPending = $derived(this.pendingNew > 0 || this.pendingUpdated > 0 || this.pendingAlerts > 0);

  async load(force = false): Promise<void> {
    const seq = ++this.#seq;
    const qs = new URLSearchParams({ scope: this.scope, window: this.window, limit: '80' });
    if (this.category && this.category !== 'all') qs.set('category', this.category);
    const cachedBoard = !force ? peekCache<BoardData>(`/api/board?${qs.toString()}`, Infinity) : null;
    const cachedKpi = !force ? peekCache<KpiData>('/api/kpi', Infinity) : null;
    if (cachedBoard) {
      this.items = cachedBoard.data.items;
      this.meta = cachedBoard.meta;
    }
    if (cachedKpi) this.kpi = cachedKpi.data;
    this.loading = this.items.length === 0;
    this.error = null;
    try {
      const [bRes, kRes] = await Promise.all([
        fetchBoard({ scope: this.scope, window: this.window, category: this.category, limit: 80, force }),
        fetchKpi(force)
      ]);
      if (seq !== this.#seq) return;
      this.items = bRes.data.items;
      this.meta = bRes.meta;
      this.kpi = kRes.data;
    } catch (e) {
      if (seq === this.#seq && this.items.length === 0) {
        this.error = e instanceof Error ? e.message : '加载热榜失败';
      }
    } finally {
      if (seq === this.#seq) this.loading = false;
    }
  }

  async mergePending(): Promise<void> {
    this.pendingNew = 0;
    this.pendingUpdated = 0;
    this.pendingAlerts = 0;
    await this.load(true);
  }

  /** 绑定 SSE 监听；返回清理函数 */
  connectStream(): () => void {
    const offHeat = stream.on('heat_update', (ev) => {
      if (this.followLive && !this.keyword.trim()) {
        void this.load(true);
      } else {
        this.pendingNew += ev.new_items;
        this.pendingUpdated += ev.updated_items;
      }
    });
    const offAlert = stream.on('alert', () => {
      if (this.followLive && !this.keyword.trim()) {
        void this.load(true);
      } else {
        this.pendingAlerts += 1;
      }
    });
    return () => {
      offHeat();
      offAlert();
    };
  }
}

export const liveMonitorStore = new LiveMonitorStore();
