<script lang="ts">
  import { untrack } from 'svelte';
  import '../styles/trends.css';
  import ForceGraph from '$lib/charts/ForceGraph.svelte';
  import ResonanceMatrix from '$lib/charts/ResonanceMatrix.svelte';
  import TrendChart from '$lib/charts/TrendChart.svelte';
  import { fmtCompact, fmtInt } from '$lib/format';
  import { inspector } from '$lib/inspector/inspector.svelte';
  import Button from '$lib/ui/Button.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import Icon from '$lib/ui/Icon.svelte';
  import SegmentedControl from '$lib/ui/SegmentedControl.svelte';
  import Skeleton from '$lib/ui/Skeleton.svelte';
  import SourceBadge from '$lib/ui/SourceBadge.svelte';
  import type { TrendWindow } from '../api/trends.api';
  import { trendAnalyticsStore as store } from '../stores/trends.svelte';

  $effect(() => {
    void store.window;
    untrack(() => void store.load());
  });

  const windows: { value: TrendWindow; label: string }[] = [
    { value: '6h', label: '近 6H' },
    { value: '24h', label: '近 24H' },
    { value: '7d', label: '近 7D' },
    { value: 'all', label: '近 14D' }
  ];

  const selectedTopicId = $derived(inspector.open && inspector.subject?.kind === 'topic' ? inspector.subject.id : null);
</script>

<div class="page">
  <header class="page-head">
    <div class="page-head__titles">
      <h1>趋势演化与跨平台共振</h1>
      <p class="page-head__subtitle">洞察多平台热度时序脉络，识别跨媒体同步发酵的焦点议题</p>
    </div>

    <div class="cluster">
      <SegmentedControl compact label="分析时间跨度" options={windows} bind:value={store.window} />
      <Button compact onclick={() => void store.load(true)}>
        <Icon name="refresh" size={14} />
        <span>刷新</span>
      </Button>
    </div>
  </header>

  {#if store.error}
    <EmptyState tone="error" title="无法读取趋势分析数据" detail={store.error} action={{ label: '重试', run: () => void store.load(true) }} />
  {:else}
    <!-- 1 · 多平台时序趋势 + 异常打点 -->
    <section class="panel">
      <div class="panel__head">
        <div class="stack" style="gap: 2px">
          <h2 class="section__title">多平台热度时序演化曲线</h2>
          <span class="text-xs text-3">顶部彩色圆点代表异常触发时刻，点击即可查看预警详情</span>
        </div>
        <SegmentedControl
          compact
          label="纵轴度量指标"
          bind:value={store.metricMode}
          options={[
            { value: 'heat', label: '热度聚合' },
            { value: 'items', label: '报道篇数' }
          ]}
        />
      </div>
      <div class="panel__body">
        {#if store.loading && !store.trends}
          <Skeleton width="100%" height="320px" block />
        {:else}
          <TrendChart
            height={320}
            series={store.chartSeries}
            markers={store.chartMarkers}
            yFormat={store.metricMode === 'heat' ? fmtCompact : fmtInt}
            onmarker={(group) => {
              const first = group[0];
              if (first) inspector.show({ kind: 'alert', id: first.id });
            }}
          />
        {/if}
      </div>
    </section>

    <!-- 2 · 跨平台话题共振双视图（矩阵热力图 ⇄ 力导向聚类图）+ 右侧话题排行榜 -->
    <div class="split">
      <section class="panel">
        <div class="panel__head">
          <div class="stack" style="gap: 2px">
            <h2 class="section__title">跨平台事件共振图谱</h2>
            <span class="text-xs text-3">点击任意议题行或节点可穿透查阅各平台关联报道</span>
          </div>
          <SegmentedControl
            compact
            label="共振可视化模式"
            bind:value={store.topologyMode}
            options={[
              { value: 'matrix', label: '矩阵热力图' },
              { value: 'force', label: '力导向拓扑' }
            ]}
          />
        </div>
        <div class="panel__body">
          {#if store.loading && !store.resonance}
            <Skeleton width="100%" height="420px" block />
          {:else if store.resonance && store.resonance.clusters.length > 0}
            {#if store.topologyMode === 'matrix'}
              <ResonanceMatrix
                data={store.resonance}
                maxRows={14}
                selectedId={selectedTopicId}
                onselect={(tid) => inspector.show({ kind: 'topic', id: tid })}
              />
            {:else}
              <ForceGraph
                data={store.resonance}
                maxTopics={32}
                height={440}
                selectedId={selectedTopicId}
                onselect={(tid) => inspector.show({ kind: 'topic', id: tid })}
              />
            {/if}
          {:else}
            <EmptyState title="暂无跨平台共振议题" />
          {/if}
        </div>
      </section>

      <aside class="panel">
        <div class="panel__head">
          <h2 class="section__title">高共振热点簇 Top 25</h2>
          <span class="text-xs text-3">点击查看详情</span>
        </div>
        {#if store.loading && !store.resonance}
          <div class="panel__body stack">
            {#each Array.from({ length: 6 }, (_, i) => i) as i (i)}
              <Skeleton width="100%" height="3.25rem" block />
            {/each}
          </div>
        {:else if store.resonance}
          <div class="ta-cluster-list" role="listbox" aria-label="高共振话题簇">
            {#each store.resonance.clusters.slice(0, 25) as cl (cl.id)}
              <button
                type="button"
                role="option"
                class="ta-cluster-row"
                aria-selected={selectedTopicId === cl.id}
                onclick={() => inspector.show({ kind: 'topic', id: cl.id })}
              >
                <div class="ta-cluster-row__top">
                  <strong class="ta-cluster-row__title">{cl.label}</strong>
                  <span class="ta-cluster-row__score num">{cl.resonance_index.toFixed(1)}</span>
                </div>
                <div class="ta-res-track" aria-hidden="true">
                  <i class="ta-res-fill" style:inline-size="{Math.min(100, cl.resonance_index)}%"></i>
                </div>
                <div class="cluster text-xs text-3 num">
                  <span>{cl.platform_count} 平台联动</span>
                  <span>· {cl.item_count} 篇报道</span>
                  <span>· 热度 {fmtCompact(cl.heat_total)}</span>
                </div>
              </button>
            {/each}
          </div>
        {/if}
      </aside>
    </div>

    <!-- 3 · 媒体平台报道共现耦合对 -->
    {#if store.resonance && store.resonance.platform_links.length > 0}
      <section class="section">
        <div class="section__head">
          <h2 class="section__title">跨媒体平台议题共现强度</h2>
          <span class="text-xs text-3">统计不同媒体同步跟进同一热点议题的频次与聚合热度</span>
        </div>
        <div class="ta-co-grid">
          {#each store.resonance.platform_links.slice(0, 12) as lk (`${lk.source_a}-${lk.source_b}`)}
            <div class="ta-co-card">
              <div class="cluster">
                <SourceBadge id={lk.source_a} />
                <span class="text-3">⇄</span>
                <SourceBadge id={lk.source_b} />
              </div>
              <span class="num text-xs text-2">{lk.shared_topics} 个共同议题 · {fmtCompact(lk.shared_heat)}</span>
            </div>
          {/each}
        </div>
      </section>
    {/if}
  {/if}
</div>
