<script lang="ts">
  import { untrack } from 'svelte';
  import '../styles/alerts.css';
  import { session } from '$lib/api/session.svelte';
  import type { AlertItem, AlertStatus, AlertType, Severity } from '$lib/api/types';
  import { absFull, ALERT_TYPE_HINT, ALERT_TYPE_LABEL, fmtCompact, relTime, STATUS_LABEL } from '$lib/format';
  import { inspector, subjectKey } from '$lib/inspector/inspector.svelte';
  import Button from '$lib/ui/Button.svelte';
  import DataTable from '$lib/ui/DataTable.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import FilterBar from '$lib/ui/FilterBar.svelte';
  import Icon from '$lib/ui/Icon.svelte';
  import LiveUpdateBanner from '$lib/ui/LiveUpdateBanner.svelte';
  import SegmentedControl from '$lib/ui/SegmentedControl.svelte';
  import SeverityBadge from '$lib/ui/SeverityBadge.svelte';
  import type { Column } from '$lib/ui/types';
  import { anomalyAlertsStore as store } from '../stores/alerts.svelte';

  $effect(() => {
    void store.status;
    void store.severity;
    void store.type;
    void store.simFilter;
    untrack(() => void store.load());
  });

  $effect(() => {
    untrack(() => void store.loadRules());
    return store.connectStream();
  });

  const columns: Column[] = [
    { key: 'sev', label: '级别', width: '3.25rem', prio: 1, skeleton: '2rem' },
    { key: 'type', label: '预警维度', width: '6.75rem', prio: 2, skeleton: '5rem' },
    { key: 'title', label: '触发事件与研判摘要', width: 'minmax(15rem, 1fr)', prio: 1, skeleton: '82%' },
    { key: 'stat', label: '偏离度 / 倍率', width: '7.5rem', prio: 2, align: 'end', skeleton: '5.5rem' },
    { key: 'status', label: '状态', width: '5rem', prio: 3, skeleton: '3.5rem' },
    { key: 'time', label: '触发时间', width: '6rem', prio: 1, align: 'end', skeleton: '4.5rem' }
  ];

  let simKind = $state<AlertType>('burst_spike');
  let simSev = $state<Severity>('P1');
  let simBusy = $state(false);
  let simFeedback = $state<string | null>(null);

  async function onInjectSim() {
    simBusy = true;
    simFeedback = null;
    try {
      const id = await store.injectSim(simKind, simSev);
      simFeedback = '演练告警已生成并完成实时推送';
      if (id) inspector.show({ kind: 'alert', id });
    } catch (e) {
      simFeedback = e instanceof Error ? e.message : '生成失败';
    } finally {
      simBusy = false;
    }
  }

  const selectedAlertId = $derived(inspector.open && inspector.subject?.kind === 'alert' ? inspector.subject.id : null);
</script>

