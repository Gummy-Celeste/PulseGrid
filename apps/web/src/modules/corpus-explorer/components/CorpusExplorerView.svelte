<script lang="ts">
  import { untrack } from 'svelte';
  import '../styles/corpus.css';
  import { page } from '$app/state';
  import type { NewsListItem } from '$lib/api/types';
  import {
    absDateTime,
    CATEGORY_LABEL,
    fmtCompact,
    fmtInt,
    fmtPct,
    SENTIMENT_LABEL,
    sourcePlat,
    sourceShort
  } from '$lib/format';
  import { inspector } from '$lib/inspector/inspector.svelte';
  import Button from '$lib/ui/Button.svelte';
  import DataTable from '$lib/ui/DataTable.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import FilterBar from '$lib/ui/FilterBar.svelte';
  import Icon from '$lib/ui/Icon.svelte';
  import MetricCard from '$lib/ui/MetricCard.svelte';
  import SegmentedControl from '$lib/ui/SegmentedControl.svelte';
  import SentimentBar from '$lib/ui/SentimentBar.svelte';
  import SourceBadge from '$lib/ui/SourceBadge.svelte';
  import Switch from '$lib/ui/Switch.svelte';
  import type { Column } from '$lib/ui/types';
  import { corpusExplorerStore as store } from '../stores/corpus.svelte';

  let searchDraft = $state(store.query);

  // 从 URL ?q= 同步初始查询词（例如从详情实体关键词或 Cmd+K 穿透跳转）
  $effect(() => {
    const urlQ = page.url.searchParams.get('q') ?? '';
    untrack(() => {
      if (urlQ && urlQ !== store.query) {
        store.query = urlQ;
        searchDraft = urlQ;
      }
    });
  });

  $effect(() => {
    untrack(() => void store.loadFacets());
  });

  $effect(() => {
    void store.query;
    void store.source;
    void store.category;
    void store.sentiment;
    void store.onlyWithBody;
    void store.sort;
    untrack(() => void store.load());
  });

  function submitSearch(e: SubmitEvent) {
    e.preventDefault();
    store.query = searchDraft.trim();
  }

  const columns: Column[] = [
    { key: 'source', label: '来源', width: '5.5rem', prio: 1, skeleton: '4rem' },
    { key: 'title', label: '资讯标题与摘要', width: 'minmax(15rem, 1fr)', prio: 1, skeleton: '82%' },
    { key: 'lake', label: '归档内容', width: '7.5rem', prio: 2, skeleton: '6rem' },
    { key: 'senti', label: '情感倾向', width: '5rem', prio: 3, skeleton: '4rem' },
    { key: 'time', label: '发布时间', width: '6.5rem', prio: 2, skeleton: '5rem' },
    { key: 'heat', label: '热度', width: '5rem', prio: 1, align: 'end', skeleton: '3.8rem' }
  ];

  const cov = $derived(store.facets?.coverage ?? null);
  const selectedId = $derived(inspector.open && inspector.subject?.kind === 'item' ? inspector.subject.id : null);
</script>

