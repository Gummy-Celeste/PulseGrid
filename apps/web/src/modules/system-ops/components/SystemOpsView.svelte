<script lang="ts">
  import { untrack } from 'svelte';
  import '../styles/ops.css';
  import { session } from '$lib/api/session.svelte';
  import type { CrawlRun } from '$lib/api/types';
  import { absDateTime, fmtBytes, fmtDuration, fmtInt, fmtPct, relTime } from '$lib/format';
  import Button from '$lib/ui/Button.svelte';
  import DataTable from '$lib/ui/DataTable.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import Icon from '$lib/ui/Icon.svelte';
  import MetricCard from '$lib/ui/MetricCard.svelte';
  import SourceBadge from '$lib/ui/SourceBadge.svelte';
  import type { Column } from '$lib/ui/types';
  import { EXPORT_LINKS } from '../api/ops.api';
  import { systemOpsStore as store } from '../stores/ops.svelte';

  $effect(() => {
    untrack(() => void store.load());
    return store.connectStream();
  });

  const runCols: Column[] = [
    { key: 'id', label: '批次编号', width: 'minmax(11rem, 1.2fr)', prio: 1, skeleton: '8rem' },
    { key: 'trigger', label: '触发方式', width: '5.5rem', prio: 2, skeleton: '3.5rem' },
    { key: 'status', label: '执行状态', width: '5rem', prio: 1, skeleton: '3.2rem' },
    { key: 'counts', label: '采集 / 新增 / 去重', width: '10.5rem', prio: 1, skeleton: '8rem' },
    { key: 'lake', label: '快照 / 正文增量', width: '9.5rem', prio: 3, skeleton: '7rem' },
    { key: 'etl', label: '万条处理耗时', width: '7rem', prio: 2, align: 'end', skeleton: '5rem' },
    { key: 'dur', label: '批次总耗时', width: '5.5rem', prio: 2, align: 'end', skeleton: '4rem' },
    { key: 'at', label: '执行时间', width: '6.5rem', prio: 3, align: 'end', skeleton: '5rem' }
  ];

  const HEALTH_LABEL: Record<string, string> = {
    healthy: '正常在线',
    degraded: '响应降级',
    down: '连接异常',
    unknown: '待检测'
  };

  const TRIGGER_LABEL: Record<string, string> = {
    schedule: '定时调度',
    cron: '定时调度',
    scheduled: '定时调度',
    manual: '手动触发',
    cli: '任务同步',
    backfill: '历史回补'
  };

  const RUN_STATUS_LABEL: Record<string, string> = {
    success: '已完成',
    succeeded: '已完成',
    ok: '已完成',
    running: '进行中',
    partial: '部分完成',
    failed: '失败'
  };

  const healthyCount = $derived(store.sources.filter((s) => s.health_status === 'healthy').length);
</script>

