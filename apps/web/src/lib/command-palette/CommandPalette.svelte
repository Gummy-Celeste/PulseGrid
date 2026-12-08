<script lang="ts">
  import { goto } from '$app/navigation';
  import { apiGet, downloadUrl } from '$lib/api/client';
  import type { Severity, SourceId } from '$lib/api/types';
  import { fmtCompact, fmtInt, sourceShort } from '$lib/format';
  import { inspector } from '$lib/inspector/inspector.svelte';
  import { theme } from '$lib/theme/theme.svelte';
  import Icon, { type IconName } from '$lib/ui/Icon.svelte';
  import SeverityBadge from '$lib/ui/SeverityBadge.svelte';
  import SourceBadge from '$lib/ui/SourceBadge.svelte';
  import { palette } from './palette.svelte';

  let { totalItems = null }: { totalItems?: number | null } = $props();

  interface SearchHit {
    id: string;
    title: string;
    source_id: SourceId;
    published_at: string;
    heat: number;
    alert_severity: Severity | null;
  }

  interface ActionItem {
    id: string;
    group: string;
    label: string;
    hint?: string;
    icon: IconName;
    keywords: string;
    run: () => void;
    news?: SearchHit;
  }

  let dialogEl: HTMLDialogElement | undefined = $state();
  let inputEl: HTMLInputElement | undefined = $state();
  let query = $state('');
  let activeIdx = $state(0);
  let hits = $state<SearchHit[]>([]);
  let searching = $state(false);

  const placeholderText = $derived(
    totalItems && totalItems > 0
      ? `搜索 ${fmtInt(totalItems)} 条实时热点、跳转视图或导出数据…`
      : '搜索全网实时热点、跳转视图或导出数据…'
  );

  const staticActions: ActionItem[] = [
    {
      id: 'nav:live',
      group: '视图导航',
      label: '实时热点脉冲',
      hint: '首页',
      icon: 'pulse',
      keywords: 'live monitor 实时 热点 热榜 脉冲 首页',
      run: () => void goto('/')
    },
    {
      id: 'nav:trends',
      group: '视图导航',
      label: '趋势演化与跨平台共振',
      hint: '趋势',
      icon: 'trend',
      keywords: 'trend analytics 趋势 共振 聚类 热力图 拓扑',
      run: () => void goto('/trends')
    },
    {
      id: 'nav:alerts',
      group: '视图导航',
      label: '异常告警中心',
      hint: '告警',
      icon: 'alert',
      keywords: 'anomaly alerts 异常 告警 规则 预警 P1',
      run: () => void goto('/alerts')
    },
    {
      id: 'nav:corpus',
      group: '视图导航',
      label: '全网资讯语料库',
      hint: '检索',
      icon: 'corpus',
      keywords: 'corpus explorer 资讯 语料 检索 全文 归档',
      run: () => void goto('/corpus')
    },
    {
      id: 'nav:ops',
      group: '视图导航',
      label: '系统状态与数据中心',
      hint: '状态',
      icon: 'ops',
      keywords: 'system ops 状态 节点 健康 采集 导出',
      run: () => void goto('/ops')
    },
    {
      id: 'theme:toggle',
      group: '外观偏好',
      label: '切换浅色 / 深色外观',
      hint: 'Apple Light ⇄ Apple Dark',
      icon: 'sun',
      keywords: 'theme dark light 主题 外观 深色 浅色 暗黑 亮色',
      run: () => theme.toggle()
    },
    {
      id: 'theme:system',
      group: '外观偏好',
      label: '外观跟随系统设置',
      icon: 'system',
      keywords: 'theme system 跟随系统 自动',
      run: () => theme.set('system')
    },
    {
      id: 'exp:csv',
      group: '数据与报告导出',
      label: '导出热门样本快照 TOP 100 (CSV)',
      hint: 'UTF-8 表格',
      icon: 'download',
      keywords: 'export csv top100 导出 样本 表格',
      run: () => window.open(downloadUrl('/api/export/top100?format=csv'), '_blank')
    },
    {
      id: 'exp:md',
      group: '数据与报告导出',
      label: '导出热门样本快照 TOP 100 (Markdown)',
      hint: '含正文摘录',
      icon: 'download',
      keywords: 'export markdown top100 导出 样本 摘录',
      run: () => window.open(downloadUrl('/api/export/top100?format=md'), '_blank')
    },
    {
      id: 'exp:report',
      group: '数据与报告导出',
      label: '导出全量数据态势统计报告 (Markdown)',
      hint: 'Markdown 统计摘要',
      icon: 'download',
      keywords: 'export dataset report 统计 报告 态势 全量',
      run: () => window.open(downloadUrl('/api/export/report?format=md'), '_blank')
    }
  ];

  // 打开/关闭原生 <dialog>
  $effect(() => {
    if (!dialogEl) return;
    if (palette.open) {
      if (!dialogEl.open) dialogEl.showModal();
      query = palette.initialQuery;
      activeIdx = 0;
      queueMicrotask(() => inputEl?.focus());
    } else if (dialogEl.open) {
      dialogEl.close();
    }
  });

  // 全文实时检索（140ms 防抖）
  $effect(() => {
    const q = query.trim();
    if (q.length < 1 || !palette.open) {
      hits = [];
      searching = false;
      return;
    }
    const ctrl = new AbortController();
    searching = true;
    const timer = setTimeout(() => {
      apiGet<{ items: SearchHit[] }>(`/api/search?q=${encodeURIComponent(q)}&limit=8`, { ttl: 15_000, signal: ctrl.signal })
        .then((res) => {
          hits = res.data.items;
          activeIdx = 0;
        })
        .catch(() => undefined)
        .finally(() => {
          if (!ctrl.signal.aborted) searching = false;
        });
    }, 140);

    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  });

  const combined = $derived.by<ActionItem[]>(() => {
    const q = query.trim().toLowerCase();
    const matchedStatic = q
      ? staticActions.filter((a) => a.label.toLowerCase().includes(q) || a.keywords.toLowerCase().includes(q))
      : staticActions;

    const newsActions: ActionItem[] = hits.map((h) => ({
      id: `news:${h.id}`,
      group: '实时资讯匹配',
      label: h.title,
      hint: `${sourceShort(h.source_id)} · ${fmtCompact(h.heat)}`,
      icon: 'search',
      keywords: '',
      news: h,
      run: () => inspector.show({ kind: 'item', id: h.id })
    }));

    const deepSearch: ActionItem[] =
      q.length >= 1
        ? [
            {
              id: `deep:${q}`,
              group: '深度检索',
              label: `在全网资讯语料库中查看「${query.trim()}」全部结果 →`,
              icon: 'arrow-right',
              keywords: '',
              run: () => void goto(`/corpus?q=${encodeURIComponent(query.trim())}`)
            }
          ]
        : [];

    return [...newsActions, ...deepSearch, ...matchedStatic];
  });

  function execute(item: ActionItem | undefined) {
    if (!item) return;
    palette.hide();
    item.run();
  }

  function onInputKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeIdx = combined.length ? (activeIdx + 1) % combined.length : 0;
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeIdx = combined.length ? (activeIdx - 1 + combined.length) % combined.length : 0;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execute(combined[activeIdx]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      palette.hide();
    }
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      palette.toggle();
    }
  }}
