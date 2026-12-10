<script lang="ts">
  import '../styles/index.css';
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import { apiDelete, apiGet, invalidateCache, peekCache } from '$lib/api/client';
  import { session } from '$lib/api/session.svelte';
  import { stream } from '$lib/api/sse.svelte';
  import type { KpiData } from '$lib/api/types';
  import CommandPalette from '$lib/command-palette/CommandPalette.svelte';
  import { palette } from '$lib/command-palette/palette.svelte';
  import { fmtInt } from '$lib/format';
  import InspectorDrawer from '$lib/inspector/InspectorDrawer.svelte';
  import { inspector } from '$lib/inspector/inspector.svelte';
  import TokenPopover from '$lib/shell/TokenPopover.svelte';
  import { theme } from '$lib/theme/theme.svelte';
  import BrandMark from '$lib/ui/BrandMark.svelte';
  import Button from '$lib/ui/Button.svelte';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import Icon, { type IconName } from '$lib/ui/Icon.svelte';

  let { children } = $props();

  // Hick's Law：左侧一级导航严格恒定 5 项核心功能（彻底移除内部 /design 规范入口）
  const navItems: { href: string; label: string; title: string; icon: IconName }[] = [
    { href: '/', label: '实时热点', title: '实时热点脉冲', icon: 'pulse' },
    { href: '/trends', label: '趋势共振', title: '趋势演化与跨平台共振', icon: 'trend' },
    { href: '/alerts', label: '异常告警', title: '异常告警中心', icon: 'alert' },
    { href: '/corpus', label: '资讯检索', title: '全网资讯语料库', icon: 'corpus' },
    { href: '/ops', label: '系统状态', title: '系统状态与数据中心', icon: 'ops' }
  ];

  let shellKpi = $state<KpiData | null>(peekCache<KpiData>('/api/kpi', Infinity)?.data ?? null);
  let isMac = $state(false);

  // 路由切换时自动收起右侧悬浮抽屉，确保每个新视图享有 100% 宽敞呼吸画布
  afterNavigate(() => {
    inspector.close();
  });

  async function refreshShellKpi(force = false) {
    try {
      const res = await apiGet<KpiData>('/api/kpi', { ttl: 20_000, force });
      shellKpi = res.data;
    } catch {
      /* 后端未启动时保持静默，由页面内空状态承接 */
    }
  }

  $effect(() => {
    isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
    const cleanTheme = theme.init();
    void session.restore();
    // 优先保障首屏核心 JSON 数据（KPI + 当前页主列表）独占带宽加载，待首屏完成后再延迟开启轻量 SSE 信号流
    let sseTimer: ReturnType<typeof setTimeout> | null = null;
    void refreshShellKpi().finally(() => {
      sseTimer = setTimeout(() => stream.start(), 1_500);
    });
    const offAlert = stream.on('alert', () => void refreshShellKpi(true));
    const offHeat = stream.on('heat_update', () => void refreshShellKpi(true));
    return () => {
      if (sseTimer) clearTimeout(sseTimer);
      offAlert();
      offHeat();
      stream.stop();
      cleanTheme();
    };
  });

  const activeNav = $derived(
    navItems.find((n) => (n.href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(n.href)))
  );

  const p1Count = $derived(shellKpi?.alerts?.active?.P1 ?? 0);
  const simActive = $derived(shellKpi?.alerts?.simulated_active ?? 0);

  async function clearSimFromBanner() {
    if (!session.unlocked) return;
    await apiDelete('/api/admin/alerts/simulated');
    invalidateCache();
    await refreshShellKpi(true);
  }
</script>

