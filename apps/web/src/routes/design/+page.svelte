<script lang="ts">
  import { theme, type ThemeMode } from '$lib/theme/theme.svelte';

  const surfaces = ['surface-0', 'surface-1', 'surface-2', 'surface-3'] as const;
  const inks = ['ink-1', 'ink-2', 'ink-3'] as const;
  const signals = ['accent', 'signal-up', 'signal-down', 'signal-neutral'] as const;
  const sevs = ['sev-p1', 'sev-p2', 'sev-p3'] as const;
  const plats = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
  const scale = [
    ['fs-3xl', '40', '舆枢 PulseGrid'],
    ['fs-2xl', '28', '社会热点实时监测'],
    ['fs-xl', '20', '跨平台共振指数'],
    ['fs-lg', '16', '正文大号 · Body Large'],
    ['fs-md', '14', '正文默认 · 这是界面中最常见的字号，中文行高 1.6'],
    ['fs-sm', '13', '次要信息 · Secondary'],
    ['fs-xs', '12', '辅助标签 · Caption'],
    ['fs-2xs', '11', 'MICRO LABEL']
  ] as const;

  const modes: { id: ThemeMode; label: string }[] = [
    { id: 'light', label: '浅色' },
    { id: 'system', label: '跟随系统' },
    { id: 'dark', label: '深色' }
  ];

  // 规格样本（specimen）：仅用于展示设计令牌，不是业务数据
  const specimen = [
    { rank: 1, dir: 'up', title: '【样本】长标题必须允许完整折行显示而不是被截断，悬停或聚焦时展开全部内容，Inspector 内展示全文', src: '澎湃', plat: 1, neg: 2, neu: 3, pos: 5, sev: 'P1', heat: 982341, d: '+312%' },
    { rank: 2, dir: 'up', title: '【样本】排名与热度均使用等宽数字，纵向对齐', src: '百度', plat: 2, neg: 6, neu: 3, pos: 1, sev: 'P2', heat: 871220, d: '+88%' },
    { rank: 3, dir: 'down', title: '【样本】趋势箭标 + 增幅百分比', src: '36氪', plat: 5, neg: 1, neu: 6, pos: 3, sev: 'P3', heat: 640012, d: '−14%' }
  ] as const;

  let seg = $state<'1h' | '6h' | '24h'>('1h');
  let segEl: HTMLDivElement | undefined = $state();
  let indicator = $state({ x: 0, w: 0 });

  $effect(() => {
    // 指示器位置随选中项测量（Phase 3 将改为 Spring 驱动）
    void seg;
    const active = segEl?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (active && segEl) {
      const b = active.getBoundingClientRect();
      const p = segEl.getBoundingClientRect();
      indicator = { x: b.left - p.left, w: b.width };
    }
  });
</script>

<svelte:head><title>Design System · PulseGrid</title></svelte:head>