<div class="page">
  <header class="page-head">
    <div class="page-head__titles">
      <h1>异常告警中心</h1>
      <p class="page-head__subtitle">基于热度突增、排名跃升、跨平台共振与情绪突变四维模型实时预警</p>
    </div>

    <div class="cluster">
      <SegmentedControl
        compact
        label="告警中心视图切换"
        bind:value={store.viewTab}
        options={[
          { value: 'queue', label: '告警处置队列' },
          { value: 'rules', label: '预警阈值与演练沙盒' }
        ]}
      />
      <Button
        compact
        onclick={() => {
          store.pendingCount = 0;
          void store.load(true);
        }}
      >
        <Icon name="refresh" size={14} />
        <span>刷新</span>
      </Button>
    </div>
  </header>

  {#if store.viewTab === 'queue'}
    <FilterBar label="多维告警筛选条件">
      <SegmentedControl
        compact
        label="严重级别"
        bind:value={store.severity}
        options={[
          { value: 'all', label: '全部级别' },
          { value: 'P1', label: 'P1 危急' },
          { value: 'P2', label: 'P2 重要' },
          { value: 'P3', label: 'P3 关注' }
        ]}
      />
      <SegmentedControl
        compact
        label="异常维度"
        bind:value={store.type}
        options={[
          { value: 'all', label: '全部维度' },
          { value: 'burst_spike', label: '热度爆发' },
          { value: 'rank_velocity', label: '排名跃升' },
          { value: 'cross_platform', label: '跨平台共振' },
          { value: 'sentiment_shock', label: '负面骤升' }
        ]}
      />

      {#snippet trailing()}
        <SegmentedControl
          compact
          label="处置状态"
          bind:value={store.status}
          options={[
            { value: 'all', label: '全部状态' },
            { value: 'active' as AlertStatus, label: '活跃' },
            { value: 'acknowledged' as AlertStatus, label: '已确认' },
            { value: 'resolved' as AlertStatus, label: '已解决' }
          ]}
        />
        <SegmentedControl
          compact
          label="记录来源"
          bind:value={store.simFilter}
          options={[
            { value: 'all', label: '全部' },
            { value: 'real', label: '正式监测' },
            { value: 'sim', label: '演练' }
          ]}
        />
      {/snippet}
    </FilterBar>

    <section class="section">
      {#if store.pendingCount > 0}
        <LiveUpdateBanner
          newCount={0}
          alertCount={store.pendingCount}
          onmerge={() => {
            store.pendingCount = 0;
            void store.load(true);
          }}
        />
      {/if}

      {#if store.error}
        <EmptyState tone="error" title="无法读取告警队列" detail={store.error} action={{ label: '重试', run: () => void store.load(true) }} />
      {:else}
        <div class="panel">
          <DataTable
            label="多维异常告警列表"
            {columns}
            rows={store.items}
            rowKey={(r) => r.id}
            selectedKey={selectedAlertId}
            rowClass={(r) => (r.simulated ? 'aa-row-sim' : '')}
            loading={store.loading}
            animateReorder={true}
            onselect={(row) => {
              const next = { kind: 'alert' as const, id: row.id, seed: row };
              if (inspector.open && subjectKey(inspector.subject) === subjectKey(next)) inspector.close();
              else inspector.show(next);
            }}
          >
            {#snippet cell(row: AlertItem, col: Column)}
              {#if col.key === 'sev'}
                <SeverityBadge level={row.severity} simulated={row.simulated} />
              {:else if col.key === 'type'}
                <span class="badge" title={ALERT_TYPE_HINT[row.type]}>{ALERT_TYPE_LABEL[row.type]}</span>
              {:else if col.key === 'title'}
                <div class="lm-title-wrap">
                  <span class="data-grid__title">
                    {#if row.simulated}<strong class="aa-sim-tag">[模拟演练]</strong> {/if}{row.title}
                  </span>
                  {#if row.ai_summary}
                    <span class="aa-summary">{row.ai_summary}</span>
                  {/if}
                </div>
              {:else if col.key === 'stat'}
                <span class="mono text-xs" data-num>
                  {#if row.z_score !== null}Z={row.z_score.toFixed(2)} · {/if}
                  {#if row.surge_ratio !== null}{row.surge_ratio.toFixed(1)}×{:else}{fmtCompact(row.observed_value)}{/if}
                </span>
              {:else if col.key === 'status'}
                <span class="badge badge--outline">{STATUS_LABEL[row.status]}</span>
              {:else if col.key === 'time'}
                <time class="mono text-xs text-2" datetime={row.triggered_at} title={absFull(row.triggered_at)}>
                  {relTime(row.triggered_at)}
                </time>
              {/if}
            {/snippet}

            {#snippet empty()}
              <div class="panel__body">
                <EmptyState title="当前筛选条件下无告警记录" detail="可切换级别或状态查看历史已确认告警。" />
              </div>
            {/snippet}
          </DataTable>

          {#if store.nextCursor}
            <div class="panel__body" style="display:flex;justify-content:center">
              <Button compact disabled={store.loadingMore} onclick={() => void store.loadMore()}>
                {store.loadingMore ? '加载中…' : '加载更多历史告警'}
              </Button>
            </div>
          {/if}
        </div>
      {/if}
    </section>
  {:else}
    <!-- 四维规则引擎配置 + 异常演练沙盒 -->
    <section class="section">
      <div class="section__head">
        <div class="stack" style="gap: 2px">
          <h2 class="section__title">四维异常监测动态阈值配置</h2>
          <p class="text-xs text-2">
            {store.rulesIsDefault ? '当前采用标准推荐预警阈值' : `最近更新于 ${absFull(store.rulesUpdatedAt)}`}
            {!session.unlocked ? ' · 当前为只读视图（点击右上角「管理模式」验证后可修改）' : ''}
          </p>
        </div>
        {#if session.unlocked}
          <div class="cluster">
            <Button compact onclick={() => store.resetRulesToDefault()}>恢复默认阈值</Button>
            <Button compact variant="primary" disabled={store.savingRules} onclick={() => void store.saveRules()}>
              {store.savingRules ? '保存中…' : '保存阈值配置'}
            </Button>
          </div>
        {/if}
      </div>

      {#if store.rulesMsg}<p class="text-xs text-up">{store.rulesMsg}</p>{/if}

      <div class="aa-rules-grid">
        <div class="aa-rule-card">
          <div class="stack" style="gap: 4px">
            <span class="badge aa-dim-tag">维度一 · 热度突增</span>
            <h3>热度爆发异常（Modified Z + EWMA）</h3>
            <p class="text-xs text-2">基于中位数与绝对中位差抗极值干扰，当偏离度或环比增幅超越动态基线时触发预警。</p>
          </div>
          <label class="aa-field">
            <span>异常偏离度 Z 触发阈值</span>
            <input type="number" step="0.1" min="1.5" max="20" disabled={!session.unlocked} bind:value={store.rulesDraft.burst.modifiedZ} />
          </label>
          <label class="aa-field">
            <span>环比动态基线突增比例 (%)</span>
            <input type="number" step="10" min="50" max="5000" disabled={!session.unlocked} bind:value={store.rulesDraft.burst.growthPct} />
          </label>
          <label class="aa-field">
            <span>滑动基线时间窗口 (分钟)</span>
            <input type="number" step="15" min="15" max="1440" disabled={!session.unlocked} bind:value={store.rulesDraft.burst.windowMinutes} />
          </label>
          <label class="aa-field">
            <span>指数平滑系数 α</span>
            <input type="number" step="0.05" min="0.05" max="0.95" disabled={!session.unlocked} bind:value={store.rulesDraft.burst.ewmaAlpha} />
          </label>
        </div>

        <div class="aa-rule-card">
          <div class="stack" style="gap: 4px">
            <span class="badge aa-dim-tag">维度二 · 排名跃升</span>
            <h3>新上榜与位次跃升异常</h3>
            <p class="text-xs text-2">监测各大热榜数据源在短时间内位次剧烈拉升或首次上榜即空降头部的焦点事件。</p>
          </div>
          <label class="aa-field">
            <span>单周期最小跃升位次 (位)</span>
            <input type="number" step="1" min="3" max="100" disabled={!session.unlocked} bind:value={store.rulesDraft.rankVelocity.jump} />
          </label>
          <label class="aa-field">
            <span>首次上榜空降门槛 (Top N)</span>
            <input type="number" step="1" min="1" max="50" disabled={!session.unlocked} bind:value={store.rulesDraft.rankVelocity.topN} />
          </label>
        </div>

        <div class="aa-rule-card">
          <div class="stack" style="gap: 4px">
            <span class="badge aa-dim-tag">维度三 · 跨平台共振</span>
            <h3>多平台同步发酵异常</h3>
            <p class="text-xs text-2">识别短时间内在多个不同媒体平台同步登榜、形成跨平台传播共振的社会热点议题。</p>
          </div>
          <label class="aa-field">
            <span>最少同步上榜平台数 (个)</span>
            <input type="number" step="1" min="2" max="9" disabled={!session.unlocked} bind:value={store.rulesDraft.crossPlatform.minPlatforms} />
          </label>
          <label class="aa-field">
            <span>共振观测时间窗口 (分钟)</span>
            <input type="number" step="15" min="15" max="1440" disabled={!session.unlocked} bind:value={store.rulesDraft.crossPlatform.windowMinutes} />
          </label>
        </div>

        <div class="aa-rule-card">
          <div class="stack" style="gap: 4px">
            <span class="badge aa-dim-tag">维度四 · 情绪突变</span>
            <h3>负面舆情骤升异常</h3>
            <p class="text-xs text-2">聚焦高热度头部事件，当负面情绪占比显著偏离全网动态情感基线时及时发出预警。</p>
          </div>
          <label class="aa-field">
            <span>高热度监测分位门槛 (Top %)</span>
            <input type="number" step="5" min="1" max="100" disabled={!session.unlocked} bind:value={store.rulesDraft.sentimentShock.heatTopPct} />
          </label>
          <label class="aa-field">
            <span>负面占比超基线增量 (%)</span>
            <input type="number" step="5" min="5" max="100" disabled={!session.unlocked} bind:value={store.rulesDraft.sentimentShock.negativeDeltaPct} />
          </label>
        </div>
      </div>
    </section>

    <section class="panel">
      <div class="panel__head">
        <div class="cluster">
          <Icon name="flask" size={17} />
          <h2 class="section__title">异常推演与实时推送沙盒</h2>
        </div>
        <span class="badge">演练数据严格隔离</span>
      </div>
      <div class="panel__body stack">
        <p class="text-sm text-2">
          用于验证“异常触发 → 智能摘要研判 → 实时消息广播 → 告警详情追踪”完整响应链路。所有测试记录均携带「模拟演练」标识，与正式监测数据及统计导出报告严格隔离。
        </p>
        {#if !session.unlocked}
          <p class="text-xs text-2">请先点击右上角「管理模式」验证管理员权限以启用演练沙盒。</p>
        {:else}
          <div class="cluster">
            <select class="lm-select" bind:value={simKind} aria-label="选择演练异常维度">
              <option value="burst_spike">热度爆发异常 (Burst Spike)</option>
              <option value="rank_velocity">排名跃升异常 (Rank Velocity)</option>
              <option value="cross_platform">跨平台共振异常 (Cross-Platform)</option>
              <option value="sentiment_shock">负面舆情骤升异常 (Sentiment Shock)</option>
            </select>
            <select class="lm-select" bind:value={simSev} aria-label="选择演练告警等级">
              <option value="P1">P1 危急</option>
              <option value="P2">P2 重要</option>
              <option value="P3">P3 关注</option>
            </select>
            <Button compact variant="primary" disabled={simBusy} onclick={onInjectSim}>
              <Icon name="flask" size={14} />
              <span>生成演练告警并查看详情</span>
            </Button>
            <Button
              compact
              disabled={simBusy}
              onclick={async () => {
                const n = await store.clearSim();
                simFeedback = `已清理 ${n} 条演练记录`;
              }}
            >
              清理全部演练记录
            </Button>
          </div>
          {#if simFeedback}<p class="text-xs text-2">{simFeedback}</p>{/if}
        {/if}
      </div>
    </section>
  {/if}
</div>