<div class="page">
  <header class="page-head">
    <div class="page-head__titles">
      <h1>系统状态与数据中心</h1>
      <p class="page-head__subtitle">实时监控各采集节点运行健康度、数据处理流水线吞吐表现与开放数据集导出</p>
    </div>

    <div class="cluster">
      {#if session.unlocked}
        <Button compact disabled={store.purging} onclick={() => void store.purgeCache()}>
          {store.purging ? '刷新中…' : '刷新云端缓存'}
        </Button>
      {/if}
      <Button compact onclick={() => void store.load(true)}>
        <Icon name="refresh" size={14} />
        <span>刷新状态</span>
      </Button>
    </div>
  </header>

  {#if store.opsMsg}<p class="text-xs text-up">{store.opsMsg}</p>{/if}

  {#if store.error}
    <EmptyState tone="error" title="无法读取系统运行状态" detail={store.error} action={{ label: '重试', run: () => void store.load(true) }} />
  {:else}
    <!-- 1 · 系统运行健康核心 KPI（Apple System Status 风格） -->
    <section class="kpi-grid" aria-label="系统健康核心指标">
      <MetricCard
        label="数据源节点状态"
        value={store.sources.length ? `${healthyCount} / ${store.sources.length}` : null}
        dir="up"
        delta="多源采集与实时同步链路正常"
      />
      <MetricCard
        label="归档内容总规模"
        value={store.report ? fmtBytes(store.report.unstructured_lake.bytes_total_known) : null}
        dir="up"
        delta={store.report ? `${fmtInt(store.report.unstructured_lake.articles_count)} 篇正文 · 共 ${fmtInt(store.report.unstructured_lake.total_content_chars)} 字` : null}
      />
      <MetricCard
        label="万条数据处理耗时"
        value={store.report?.etl_audit.avg_etl_ms_per_10k ? fmtDuration(store.report.etl_audit.avg_etl_ms_per_10k) : null}
        dir="up"
        delta={store.report ? `累计过滤重复记录 ${fmtInt(store.report.etl_audit.deduplicated_items)} 条` : null}
      />
      <MetricCard
        label="云端服务状态"
        value={store.health?.d1_ready ? '运行正常' : store.health ? '部分降级' : null}
        dir="up"
        delta="实时推送已就绪 · 演练沙盒可用"
      />
    </section>

    <!-- 2 · 开放数据资产与态势统计报告导出（彻底去学术化文案，主按钮高对比纯白文字） -->
    <section class="section">
      <div class="section__head">
        <h2 class="section__title">数据资产导出与态势报告</h2>
        <span class="text-xs text-3">支持实时导出标准表格、Markdown 摘要与结构化 JSON 数据</span>
      </div>

      <div class="so-export-grid">
        <div class="so-export-card">
          <div class="stack" style="gap: 6px">
            <span class="badge so-tag">精选样本集</span>
            <h3>热门样本快照（TOP 100）</h3>
            <p class="text-xs text-2">
              按实时热度排序导出前 100 条热点事件样本，完整包含来源平台、领域分类、核心实体关键词、情感倾向评分、原文链接及正文摘录。
            </p>
          </div>
          <div class="cluster">
            <a class="btn btn--primary btn--compact" href={EXPORT_LINKS.top100Csv} download>
              <Icon name="download" size={14} />
              <span>下载 CSV 表格</span>
            </a>
            <a class="btn btn--compact" href={EXPORT_LINKS.top100Md} download>
              <Icon name="download" size={14} />
              <span>下载 Markdown</span>
            </a>
            <a class="btn btn--compact" href={EXPORT_LINKS.top100Json} download>
              <Icon name="download" size={14} />
              <span>下载 JSON</span>
            </a>
          </div>
        </div>

        <div class="so-export-card">
          <div class="stack" style="gap: 6px">
            <span class="badge so-tag">全局统计摘要</span>
            <h3>全量数据态势统计报告</h3>
            <p class="text-xs text-2">
              自动汇总全站收录规模、核心字段完整度、全文归档覆盖率、各平台来源占比、情感倾向结构、多维异常告警分布及数据处理吞吐指标。
            </p>
          </div>
          <div class="cluster">
            <a class="btn btn--primary btn--compact" href={EXPORT_LINKS.reportMd} download>
              <Icon name="download" size={14} />
              <span>下载态势报告 (.md)</span>
            </a>
            <a class="btn btn--compact" href={EXPORT_LINKS.reportJson} download>
              <Icon name="download" size={14} />
              <span>下载统计数据 (.json)</span>
            </a>
          </div>
        </div>
      </div>

      {#if store.report}
        <div class="so-completeness">
          <div class="so-comp-item"><span class="text-xs text-2">核心字段完整率</span><strong class="num">{fmtPct(store.report.completeness.required_core_fields_pct)}</strong></div>
          <div class="so-comp-item"><span class="text-xs text-2">实体关键词覆盖率</span><strong class="num">{fmtPct(store.report.completeness.entities_pct)}</strong></div>
          <div class="so-comp-item"><span class="text-xs text-2">内容摘要完整率</span><strong class="num">{fmtPct(store.report.completeness.summary_pct)}</strong></div>
          <div class="so-comp-item"><span class="text-xs text-2">全文正文归档率</span><strong class="num">{fmtPct(store.report.completeness.r2_body_pct)}</strong></div>
          <div class="so-comp-item"><span class="text-xs text-2">原始快照溯源率</span><strong class="num">{fmtPct(store.report.completeness.r2_raw_snapshot_pct)}</strong></div>
          <div class="so-comp-item"><span class="text-xs text-2">跨平台话题归属率</span><strong class="num">{fmtPct(store.report.completeness.topic_assigned_pct)}</strong></div>
        </div>
      {/if}
    </section>

    <!-- 3 · 9 大数据源节点健康矩阵（Apple System Status 绿点指示） -->
    <section class="section">
      <div class="section__head">
        <h2 class="section__title">数据源采集节点运行状态</h2>
        <span class="text-xs text-3">实时监测各站点连通性、熔断保护状态与最近同步时间</span>
      </div>
      <div class="so-sources-grid">
        {#each store.sources as src (src.id)}
          <div class="so-src-card">
            <div class="section__head">
              <SourceBadge id={src.id} long />
              <span class="so-status-pill" data-health={src.health_status}>
                <i
                  class="dot"
                  data-state={src.health_status === 'healthy' ? 'live' : src.health_status === 'degraded' ? 'paused' : src.health_status === 'down' ? 'error' : undefined}
                ></i>
                <span>{HEALTH_LABEL[src.health_status] ?? src.health_status}</span>
              </span>
            </div>
            <div class="cluster text-xs text-2 num">
              <span>累计收录 <strong>{fmtInt(src.total_items)}</strong> 条</span>
              <span>· 保护链路 {src.circuit_state === 'closed' ? '正常' : src.circuit_state}</span>
            </div>
            <div class="text-xs text-3 num">
              最近同步：{relTime(src.last_success_at)}
            </div>
            {#if src.last_error_message}
              <p class="text-xs text-down mono">{src.last_error_message}</p>
            {/if}
          </div>
        {/each}
      </div>
    </section>

    <!-- 4 · 采集与处理调度批次记录 -->
    <section class="section">
      <h2 class="section__title">采集与处理调度批次记录</h2>
      <div class="panel">
        <DataTable
          label="采集与处理调度批次记录"
          columns={runCols}
          rows={store.runs}
          rowKey={(r) => r.id}
          loading={store.loading}
          animateReorder={false}
        >
          {#snippet cell(row: CrawlRun, col: Column)}
            {#if col.key === 'id'}
              <span class="mono text-xs">{row.id}</span>
            {:else if col.key === 'trigger'}
              <span class="badge">{TRIGGER_LABEL[row.trigger] ?? row.trigger}</span>
            {:else if col.key === 'status'}
              <span class="badge badge--outline">{RUN_STATUS_LABEL[row.status] ?? row.status}</span>
            {:else if col.key === 'counts'}
              <span class="mono text-xs" data-num>
                {fmtInt(row.fetched_count)} / <strong>+{fmtInt(row.inserted_count)}</strong> / 去重 {fmtInt(row.duplicate_count)}
              </span>
            {:else if col.key === 'lake'}
              <span class="mono text-xs text-2">
                {fmtBytes(row.bytes_raw)} / {fmtBytes(row.bytes_content)}
              </span>
            {:else if col.key === 'etl'}
              <span class="mono text-xs">{row.etl_ms_per_10k ? fmtDuration(row.etl_ms_per_10k) : '—'}</span>
            {:else if col.key === 'dur'}
              <span class="mono text-xs">{fmtDuration(row.duration_ms)}</span>
            {:else if col.key === 'at'}
              <span class="mono text-xs text-2">{absDateTime(row.started_at)}</span>
            {/if}
          {/snippet}

          {#snippet empty()}
            <div class="panel__body">
              <EmptyState title="暂无调度批次记录" detail="当新的采集任务完成后，将在此展示吞吐与耗时明细。" />
            </div>
          {/snippet}
        </DataTable>
      </div>
    </section>
  {/if}
</div>