/>

<dialog
  bind:this={dialogEl}
  class="pg-dialog cmd-dialog"
  aria-label="全局搜索与快捷命令"
  onclose={() => palette.hide()}
  onclick={(e) => {
    if (e.target === dialogEl) palette.hide();
  }}
>
  <div class="cmd-panel">
    <div class="cmd-search">
      <span class="cmd-search__icon"><Icon name="search" size={19} /></span>
      <input
        bind:this={inputEl}
        bind:value={query}
        type="text"
        autocomplete="off"
        spellcheck="false"
        placeholder={placeholderText}
        aria-label="搜索热点或输入命令"
        onkeydown={onInputKey}
      />
      {#if searching}<span class="text-xs text-3">搜索中…</span>{/if}
      <kbd>ESC</kbd>
    </div>

    <div class="cmd-list" role="listbox" aria-label="快捷命令与匹配资讯">
      {#if combined.length === 0}
        <p class="cmd-empty text-2">未找到匹配内容，请尝试其他关键词。</p>
      {:else}
        {#each combined as item, idx (item.id)}
          {#if idx === 0 || combined[idx - 1]?.group !== item.group}
            <div class="cmd-group">{item.group}</div>
          {/if}
          <button
            type="button"
            role="option"
            class="cmd-item"
            aria-selected={idx === activeIdx}
            onpointerenter={() => (activeIdx = idx)}
            onclick={() => execute(item)}
          >
            <Icon name={item.icon} size={16} />
            <span class="cmd-item__label">{item.label}</span>
            {#if item.news}
              <span class="cluster">
                {#if item.news.alert_severity}<SeverityBadge level={item.news.alert_severity} />{/if}
                <SourceBadge id={item.news.source_id} />
                <span class="num text-xs text-3">{fmtCompact(item.news.heat)}</span>
              </span>
            {:else if item.hint}
              <span class="cmd-item__hint">{item.hint}</span>
            {/if}
          </button>
        {/each}
      {/if}
    </div>
  </div>
</dialog>

<style>
  @layer components {
    /* macOS Spotlight 经典中上部居中悬浮几何 */
    .cmd-dialog {
      position: fixed;
      inset-block-start: 13vh;
      inset-block-end: auto;
      inset-inline: 0;
      margin-inline: auto;
      inline-size: min(41rem, calc(100vw - 2rem));
    }
    .cmd-panel {
      background: var(--bg-glass);
      backdrop-filter: saturate(180%) blur(28px);
      -webkit-backdrop-filter: saturate(180%) blur(28px);
      border-radius: var(--radius-4);
      box-shadow: var(--shadow-spotlight);
      overflow: clip;
      display: grid;
      grid-template-rows: auto minmax(0, 1fr);
      max-block-size: 68vh;
    }
    .cmd-search {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto auto;
      align-items: center;
      gap: var(--sp-3);
      padding: 0.65rem var(--sp-5);
      border-block-end: var(--hairline) solid var(--line-1);
    }
    .cmd-search__icon {
      color: var(--ink-2);
      display: inline-flex;
    }
    /* 纯净无内框 Spotlight 搜索框：彻底根除任何焦点红框或突兀线框 */
    .cmd-search input,
    .cmd-search input:hover,
    .cmd-search input:focus,
    .cmd-search input:focus-visible {
      border: 0 !important;
      outline: none !important;
      box-shadow: none !important;
      background: transparent !important;
      padding-inline: 0;
      font-size: 1.0625rem;
      font-weight: var(--fw-regular);
      min-block-size: 2.5rem;
      color: var(--ink-1);
    }
    .cmd-list {
      overflow-y: auto;
      padding: var(--sp-2) 0.625rem var(--sp-3);
      display: grid;
      gap: 2px;
    }
    .cmd-group {
      padding: 0.6rem var(--sp-3) 0.25rem;
      font-size: var(--fs-xs);
      font-weight: var(--fw-semibold);
      color: var(--ink-3);
    }
    .cmd-item {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: center;
      gap: var(--sp-3);
      min-block-size: 2.5rem;
      padding-inline: var(--sp-3);
      border-radius: var(--radius-2);
      font-size: var(--fs-md);
      color: var(--ink-1);
    }
    .cmd-item[aria-selected='true'] {
      background: var(--accent-soft);
      color: var(--accent);
    }
    .cmd-item__label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: var(--fw-medium);
    }
    .cmd-item__hint {
      font-size: var(--fs-xs);
      color: var(--ink-3);
    }
    .cmd-item[aria-selected='true'] .cmd-item__hint {
      color: var(--accent);
    }
    .cmd-empty {
      padding: var(--sp-8);
      text-align: center;
      font-size: var(--fs-sm);
    }
  }
</style>
