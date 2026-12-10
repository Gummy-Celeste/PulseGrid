<script lang="ts">
  import { untrack } from 'svelte';
  import '../styles/live.css';
  import type { Category, NewsListItem } from '$lib/api/types';
  import Sparkline from '$lib/charts/Sparkline.svelte';
  import {
    CATEGORY_LABEL,
    fmtCompact,
    fmtInt,
    relTime,
    SOURCE_IDS,
    sourcePlat,
    sourceShort
  } from '$lib/format';
  import { inspector, subjectKey } from '$lib/inspector/inspector.svelte';
  import Button from '$lib/ui/Button.svelte';
  import DataTable from '$lib/ui/DataTable.svelte';
  import DeltaTag from '$lib/ui/DeltaTag.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import FilterBar from '$lib/ui/FilterBar.svelte';
  import Icon from '$lib/ui/Icon.svelte';
  import LiveUpdateBanner from '$lib/ui/LiveUpdateBanner.svelte';
  import MetricCard from '$lib/ui/MetricCard.svelte';
  import SegmentedControl from '$lib/ui/SegmentedControl.svelte';
  import SentimentBar from '$lib/ui/SentimentBar.svelte';
  import SeverityBadge from '$lib/ui/SeverityBadge.svelte';
  import SourceBadge from '$lib/ui/SourceBadge.svelte';
  import Switch from '$lib/ui/Switch.svelte';
  import type { Column } from '$lib/ui/types';
  import type { BoardWindow } from '../api/board.api';
  import { liveMonitorStore as store, type ClientSort } from '../stores/live.svelte';

  $effect(() => {
    void store.scope;
    void store.window;
    void store.category;
    untrack(() => void store.load());
  });

  $effect(() => store.connectStream());

  const columns: Column[] = [
    { key: 'rank', label: '排名', width: '2.75rem', prio: 1, skeleton: '1.6rem' },
    { key: 'trend', label: '增幅', width: '4.25rem', prio: 2, skeleton: '3rem' },
    { key: 'title', label: '热点事件', width: 'minmax(15rem, 1fr)', prio: 1, skeleton: '78%' },
    { key: 'source', label: '来源', width: '5.5rem', prio: 2, skeleton: '4rem' },
    { key: 'spark', label: '24H 走势', width: '6.5rem', prio: 3, skeleton: '5.5rem' },
    { key: 'senti', label: '情感倾向', width: '5.25rem', prio: 2, skeleton: '4.5rem' },
    { key: 'alert', label: '预警', width: '3.25rem', prio: 1, skeleton: '2rem' },
    { key: 'heat', label: '实时热度', width: '5.5rem', prio: 1, align: 'end', skeleton: '4rem' }
  ];

  const windows: { value: BoardWindow; label: string }[] = [
    { value: '1h', label: '1H' },
    { value: '6h', label: '6H' },
    { value: '24h', label: '24H' },
    { value: '7d', label: '7D' },
    { value: 'all', label: '全部' }
  ];

  const sorts: { value: ClientSort; label: string }[] = [
    { value: 'heat', label: '按热度' },
    { value: 'delta', label: '按增幅' },
    { value: 'sentiment_neg', label: '负面优先' },
    { value: 'time', label: '最新' }
  ];

  const categories = Object.entries(CATEGORY_LABEL) as [Category, string][];

  const activeAlertsTotal = $derived(
    store.kpi?.alerts?.active
      ? store.kpi.alerts.active.P1 + store.kpi.alerts.active.P2 + store.kpi.alerts.active.P3
      : null
  );
  const lastIngestAt = $derived(store.kpi?.items?.last_ingest_at ?? null);
  const ingestTimeFormat = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short'
  });
  function formatIngestTime(iso: string | null): string | null {
    if (!iso) return null;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : ingestTimeFormat.format(d);
  }
  const lastIngestLabel = $derived(formatIngestTime(lastIngestAt));
  const selectedItemId = $derived(inspector.open && inspector.subject?.kind === 'item' ? inspector.subject.id : null);
</script>