<div class="ds">
  <header class="page-head">
    <div class="page-head__titles">
      <h1>设计系统基准</h1>
      <p class="page-head__subtitle">Apple HIG × Google Material Clarity 视觉令牌与原子组件规范</p>
    </div>
    <div class="cluster">
      <div class="segmented" role="radiogroup" aria-label="主题">
        {#each modes as m (m.id)}
          <button class="segmented__item" role="radio" aria-checked={theme.mode === m.id} onclick={() => theme.set(m.id)}>{m.label}</button>
        {/each}
      </div>
      <span class="badge badge--outline mono">resolved: {theme.resolved}</span>
    </div>
  </header>

  <!-- ── 01 表面 ── -->
  <section class="section">
    <h2 class="section__title">01 · 表面层级 4 级微色阶 + 1px 发丝线</h2>
    <div class="swatches">
      {#each surfaces as s (s)}
        <div class="swatch" style:background="var(--{s})">
          <code>--{s}</code>
        </div>
      {/each}
    </div>
  </section>

  <!-- ── 02 色彩 ── -->
  <section class="section">
    <h2 class="section__title">02 · 墨色 / 信号 / 告警等级 / 平台色板</h2>
    <div class="swatches">
      {#each inks as s (s)}<div class="swatch swatch--ink" style:background="var(--{s})"><code>--{s}</code></div>{/each}
      {#each signals as s (s)}<div class="swatch swatch--ink" style:background="var(--{s})"><code>--{s}</code></div>{/each}
      {#each sevs as s (s)}<div class="swatch swatch--ink" style:background="var(--{s})"><code>--{s}</code></div>{/each}
    </div>
    <div class="swatches swatches--plat">
      {#each plats as p (p)}<div class="swatch swatch--ink" style:background="var(--plat-{p})"><code>plat-{p}</code></div>{/each}
    </div>
  </section>

  <!-- ── 03 排印 ── -->
  <section class="section">
    <h2 class="section__title">03 · 字体排印（中文正文 ⟷ 等宽数字）</h2>
    <div class="panel">
      {#each scale as [token, px, sample] (token)}
        <div class="scale-row">
          <code class="text-3">{token} · {px}px</code>
          <span style:font-size="var(--{token})">{sample}</span>
        </div>
      {/each}
      <div class="scale-row">
        <code class="text-3">tabular-nums</code>
        <span class="mono" style:font-size="var(--fs-lg)">1,234,567 · 98.40% · 2026-12-07T13:28:01Z</span>
      </div>
      <div class="scale-row">
        <code class="text-3">对比：比例数字</code>
        <span style:font-size="var(--fs-lg)" style:font-variant-numeric="proportional-nums">1,111,111 · 8,888,888 （无 tnum 时宽度不齐）</span>
      </div>
    </div>
  </section>

  <!-- ── 04 组件基线 ── -->
  <section class="section">
    <h2 class="section__title">04 · 组件视觉语法</h2>
    <div class="panel panel__body stack">
      <div class="cluster">
        <button class="btn btn--primary">主要操作</button>
        <button class="btn btn--accent">强调</button>
        <button class="btn">次要</button>
        <button class="btn btn--ghost">幽灵</button>
        <button class="btn btn--compact">紧凑 36px</button>
        <button class="btn" disabled>禁用</button>
        <button class="btn btn--icon" aria-label="示例图标按钮">⌘</button>
      </div>
      <div class="cluster">
        <span class="badge badge--source" data-plat="1">澎湃</span>
        <span class="badge badge--source" data-plat="2">百度热搜</span>
        <span class="badge badge--source" data-plat="5">36氪</span>
        <span class="badge badge--outline">已确认</span>
        <span class="sev" data-level="P1">P1</span>
        <span class="sev" data-level="P2">P2</span>
        <span class="sev" data-level="P3">P3</span>
        <span class="delta" data-dir="up">▲ +312%</span>
        <span class="delta" data-dir="down">▼ −14%</span>
        <span class="delta">— 0%</span>
        <kbd>⌘</kbd><kbd>K</kbd>
      </div>
      <div class="cluster">
        <div class="segmented" bind:this={segEl} role="radiogroup" aria-label="时间窗口">
          <span class="segmented__indicator" style:--_x="{indicator.x}px" style:--_w="{indicator.w}px"></span>
          {#each ['1h', '6h', '24h'] as const as w (w)}
            <button class="segmented__item" role="radio" aria-checked={seg === w} onclick={() => (seg = w)}>{w}</button>
          {/each}
        </div>
        <span class="live-pill motion-fade-in">新增 18 条热点动态 · 点击合入视图</span>
        <span class="cluster"><i class="dot motion-live-dot" data-state="live"></i><span class="caps text-2">LIVE</span></span>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="metric"><span class="metric__label">样本总量 · Items</span><span class="metric__value">5,214</span><span class="metric__delta" data-dir="up">▲ +412 / 1h</span></div>
      <div class="metric"><span class="metric__label">活跃告警 · Active</span><span class="metric__value">07</span><span class="metric__delta" data-dir="down">▼ P1 × 2</span></div>
      <div class="metric"><span class="metric__label">跨平台共振 · Resonance</span><span class="metric__value">73.4</span><span class="metric__delta">— 稳定</span></div>
      <div class="metric"><span class="metric__label">边缘 P95 · Latency</span><span class="metric__value">38 ms</span><span class="metric__delta" data-dir="up">▲ KV HIT 96%</span></div>
    </div>
  </section>

  <!-- ── 05 Subgrid 数据网格 ── -->
  <section class="section">
    <h2 class="section__title">05 · Subgrid 数据网格 · 容器收窄自动折叠列（无横向滚动）</h2>
    <div class="panel">
      <div class="data-grid-host">
        <div
          class="data-grid"
          role="table"
          aria-label="规格样本"
          style="--cols-lg: 3rem 2rem minmax(14rem,1fr) 6rem 6.5rem 5.5rem 3.5rem 5.5rem; --cols-md: 2.5rem 1.75rem minmax(0,1fr) 5.5rem 5rem 3.5rem 5rem; --cols-sm: 2.25rem minmax(0,1fr) 3.5rem 4.5rem"
        >
          <div class="data-grid__row data-grid__row--head" role="row">
            <span role="columnheader">排名</span>
            <span role="columnheader" data-prio="2"></span>
            <span role="columnheader">标题</span>
            <span role="columnheader" data-prio="2">来源</span>
            <span role="columnheader" data-prio="3">热度曲线</span>
            <span role="columnheader" data-prio="2">情感</span>
            <span role="columnheader">等级</span>
            <span role="columnheader">热度</span>
          </div>
          {#each specimen as r (r.rank)}
            <div class="data-grid__row" role="row" tabindex="0" aria-selected={r.rank === 1}>
              <span class="mono" data-num>{String(r.rank).padStart(2, '0')}</span>
              <span class="delta" data-dir={r.dir} data-prio="2">{r.dir === 'up' ? '▲' : '▼'}</span>
              <span class="data-grid__title wrap-anywhere">{r.title}</span>
              <span data-prio="2"><span class="badge badge--source" data-plat={r.plat}>{r.src}</span></span>
              <svg data-prio="3" width="100" height="24" viewBox="0 0 100 24" aria-hidden="true">
                <path d="M0 20 L16 16 L32 18 L48 10 L64 12 L80 4 L100 6" fill="none" stroke="var(--chart-line)" stroke-width="1.5" />
                <circle cx="80" cy="4" r="3" fill="var(--chart-anomaly)" />
              </svg>
              <span data-prio="2"><span class="senti" style:--neg={r.neg} style:--neu={r.neu} style:--pos={r.pos}><i></i><i></i><i></i></span></span>
              <span><span class="sev" data-level={r.sev}>{r.sev}</span></span>
              <span class="mono" data-num>{r.heat.toLocaleString('en-US')}<br /><small class="delta" data-dir={r.dir}>{r.d}</small></span>
            </div>
          {/each}
          <div class="data-grid__row skeleton--row" aria-hidden="true">
            <span class="skeleton motion-skeleton" style="inline-size:1.5rem"></span>
            <span class="skeleton motion-skeleton" data-prio="2" style="inline-size:1rem"></span>
            <span class="skeleton motion-skeleton" style="inline-size:70%"></span>
            <span class="skeleton motion-skeleton" data-prio="2"></span>
            <span class="skeleton motion-skeleton" data-prio="3"></span>
            <span class="skeleton motion-skeleton" data-prio="2"></span>
            <span class="skeleton motion-skeleton"></span>
            <span class="skeleton motion-skeleton"></span>
          </div>
        </div>
      </div>
    </div>
  </section>
</div>

<style>
  .ds {
    padding-block-end: var(--sp-10);
    display: grid;
    gap: var(--sp-8);
  }
  .swatches {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
    gap: 0;
    border: var(--hairline) solid var(--line-1);
    border-radius: var(--radius-3);
    overflow: clip;
  }
  .swatches--plat { grid-template-columns: repeat(9, minmax(0, 1fr)); }
  .swatch {
    min-block-size: 4.5rem;
    padding: var(--sp-3);
    display: flex;
    align-items: end;
    border-inline-end: var(--hairline) solid var(--line-1);
    font-size: var(--fs-2xs);
  }
  .swatch code {
    padding: 2px 6px;
    border-radius: 5px;
    background: rgba(255, 255, 255, 0.78);
    color: #1d1d1f;
  }
  .swatch--ink code {
    background: rgba(0, 0, 0, 0.52);
    color: #ffffff;
  }
  .scale-row {
    display: grid;
    grid-template-columns: 10rem minmax(0, 1fr);
    align-items: baseline;
    gap: var(--sp-4);
    padding: var(--sp-3) var(--sp-5);
    border-block-end: var(--hairline) solid var(--line-1);
  }
  .scale-row:last-child { border-block-end: 0; }
  .panel__body { padding: var(--sp-5); }
</style>