<div class="app-shell">
  <nav class="app-nav" aria-label="主功能导航">
    <a class="brand" href="/" title="PulseGrid 舆枢 — 社会热点实时监测平台">
      <BrandMark />
    </a>

    <div class="nav-list">
      {#each navItems as item (item.href)}
        {@const current = item.href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(item.href)}
        <a
          class="nav-item"
          href={item.href}
          aria-current={current ? 'page' : undefined}
          title={item.title}
        >
          <span class="nav-item__icon"><Icon name={item.icon} size={18} /></span>
          <span class="nav-item__label">{item.label}</span>
          {#if item.href === '/alerts' && p1Count > 0}
            <i class="nav-count num" aria-label="{p1Count} 条 P1 危急告警">{p1Count > 99 ? '99+' : p1Count}</i>
          {/if}
        </a>
      {/each}
    </div>
  </nav>

  <header class="app-topbar">
    <div class="topbar__left">
      <span class="topbar__title">{activeNav?.title ?? 'PulseGrid 舆枢'}</span>
      <span class="stream-tag" title="实时事件同步状态">
        <i
          class="dot {stream.status === 'live' ? 'motion-live-dot' : ''}"
          data-state={stream.status === 'live' ? 'live' : stream.status === 'reconnecting' ? 'paused' : undefined}
        ></i>
        <span>{stream.status === 'live' ? '实时同步' : stream.status === 'reconnecting' ? '重连中' : '就绪'}</span>
      </span>
      {#if shellKpi?.items?.total != null}
        <span class="badge num topbar__vol" title="已收录实时热点与新闻总量">已收录 {fmtInt(shellKpi.items.total)} 条</span>
      {/if}
    </div>

    <div class="topbar__right">
      <button
        type="button"
        class="cmd-trigger"
        onclick={() => palette.show()}
        aria-label="打开全局搜索与快捷命令 ({isMac ? '⌘K' : 'Ctrl+K'})"
      >
        <Icon name="search" size={15} />
        <span class="cmd-trigger__text">搜索热点或快捷命令</span>
        <span class="cmd-trigger__kbd">
          <kbd>{isMac ? '⌘' : 'Ctrl'}</kbd>
          <kbd>K</kbd>
        </span>
      </button>

      <Button
        compact
        icon
        variant="ghost"
        onclick={() => theme.toggle()}
        aria-label="切换外观（当前：{theme.resolved === 'dark' ? '深色外观' : '浅色外观'}）"
        title={theme.resolved === 'dark' ? '切换至浅色外观' : '切换至深色外观'}
      >
        <Icon name={theme.resolved === 'dark' ? 'sun' : 'moon'} size={17} />
      </Button>

      <TokenPopover onchanged={() => void refreshShellKpi(true)} />
    </div>
  </header>

  <div class="app-main">
    <main class="workspace">
      {#if simActive > 0}
        <div class="sim-banner sim-strip" role="status">
          <Icon name="flask" size={16} />
          <span><strong>[模拟演练模式]</strong> 当前存在 <b class="num">{simActive}</b> 条演练沙盒告警（已与正式监测数据严格隔离）。</span>
          {#if session.unlocked}
            <Button compact variant="ghost" onclick={clearSimFromBanner}>一键清除</Button>
          {/if}
        </div>
      {/if}
      <svelte:boundary onerror={(err) => console.error('[PulseGrid UI boundary]', err)}>
        {@render children()}
        {#snippet failed(err, reset)}
          <div class="page">
            <EmptyState
              tone="error"
              title="视图渲染出现异常"
              detail={err instanceof Error ? err.message : '页面组件初始化失败，请重试'}
              action={{
                label: '重新加载视图',
                run: () => {
                  invalidateCache();
                  reset();
                }
              }}
            />
          </div>
        {/snippet}
      </svelte:boundary>
    </main>

    <InspectorDrawer />
  </div>
</div>

<CommandPalette totalItems={shellKpi?.items?.total ?? null} />

<style>
  @layer components {
    .brand {
      display: flex;
      align-items: center;
      padding: var(--sp-1) var(--sp-2) var(--sp-3);
      margin-block-end: var(--sp-1);
      border-block-end: var(--hairline) solid var(--line-1);
      text-decoration: none !important;
    }
    .nav-list {
      display: grid;
      gap: 4px;
    }
    .nav-item__icon {
      display: inline-flex;
      flex-shrink: 0;
    }
    .nav-item__label {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    /* 克制优雅的右侧胶囊计数徽标，绝不压盖图标 */
    .nav-count {
      margin-inline-start: auto;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding-inline: 0.425rem;
      min-inline-size: 1.35rem;
      block-size: 1.2rem;
      font-style: normal;
      font-size: 11px;
      font-weight: var(--fw-semibold);
      line-height: 1;
      background: var(--sev-p1-soft);
      color: var(--sev-p1-ink);
      border-radius: var(--radius-full);
    }

    .topbar__left {
      display: flex;
      align-items: center;
      gap: var(--sp-3);
      min-inline-size: 0;
      margin-inline-end: auto;
    }
    .topbar__title {
      font-weight: var(--fw-semibold);
      font-size: var(--fs-md);
      letter-spacing: -0.012em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .stream-tag {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding-inline: 0.625rem;
      block-size: 1.5rem;
      background: var(--bg-control);
      border-radius: var(--radius-full);
      font-size: var(--fs-xs);
      font-weight: var(--fw-medium);
      color: var(--ink-2);
      white-space: nowrap;
    }
    .topbar__right {
      display: flex;
      align-items: center;
      gap: var(--sp-2);
    }

    /* Google Material Clarity 全圆角胶囊全局搜索入口 */
    .cmd-trigger {
      display: inline-flex;
      align-items: center;
      gap: var(--sp-3);
      min-block-size: 2.1875rem;
      padding-inline: 0.875rem 0.625rem;
      background: var(--bg-surface);
      border: var(--hairline) solid var(--line-2);
      border-radius: var(--radius-full);
      color: var(--ink-2);
      font-size: var(--fs-xs);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
      transition:
        background-color var(--dur-instant) var(--ease-standard),
        border-color var(--dur-instant) var(--ease-standard),
        box-shadow var(--dur-fast) var(--ease-standard),
        color var(--dur-instant) var(--ease-standard);
    }
    .cmd-trigger:hover {
      background: var(--surface-2);
      color: var(--ink-1);
      border-color: var(--line-3);
    }
    .cmd-trigger__text {
      padding-inline-end: var(--sp-2);
    }
    .cmd-trigger__kbd {
      display: inline-flex;
      align-items: center;
      gap: 3px;
    }
    .cmd-trigger__kbd kbd {
      border-radius: 9999px;
      padding-inline: 0.45rem;
      background: var(--bg-control);
      border-color: transparent;
    }

    .sim-strip {
      max-inline-size: var(--content-max);
      margin: var(--sp-5) auto 0;
    }

    /* 中屏窄侧栏（48rem..68rem）：收折为精致图标轨 */
    @media (max-width: 68rem) and (min-width: 48.01rem) {
      .brand {
        justify-content: center;
        padding-inline: 0;
      }
      .brand :global(.brand-wordmark) {
        display: none;
      }
      .nav-item {
        justify-content: center;
        padding-inline: 0;
      }
      .nav-item__label {
        display: none;
      }
      .nav-count {
        position: absolute;
        inset-block-start: 6px;
        inset-inline-end: 8px;
        min-inline-size: 7px;
        inline-size: 7px;
        block-size: 7px;
        padding: 0;
        font-size: 0;
        background: var(--sev-p1);
      }
    }

    /* 移动端底部导航栏（<=48rem） */
    @media (max-width: 48rem) {
      .brand,
      .topbar__vol,
      .cmd-trigger__text,
      .cmd-trigger__kbd {
        display: none;
      }
      .nav-list {
        display: flex;
        inline-size: 100%;
        justify-content: space-around;
      }
      .nav-item {
        flex: 1;
        flex-direction: column;
        justify-content: center;
        gap: 2px;
        min-block-size: 3rem;
        padding-inline: var(--sp-1);
        font-size: 11px;
      }
      .nav-count {
        position: absolute;
        inset-block-start: 4px;
        inset-inline-end: 22%;
        min-inline-size: 7px;
        inline-size: 7px;
        block-size: 7px;
        padding: 0;
        font-size: 0;
        background: var(--sev-p1);
      }
      .cmd-trigger {
        padding-inline: 0;
        inline-size: var(--hit-compact);
        min-inline-size: var(--hit-compact);
        justify-content: center;
      }
    }
  }
</style>
