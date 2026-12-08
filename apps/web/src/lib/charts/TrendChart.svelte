<script lang="ts">
  import { scaleLinear, scaleTime } from 'd3-scale';
  import { area, curveMonotoneX, line } from 'd3-shape';
  import { timeFormat } from 'd3-time-format';
  import { theme } from '$lib/theme/theme.svelte';
  import { fmtCompact, fmtInt } from '$lib/format';
  import { cssColor, niceMax, platVar, setupCanvas } from './utils';
  import type { TrendMarker, TrendSeries } from './types';

  interface Props {
    series: TrendSeries[];
    markers?: TrendMarker[];
    height?: number;
    compact?: boolean;
    yFormat?: (n: number) => string;
    onmarker?: (group: TrendMarker[]) => void;
    label?: string;
  }
  let { series, markers = [], height = 320, compact = false, yFormat = fmtCompact, onmarker, label = '热度趋势图' }: Props = $props();

  const M = $derived({ l: compact ? 40 : 52, r: 14, t: compact || markers.length === 0 ? 10 : 28, b: 26 });

  let width = $state(640);
  let canvas: HTMLCanvasElement | undefined = $state();
  let hidden = $state<Set<string>>(new Set());
  let hoverSeries = $state<string | null>(null);
  let hoverT = $state<number | null>(null);
  let hoverX = $state(0);

  const visible = $derived(series.filter((s) => !hidden.has(s.key) && s.points.length > 0));
  const allT = $derived(visible.flatMap((s) => s.points.map((p) => p.t)));
  const tMin = $derived(allT.length ? Math.min(...allT) : Date.now() - 3_600_000);
  const tMax = $derived(allT.length ? Math.max(...allT) : Date.now());
  const x = $derived(
    scaleTime()
      .domain(tMax - tMin < 60_000 ? [tMin - 1_800_000, tMax + 1_800_000] : [tMin, tMax])
      .range([M.l, Math.max(M.l + 40, width - M.r)])
  );
  const yMax = $derived(niceMax(Math.max(1, ...visible.flatMap((s) => s.points.map((p) => p.v)))));
  const y = $derived(scaleLinear().domain([0, yMax]).range([height - M.b, M.t]));

  const spanMs = $derived(tMax - tMin);
  const xFmt = $derived(timeFormat(spanMs <= 36 * 3_600_000 ? '%H:%M' : spanMs <= 10 * 86_400_000 ? '%m/%d %H:00' : '%m/%d'));
  const xTicks = $derived(x.ticks(Math.max(2, Math.floor((width - M.l - M.r) / 96))));
  const yTicks = $derived(y.ticks(compact ? 3 : 5));

  const uniqueTimes = $derived([...new Set(allT)].sort((a, b) => a - b));

  const markerGroups = $derived.by(() => {
    const groups = new Map<number, TrendMarker[]>();
    for (const m of markers) {
      const px = Math.round(x(m.t) / 14);
      const g = groups.get(px);
      if (g) g.push(m);
      else groups.set(px, [m]);
    }
    return [...groups.values()].map((g) => {
      const worst = g.reduce((a, b) => (a.severity <= b.severity ? a : b));
      return { items: g, severity: worst.severity, x: x(g.reduce((s, m) => s + m.t, 0) / g.length), simulated: g.every((m) => m.simulated) };
    });
  });

  const tooltip = $derived.by(() => {
    if (hoverT === null) return null;
    const rows = visible
      .map((s) => {
        const p = s.points.find((pt) => pt.t === hoverT);
        return p ? { key: s.key, label: s.label, plat: s.plat, v: p.v } : null;
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort((a, b) => b.v - a.v)
      .slice(0, 9);
    return { t: hoverT, rows };
  });

  function draw() {
    if (!canvas) return;
    const ctx = setupCanvas(canvas, width, height);
    if (!ctx) return;

    const grid = cssColor('--chart-grid', canvas);
    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 4]);
    for (const t of yTicks) {
      const py = Math.round(y(t)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(M.l, py);
      ctx.lineTo(width - M.r, py);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    const lineGen = line<{ t: number; v: number }>()
      .x((d) => x(d.t))
      .y((d) => y(d.v))
      .curve(curveMonotoneX)
      .context(ctx);
    const areaGen = area<{ t: number; v: number }>()
      .x((d) => x(d.t))
      .y0(y(0))
      .y1((d) => y(d.v))
      .curve(curveMonotoneX)
      .context(ctx);

    // 先画非高亮序列，再画高亮序列（置顶）
    const ordered = [...visible].sort((a, b) => (a.key === hoverSeries ? 1 : 0) - (b.key === hoverSeries ? 1 : 0));
    for (const s of ordered) {
      const color = cssColor(platVar(s.plat ?? 1), canvas);
      const dim = hoverSeries !== null && hoverSeries !== s.key;
      ctx.globalAlpha = dim ? 0.18 : 1;

      if (visible.length <= 2 || s.key === hoverSeries) {
        ctx.beginPath();
        areaGen(s.points);
        ctx.fillStyle = color;
        ctx.globalAlpha = dim ? 0.04 : 0.1;
        ctx.fill();
        ctx.globalAlpha = dim ? 0.18 : 1;
      }
      ctx.beginPath();
      lineGen(s.points);
      ctx.strokeStyle = color;
      ctx.lineWidth = s.key === hoverSeries ? 2 : 1.5;
      ctx.lineJoin = 'round';
      ctx.stroke();

      if (s.points.length <= 40) {
        ctx.fillStyle = color;
        for (const p of s.points) {
          ctx.beginPath();
          ctx.arc(x(p.t), y(p.v), 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  $effect(() => {
    void series;
    void hidden;
    void hoverSeries;
    void width;
    void height;
    void x;
    void y;
    void theme.resolved;
    requestAnimationFrame(draw);
  });

  function onmove(e: PointerEvent) {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    hoverX = px;
    if (uniqueTimes.length === 0) return;
    const t = x.invert(px).getTime();
    let best = uniqueTimes[0] ?? t;
    for (const u of uniqueTimes) if (Math.abs(u - t) < Math.abs(best - t)) best = u;
    hoverT = best;
  }

  function toggleSeries(key: string) {
    const next = new Set(hidden);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    hidden = next;
  }
</script>

<figure class="trend" style:--h="{height}px">
  {#if !compact}
    <div class="legend" role="group" aria-label="平台图例（点击显示/隐藏，悬停高亮）">
      {#each series as s (s.key)}
        <button
          type="button"
          class="legend__item"
          aria-pressed={!hidden.has(s.key)}
          onclick={() => toggleSeries(s.key)}
          onpointerenter={() => (hoverSeries = s.key)}
          onpointerleave={() => (hoverSeries = null)}
          onfocus={() => (hoverSeries = s.key)}
          onblur={() => (hoverSeries = null)}
        >
          <i class="swatch" style:background="var({platVar(s.plat ?? 1)})"></i>{s.label}
        </button>
      {/each}
    </div>
  {/if}

  <div class="stage" bind:clientWidth={width} style:block-size="{height}px">
    <canvas bind:this={canvas} style:inline-size="{width}px" style:block-size="{height}px" aria-hidden="true"></canvas>

    <!-- 指针捕获层位于 SVG 之下；SVG 本身不吃指针事件，仅标记点可交互 -->
    <div class="capture" role="presentation" onpointermove={onmove} onpointerleave={() => (hoverT = null)} style:inset-block-start="{M.t}px" style:block-size="{height - M.t - M.b}px" style:inset-inline-start="{M.l}px" style:inline-size="{Math.max(0, width - M.l - M.r)}px"></div>

    <svg class="overlay" {width} {height} role="img" aria-label="{label}：{visible.length} 条序列">
      {#each yTicks as t (t)}
        <text class="tick" x={M.l - 8} y={y(t)} dy="0.32em" text-anchor="end">{yFormat(t)}</text>
      {/each}
      {#each xTicks as t (t.getTime())}
        <text class="tick" x={x(t)} y={height - 8} text-anchor="middle">{xFmt(t)}</text>
      {/each}
      <line class="axis" x1={M.l} x2={width - M.r} y1={height - M.b} y2={height - M.b} />

      {#if hoverT !== null}
        <line class="cross" x1={x(hoverT)} x2={x(hoverT)} y1={M.t} y2={height - M.b} />
      {/if}

      {#each markerGroups as g (g.x)}
        <g
          class="marker"
          role="button"
          tabindex="0"
          aria-label="{g.items.length} 条异常告警，最高 {g.severity}：{g.items[0]?.title}"
          transform="translate({g.x}, {M.t - 12})"
          onclick={() => onmarker?.(g.items)}
          onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onmarker?.(g.items))}
        >
          <circle r="16" fill="transparent" />
          <circle r={g.items.length > 1 ? 7 : 5} class="marker__dot" style:fill="var({g.severity === 'P1' ? '--sev-p1' : g.severity === 'P2' ? '--sev-p2' : '--sev-p3'})" stroke-dasharray={g.simulated ? '2 2' : undefined} />
          {#if g.items.length > 1}
            <text class="marker__n" dy="0.34em" text-anchor="middle">{g.items.length > 99 ? '99+' : g.items.length}</text>
          {/if}
        </g>
      {/each}
    </svg>

    {#if tooltip && tooltip.rows.length > 0}
      <div class="tip" style:inset-inline-start="{Math.min(Math.max(8, hoverX + M.l + 12), Math.max(8, width - 190))}px" style:inset-block-start="{M.t + 4}px" role="status">
        <p class="tip__t num">{timeFormat('%m/%d %H:%M')(new Date(tooltip.t))}</p>
        {#each tooltip.rows as r (r.key)}
          <p class="tip__row"><i class="swatch" style:background="var({platVar(r.plat ?? 1)})"></i><span>{r.label}</span><b class="num">{fmtInt(r.v)}</b></p>
        {/each}
      </div>
    {/if}

    {#if visible.length === 0}
      <p class="none text-2">暂无可绘制的数据序列</p>
    {/if}
  </div>
</figure>

<style>
  @layer components {
    .trend { margin: 0; display: grid; gap: var(--sp-3); min-inline-size: 0; }
    .legend { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-2); }
    .legend__item {
      display: inline-flex;
      align-items: center;
      gap: var(--sp-2);
      min-block-size: var(--hit-compact);
      padding-inline: var(--sp-3);
      font-size: var(--fs-xs);
      font-weight: var(--fw-medium);
      color: var(--ink-2);
      border-radius: var(--radius-2);
    }
    .legend__item:hover { background: var(--surface-2); color: var(--ink-1); }
    .legend__item[aria-pressed='false'] { color: var(--ink-3); text-decoration: line-through; }
    .legend__item[aria-pressed='false'] .swatch { opacity: 0.3; }
    .swatch { display: inline-block; inline-size: 0.5rem; block-size: 0.5rem; border-radius: 1px; flex: none; }
    .stage { position: relative; min-inline-size: 0; touch-action: pan-y; }
    canvas, .overlay { position: absolute; inset: 0; }
    .overlay { overflow: visible; pointer-events: none; }
    .overlay :global(.tick) { font: 10.5px var(--font-mono); fill: var(--chart-axis); font-variant-numeric: tabular-nums; }
    .axis { stroke: var(--chart-baseline); stroke-width: 1; }
    .cross { stroke: var(--ink-3); stroke-width: 1; stroke-dasharray: 3 3; pointer-events: none; }
    .marker { cursor: pointer; pointer-events: all; }
    .marker__dot { stroke: var(--surface-0); stroke-width: 1.5; }
    .marker:hover .marker__dot, .marker:focus-visible .marker__dot { stroke: var(--ink-1); }
    .marker:focus { outline: none; }
    .marker__n { font: 600 9px var(--font-mono); fill: #ffffff; pointer-events: none; }
    .capture { position: absolute; }
    .tip {
      position: absolute;
      inline-size: 11.5rem;
      padding: var(--sp-2) var(--sp-3);
      background: var(--surface-0);
      border-radius: var(--radius-2);
      box-shadow: var(--elev-float);
      pointer-events: none;
      font-size: var(--fs-xs);
      z-index: 2;
    }
    .tip__t { color: var(--ink-3); margin-block-end: var(--sp-1); }
    .tip__row { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: var(--sp-2); line-height: 1.7; }
    .tip__row b { font-weight: var(--fw-medium); font-family: var(--font-mono); }
    .none { position: absolute; inset: 0; display: grid; place-items: center; font-size: var(--fs-sm); }
  }
</style>
