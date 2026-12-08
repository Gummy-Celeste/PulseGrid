import { apiGet, type Envelope } from '$lib/api/client';
import type { Category, FacetsData, NewsListItem, SentimentLabel, SourceId } from '$lib/api/types';

export function fetchCorpusPage(params: {
  q?: string;
  source?: SourceId | 'all';
  category?: Category | 'all';
  sentiment?: SentimentLabel | 'all';
  hasBody?: boolean;
  sort?: 'time' | 'heat';
  cursor?: string | null;
  limit?: number;
  force?: boolean;
}): Promise<Envelope<{ items: NewsListItem[] }>> {
  const qs = new URLSearchParams({
    sort: params.sort ?? 'heat',
    limit: String(params.limit ?? 40)
  });
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.source && params.source !== 'all') qs.set('source', params.source);
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.sentiment && params.sentiment !== 'all') qs.set('sentiment', params.sentiment);
  if (params.hasBody) qs.set('has_body', '1');
  if (params.cursor) qs.set('cursor', params.cursor);
  return apiGet<{ items: NewsListItem[] }>(`/api/news?${qs.toString()}`, { ttl: 20_000, force: params.force });
}

export function fetchFacets(force = false): Promise<Envelope<FacetsData>> {
  return apiGet<FacetsData>('/api/stats/facets', { ttl: 30_000, force });
}
