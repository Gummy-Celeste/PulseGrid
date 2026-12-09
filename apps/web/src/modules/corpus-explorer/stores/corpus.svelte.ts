import { peekCache } from '$lib/api/client';
import type { ApiMeta, Category, FacetsData, NewsListItem, SentimentLabel, SourceId } from '$lib/api/types';
import { fetchCorpusPage, fetchFacets } from '../api/corpus.api';

export class CorpusExplorerStore {
  query = $state('');
  source = $state<SourceId | 'all'>('all');
  category = $state<Category | 'all'>('all');
  sentiment = $state<SentimentLabel | 'all'>('all');
  onlyWithBody = $state(false);
  sort = $state<'heat' | 'time'>('heat');

  items = $state<NewsListItem[]>([]);
  facets = $state<FacetsData | null>(null);
  meta = $state<ApiMeta | null>(null);
  nextCursor = $state<string | null>(null);

  loading = $state(false);
  loadingMore = $state(false);
  error = $state<string | null>(null);

  #seq = 0;

  async loadFacets(force = false): Promise<void> {
    const cached = !force ? peekCache<FacetsData>('/api/stats/facets', Infinity) : null;
    if (cached) this.facets = cached.data;
    try {
      const res = await fetchFacets(force);
      this.facets = res.data;
    } catch {
      /* 静默 */
    }
  }

  async load(force = false): Promise<void> {
    const seq = ++this.#seq;
    const qs = new URLSearchParams({ sort: this.sort, limit: '45' });
    if (this.query.trim()) qs.set('q', this.query.trim());
    if (this.source !== 'all') qs.set('source', this.source);
    if (this.category !== 'all') qs.set('category', this.category);
    if (this.sentiment !== 'all') qs.set('sentiment', this.sentiment);
    if (this.onlyWithBody) qs.set('has_body', '1');
    const cached = !force ? peekCache<{ items: NewsListItem[] }>(`/api/news?${qs.toString()}`, Infinity) : null;
    if (cached) {
      this.items = cached.data.items;
      this.meta = cached.meta;
      this.nextCursor = cached.meta.next_cursor ?? null;
    }
    this.loading = this.items.length === 0;
    this.error = null;
    try {
      const res = await fetchCorpusPage({
        q: this.query,
        source: this.source,
        category: this.category,
        sentiment: this.sentiment,
        hasBody: this.onlyWithBody,
        sort: this.sort,
        limit: 45,
        force
      });
      if (seq !== this.#seq) return;
      this.items = res.data.items;
      this.meta = res.meta;
      this.nextCursor = res.meta.next_cursor ?? null;
    } catch (e) {
      if (seq === this.#seq && this.items.length === 0) {
        this.error = e instanceof Error ? e.message : '检索资讯语料失败';
      }
    } finally {
      if (seq === this.#seq) this.loading = false;
    }
  }

  async loadMore(): Promise<void> {
    if (!this.nextCursor || this.loadingMore) return;
    this.loadingMore = true;
    try {
      const res = await fetchCorpusPage({
        q: this.query,
        source: this.source,
        category: this.category,
        sentiment: this.sentiment,
        hasBody: this.onlyWithBody,
        sort: this.sort,
        cursor: this.nextCursor,
        limit: 45
      });
      const seen = new Set(this.items.map((i) => i.id));
      this.items = [...this.items, ...res.data.items.filter((i) => !seen.has(i.id))];
      this.nextCursor = res.meta.next_cursor ?? null;
    } finally {
      this.loadingMore = false;
    }
  }

  resetFilters(): void {
    this.query = '';
    this.source = 'all';
    this.category = 'all';
    this.sentiment = 'all';
    this.onlyWithBody = false;
  }
}

export const corpusExplorerStore = new CorpusExplorerStore();