<div class="page">
  <header class="page-head">
    <div class="page-head__titles">
      <h1>实时热点脉冲</h1>
      <p class="text-xs text-3">
        最近入库（北京时间）：{#if lastIngestAt && lastIngestLabel}<time datetime={lastIngestAt}>{lastIngestLabel}</time>{:else}暂无数据{/if}
      </p>
    </div>

    <div class="cluster">
      <Switch
        bind:checked={store.followLive}
        label={store.followLive ? '实时自动同步' : '视图已锁定'}
      />
      <Button compact onclick={() => void store.mergePending()} aria-label="刷新视图，读取已入库榜单">
        <Icon name="refresh" size={14} />
        <span>刷新视图</span>
      </Button>
    </div>
  </header>

  <!-- 核心指标概览卡 -->
  <section class="kpi-grid" aria-label="核心监测指标">
    <MetricCard
      label="全网收录资讯"
      value={store.kpi?.items.total ?? null}
      loading={store.loading}
      dir="up"
      delta={store.kpi ? `全文归档 ${fmtInt(store.kpi.items.with_body)} 篇 · 配图 ${fmtInt(store.kpi.items.with_image)} 张` : null}
    />
    <MetricCard
      label="活跃异常告警"
      value={activeAlertsTotal}
      loading={store.loading}
      dir={(store.kpi?.alerts.active.P1 ?? 0) > 0 ? 'down' : 'flat'}
      delta={store.kpi ? `P1 × ${store.kpi.alerts.active.P1} · P2 × ${store.kpi.alerts.active.P2} · P3 × ${store.kpi.alerts.active.P3}` : null}
    />
    <MetricCard
      label="跨平台热点议题"
      value={store.kpi?.topics.n ?? null}
      loading={store.loading}
      dir="up"
      delta={store.kpi ? `多平台共振 ${store.kpi.topics.multi} 个 · 峰值指数 ${store.kpi.topics.max_resonance?.toFixed(1) ?? '—'}` : null}
    />
    <MetricCard
      label="服务响应延迟"
      value={store.meta ? `${store.meta.took_ms} ms` : null}
      loading={store.loading}
      dir="up"
      delta="9 / 9 数据源实时在线"
    />
  </section>

  <!-- Google 胶囊芯片 + Apple 滑块分段器过滤栏 -->
  <section class="stack">
    <div class="lm-sources" role="group" aria-label="按数据源平台筛选">
      <button type="button" class="filter-chip" aria-pressed={store.scope === 'all'} onclick={() => (store.scope = 'all')}>
        全部平台
      </button>
      {#each SOURCE_IDS as sid (sid)}
        <button type="button" class="filter-chip" aria-pressed={store.scope === sid} onclick={() => (store.scope = sid)}>
          <i class="lm-plat-dot" style:background="var(--plat-{sourcePlat(sid)})"></i>
          <span>{sourceShort(sid)}</span>
        </button>
      {/each}
    </div>

    <FilterBar label="榜单时间窗与排序控制">
      <SegmentedControl compact label="观测时间窗口" options={windows} bind:value={store.window} />
      <SegmentedControl compact label="即时重排方式" options={sorts} bind:value={store.sortBy} />

      {#snippet trailing()}
        <select class="lm-select" aria-label="领域分类筛选" bind:value={store.category}>
          <option value="all">全部领域</option>
          {#each categories as [k, lbl] (k)}
            <option value={k}>{lbl}</option>
          {/each}
        </select>

        <div class="lm-search-box">
          <span class="lm-search-box__icon" aria-hidden="true"><Icon name="search" size={14} /></span>
          <input
            class="lm-search-box__input"
            type="search"
            placeholder="筛选当前列表关键词…"
            aria-label="当前列表关键词筛选"
            bind:value={store.keyword}
          />
          {#if store.keyword}
            <button
              type="button"
              class="lm-search-box__clear"
              aria-label="清空筛选词"
              onclick={() => (store.keyword = '')}
            >
              <Icon name="close" size={12} />
            </button>
          {/if}
        </div>
      {/snippet}
    </FilterBar>
  </section>

  <!-- 主数据面板：非侵入式新动态胶囊 + FLIP Subgrid 数据表 -->
  <section class="section">
    {#if store.hasPending}
      <LiveUpdateBanner
        newCount={store.pendingNew}
        updatedCount={store.pendingUpdated}
        alertCount={store.pendingAlerts}
        onmerge={() => void store.mergePending()}
      />
    {/if}

    {#if store.error}
      <EmptyState tone="error" title="无法连接实时监测服务" detail={store.error} action={{ label: '重新加载', run: () => void store.load(true) }} />
    {:else}
      <div class="panel">
        <DataTable
          label="实时社会热点脉冲榜"
          {columns}
          rows={store.visibleItems}
          rowKey={(r) => r.id}
          selectedKey={selectedItemId}
          loading={store.loading}
          animateReorder={true}
          onselect={(row) => {
            const next = { kind: 'item' as const, id: row.id, seed: row };
            if (inspector.open && subjectKey(inspector.subject) === subjectKey(next)) inspector.close();
            else inspector.show(next);
          }}
        >
          {#snippet cell(row: NewsListItem, col: Column)}
            {@const idx = store.visibleItems.indexOf(row) + 1}
            {#if col.key === 'rank'}
              <span class="lm-rank" data-top={idx <= 3} data-num>{String(idx).padStart(2, '0')}</span>
            {:else if col.key === 'trend'}
              <DeltaTag value={row.delta_pct} />
            {:else if col.key === 'title'}
              <div class="lm-title-wrap">
                <span class="data-grid__title">{row.title}</span>
                <span class="lm-sub">
                  <span>{CATEGORY_LABEL[row.category] ?? row.category}</span>
                  <span>· {relTime(row.published_at)}</span>
                  {#if row.rank_current}<span class="num">· 原榜 #{row.rank_current}</span>{/if}
                  {#if row.has_body}<span class="num">· 全文 {fmtInt(row.content_chars)} 字</span>{/if}
                  {#if row.comment_count > 0}<span class="num">· {fmtInt(row.comment_count)} 讨论</span>{/if}
                </span>
              </div>
            {:else if col.key === 'source'}
              <SourceBadge id={row.source_id} />
            {:else if col.key === 'spark'}
              <Sparkline values={row.spark} width={96} height={26} anomaly={row.alert_severity !== null} />
            {:else if col.key === 'senti'}
              <SentimentBar score={row.sentiment_score} label={row.sentiment_label} />
            {:else if col.key === 'alert'}
              <SeverityBadge level={row.alert_severity} />
            {:else if col.key === 'heat'}
              <span class="lm-heat num" data-num>{fmtCompact(row.heat)}</span>
            {/if}
          {/snippet}

          {#snippet empty()}
            <div class="panel__body">
              <EmptyState
                title="当前筛选条件下暂无热点条目"
                detail="可尝试切换时间范围至「全部」或清空筛选关键词。"
                action={{
                  label: '重置筛选条件',
                  run: () => {
                    store.scope = 'all';
                    store.window = 'all';
                    store.category = 'all';
                    store.keyword = '';
                  }
                }}
              />
            </div>
          {/snippet}
        </DataTable>
      </div>
    {/if}
  </section>
</div>