<div class="page">
  <header class="page-head">
    <div class="page-head__titles">
      <h1>全网资讯语料库</h1>
      <p class="page-head__subtitle">按来源平台、内容领域与情感倾向多维筛选，穿透查阅归档正文与原始采集快照</p>
    </div>

    <div class="cluster">
      <Switch bind:checked={store.onlyWithBody} label="仅看含全文报道" />
      <Button
        compact
        onclick={() => {
          store.resetFilters();
          searchDraft = '';
        }}
      >
        重置筛选
      </Button>
    </div>
  </header>

  <!-- 语料资产覆盖概览卡（产品化表达，零数据库术语泄露） -->
  <section class="kpi-grid" aria-label="语料归档规模">
    <MetricCard
      label="已收录资讯总量"
      value={cov?.total ?? null}
      delta={cov ? '覆盖 9 大主流媒体与社交热榜源' : null}
      dir="up"
    />
    <MetricCard
      label="全文归档正文"
      value={cov?.with_body ?? null}
      delta={cov && cov.total > 0 ? `正文覆盖率 ${fmtPct((cov.with_body / cov.total) * 100)} · 支持在线阅读` : null}
      dir="up"
    />
    <MetricCard
      label="原始采集快照"
      value={cov?.with_raw ?? null}
      delta={cov && cov.total > 0 ? `快照溯源率 ${fmtPct((cov.with_raw / cov.total) * 100)} · 完整保留采集现场` : null}
      dir="up"
    />
    <MetricCard
      label="归档配图资产"
      value={cov?.with_image ?? null}
      delta="高清压缩归档 · 边缘高速分发"
    />
  </section>

  <div class="ce-layout">
    <!-- 左侧多维分面导航栏 -->
    <aside class="ce-facets" aria-label="多维分面筛选">
      <div class="stack">
        <div class="section__head">
          <h2 class="section__title">来源平台</h2>
          {#if store.source !== 'all'}
            <button type="button" class="ce-clear-btn" onclick={() => (store.source = 'all')}>重置</button>
          {/if}
        </div>
        <div class="ce-facet-list">
          {#each store.facets?.by_source ?? [] as fs (fs.source_id)}
            <button
              type="button"
              class="ce-facet-btn"
              aria-pressed={store.source === fs.source_id}
              onclick={() => (store.source = store.source === fs.source_id ? 'all' : fs.source_id)}
            >
              <span class="cluster">
                <i class="ce-plat-dot" style:background="var(--plat-{sourcePlat(fs.source_id)})"></i>
                <span>{sourceShort(fs.source_id)}</span>
              </span>
              <span class="num text-3">{fmtInt(fs.count)}</span>
            </button>
          {/each}
        </div>
      </div>

      <hr />

      <div class="stack">
        <div class="section__head">
          <h2 class="section__title">内容领域</h2>
          {#if store.category !== 'all'}
            <button type="button" class="ce-clear-btn" onclick={() => (store.category = 'all')}>重置</button>
          {/if}
        </div>
        <div class="ce-facet-list">
          {#each store.facets?.by_category ?? [] as fc (fc.category)}
            <button
              type="button"
              class="ce-facet-btn"
              aria-pressed={store.category === fc.category}
              onclick={() => (store.category = store.category === fc.category ? 'all' : fc.category)}
            >
              <span>{CATEGORY_LABEL[fc.category] ?? fc.category}</span>
              <span class="num text-3">{fmtInt(fc.count)}</span>
            </button>
          {/each}
        </div>
      </div>

      <hr />

      <div class="stack">
        <div class="section__head">
          <h2 class="section__title">情感倾向</h2>
          {#if store.sentiment !== 'all'}
            <button type="button" class="ce-clear-btn" onclick={() => (store.sentiment = 'all')}>重置</button>
          {/if}
        </div>
        <div class="ce-facet-list">
          {#each store.facets?.by_sentiment ?? [] as fse (fse.sentiment_label)}
            <button
              type="button"
              class="ce-facet-btn"
              aria-pressed={store.sentiment === fse.sentiment_label}
              onclick={() => (store.sentiment = store.sentiment === fse.sentiment_label ? 'all' : fse.sentiment_label)}
            >
              <span>{SENTIMENT_LABEL[fse.sentiment_label]}</span>
              <span class="num text-3">{fmtInt(fse.count)}</span>
            </button>
          {/each}
        </div>
      </div>
    </aside>

    <!-- 右侧 Google 风格全胶囊搜索框 + 结果列表 -->
    <div class="stack" style="gap: var(--sp-4)">
      <form class="ce-searchbar" onsubmit={submitSearch}>
        <span class="ce-searchbar__icon" aria-hidden="true"><Icon name="search" size={18} /></span>
        <input
          type="search"
          placeholder="搜索新闻标题、正文内容或热点关键词..."
          aria-label="全文检索关键词"
          bind:value={searchDraft}
        />
        {#if searchDraft}
          <button
            type="button"
            class="ce-searchbar__clear"
            aria-label="清空搜索词"
            onclick={() => {
              searchDraft = '';
              store.query = '';
            }}
          >
            <Icon name="close" size={14} />
          </button>
        {/if}
        <button type="submit" class="ce-searchbar__btn">
          <span>搜索</span>
        </button>
      </form>

      <FilterBar label="检索结果排序与统计">
        <div class="cluster text-xs text-2">
          {#if store.query}
            <span>搜索词：<strong>「{store.query}」</strong></span>
          {:else}
            <span>当前展示全部已收录资讯</span>
          {/if}
          {#if store.meta}
            <span class="num text-3">· 响应 {store.meta.took_ms} ms</span>
          {/if}
        </div>

        {#snippet trailing()}
          <SegmentedControl
            compact
            label="排序方式"
            bind:value={store.sort}
            options={[
              { value: 'heat', label: '按热度优先' },
              { value: 'time', label: '按最新发布' }
            ]}
          />
        {/snippet}
      </FilterBar>

      {#if store.error}
        <EmptyState tone="error" title="检索服务响应异常" detail={store.error} action={{ label: '重试', run: () => void store.load(true) }} />
      {:else}
        <div class="panel">
          <DataTable
            label="全网资讯语料列表"
            {columns}
            rows={store.items}
            rowKey={(r) => r.id}
            selectedKey={selectedId}
            loading={store.loading}
            animateReorder={false}
            onselect={(row) =>
              inspector.show({
                kind: 'item',
                id: row.id,
                tab: row.has_body ? 'body' : 'overview',
                seed: row
              })}
          >
            {#snippet cell(row: NewsListItem, col: Column)}
              {#if col.key === 'source'}
                <SourceBadge id={row.source_id} />
              {:else if col.key === 'title'}
                <div class="lm-title-wrap">
                  <span class="data-grid__title">{row.title}</span>
                  {#if row.summary}
                    <span class="aa-summary">{row.summary}</span>
                  {/if}
                </div>
              {:else if col.key === 'lake'}
                <span class="ce-lake-tags">
                  {#if row.has_body}
                    <span class="badge ce-tag-body num" title="支持在线阅读完整正文">全文 {fmtInt(row.content_chars)}字</span>
                  {:else}
                    <span class="badge">摘要</span>
                  {/if}
                  {#if row.has_image}<span class="badge badge--outline" title="含归档配图">配图</span>{/if}
                </span>
              {:else if col.key === 'senti'}
                <SentimentBar score={row.sentiment_score} label={row.sentiment_label} />
              {:else if col.key === 'time'}
                <span class="mono text-xs text-2">{absDateTime(row.published_at)}</span>
              {:else if col.key === 'heat'}
                <span class="mono text-xs" data-num>{fmtCompact(row.heat)}</span>
              {/if}
            {/snippet}

            {#snippet empty()}
              <div class="panel__body">
                <EmptyState
                  title="未找到匹配的资讯记录"
                  detail="请尝试放宽左侧平台与领域筛选条件，或更换其他关键词。"
                  action={{
                    label: '重置全部筛选条件',
                    run: () => {
                      store.resetFilters();
                      searchDraft = '';
                    }
                  }}
                />
              </div>
            {/snippet}
          </DataTable>

          {#if store.nextCursor}
            <div class="panel__body" style="display:flex;justify-content:center">
              <Button compact disabled={store.loadingMore} onclick={() => void store.loadMore()}>
                {store.loadingMore ? '加载中…' : '加载更多资讯'}
              </Button>
            </div>
          {/if}
        </div>
      {/if}
    </div>
  </div>
</div>
