<script lang="ts">
  import { scaleSqrt } from 'd3-scale';
  import { theme } from '$lib/theme/theme.svelte';
  import { fmtCompact, fmtInt, SOURCE_IDS, sourcePlat, sourceShort } from '$lib/format';
  import type { ResonanceData } from '$lib/api/types';
  import { cssColor, platVar, setupCanvas } from './utils';

  interface Props {
    data: ResonanceData;
    maxRows?: number;
    selectedId?: string | null;
    onselect: (topicId: string) => void;
  }
  let { data, maxRows = 16, selectedId = null, onselect }: Props = $props();

  const ROW_H = 40;
  const HEAD_H = 36;
  const LABEL_W = 232;

  let wrapW = $state(720);
  let canvas: HTMLCanvasElement | undefined = $state();
  let hover = $state<{ r: number; c: number } | null>(null);

  const rows = $derived(data.clusters.slice(0, maxRows));
  const cols = SOURCE_IDS;
  const cellW = $derived(Math.max(34, Math.floor((wrapW - LABEL_W) / cols.length)));
  const gridW = $derived(cellW * cols.length);
  const gridH = $derived(rows.length * ROW_H);

  const cellMap = $derived.by(() => {
    const m = new Map<string, ResonanceData['matrix'][number]>();
    for (const c of data.matrix) m.set(`${c.topic_id}|${c.source_id}`, c);
    return m;
  });
  const maxHeat = $derived(Math.max(1, ...data.matrix.map((c) => c.heat_sum)));
  const alpha = $derived(scaleSqrt().domain([0, maxHeat]).range([0.14, 0.95]));

  function draw() {
    if (!canvas) return;
    const ctx = setupCanvas(canvas, gridW, gridH);
    if (!ctx) return;
    const line = cssColor('--line-1', canvas);
    const ink = cssColor('--ink-1', canvas);
    const gap = 2;

    rows.forEach((row, r) => {
      cols.forEach((src, c) => {
        const cell = cellMap.get(`${row.id}|${src}`);
        const x = c * cellW + gap / 2;
        const y = r * ROW_H + gap / 2;
        const w = cellW - gap;
        const h = ROW_H - gap;
        if (!cell) {
          ctx.strokeStyle = line;
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
          return;
        }
        ctx.globalAlpha = alpha(cell.heat_sum);
        ctx.fillStyle = cssColor(platVar(sourcePlat(src)), canvas);
        ctx.fillRect(x, y, w, h);
        ctx.globalAlpha = 1;
        // 数字：篇数（等宽数字，深色块统一用纯白高对比字）
        ctx.fillStyle = alpha(cell.heat_sum) > 0.52 ? '#ffffff' : ink;
        ctx.font = '500 12px ' + cssColor('--font-mono', canvas);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(cell.item_count), x + w / 2, y + h / 2 + 0.5);
      });
    });

    if (hover) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(hover.c * cellW + 1.5, hover.r * ROW_H + 1.5, cellW - 3, ROW_H - 3);
    }
  }

  $effect(() => {
    void rows;
    void cellMap;
    void gridW;
    void hover;
    void theme.resolved;
    requestAnimationFrame(draw);
  });

  function pos(e: MouseEvent) {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const c = Math.floor((e.clientX - rect.left) / cellW);
    const r = Math.floor((e.clientY - rect.top) / ROW_H);
    return c >= 0 && c < cols.length && r >= 0 && r < rows.length ? { r, c } : null;
  }

  const hoverInfo = $derived.by(() => {
    if (!hover) return null;
    const row = rows[hover.r];
    const src = cols[hover.c];
    if (!row || !src) return null;
    return { row, src, cell: cellMap.get(`${row.id}|${src}`) ?? null };
  });
</script>

<div class="matrix" bind:clientWidth={wrapW}>
  <div class="matrix__head" style:block-size="{HEAD_H}px" style:padding-inline-start="{LABEL_W}px">
    {#each cols as src (src)}
      <span class="colhead" style:inline-size="{cellW}px" title={sourceShort(src)}><i class="swatch" style:background="var({platVar(sourcePlat(src))})"></i>{sourceShort(src)}</span>
    {/each}
  </div>

  <div class="matrix__body" style:block-size="{gridH}px">
    <ol class="labels" style:inline-size="{LABEL_W}px" role="list">
      {#each rows as row, r (row.id)}
        <li style:block-size="{ROW_H}px">
          <button type="button" class="rowlabel" class:is-selected={selectedId === row.id} onclick={() => onselect(row.id)} onpointerenter={() => (hover = null)} title={row.label}>
            <span class="rowlabel__idx num">{String(r + 1).padStart(2, '0')}</span>
            <span class="rowlabel__text">{row.label}</span>
            <span class="rowlabel__res num" title="跨平台共振指数">{row.resonance_index.toFixed(0)}</span>
          </button>
        </li>
      {/each}
    </ol>

    <canvas
      bind:this={canvas}
      class="grid"
      style:inline-size="{gridW}px"
      style:block-size="{gridH}px"
      aria-label="话题 × 平台共振矩阵：{rows.length} 个话题，{cols.length} 个平台"
      onpointermove={(e) => (hover = pos(e))}
      onpointerleave={() => (hover = null)}
      onclick={(e) => {
        const p = pos(e);
        const row = p ? rows[p.r] : undefined;
        if (row) onselect(row.id);
      }}
    ></canvas>

    {#if hoverInfo}
      <div class="tip" style:inset-inline-start="{LABEL_W + Math.min((hover?.c ?? 0) * cellW + cellW + 8, Math.max(0, gridW - 190))}px" style:inset-block-start="{(hover?.r ?? 0) * ROW_H + ROW_H}px" role="status">
        <p class="tip__title">{hoverInfo.row.label}</p>
        <p class="text-2">{sourceShort(hoverInfo.src)} · {hoverInfo.cell ? `${fmtInt(hoverInfo.cell.item_count)} 篇 · 热度 ${fmtCompact(hoverInfo.cell.heat_sum)}` : '该平台暂无报道'}</p>
      </div>
    {/if}
  </div>
</div>

<style>
  @layer components {
    .matrix { min-inline-size: 0; }
    .matrix__head { display: flex; align-items: end; border-block-end: var(--hairline) solid var(--line-1); }
    .colhead {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      padding-block-end: var(--sp-2);
      font-size: var(--fs-2xs);
      font-weight: var(--fw-medium);
      color: var(--ink-2);
      white-space: nowrap;
      overflow: hidden;
    }
    .swatch { inline-size: 0.4rem; block-size: 0.4rem; border-radius: 1px; flex: none; }
    .matrix__body { position: relative; display: flex; }
    .labels { flex: none; display: grid; align-content: start; }
    .rowlabel {
      display: grid;
      grid-template-columns: 1.6rem minmax(0, 1fr) 2rem;
      align-items: center;
      gap: var(--sp-2);
      inline-size: 100%;
      block-size: 100%;
      padding-inline: var(--sp-2);
      font-size: var(--fs-sm);
      border-radius: var(--radius-1);
    }
    .rowlabel:hover { background: var(--surface-1); }
    .rowlabel.is-selected { background: var(--accent-soft); box-shadow: inset 2px 0 0 var(--accent); }
    .rowlabel__idx { font-family: var(--font-mono); font-size: var(--fs-2xs); color: var(--ink-3); }
    .rowlabel__text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .rowlabel__res { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--ink-2); text-align: end; }
    .grid { display: block; cursor: pointer; flex: none; }
    .tip {
      position: absolute;
      inline-size: 11.5rem;
      padding: var(--sp-2) var(--sp-3);
      background: var(--surface-0);
      border-radius: var(--radius-2);
      box-shadow: var(--elev-float);
      font-size: var(--fs-xs);
      pointer-events: none;
      z-index: 3;
    }
    .tip__title { font-weight: var(--fw-semibold); overflow-wrap: anywhere; }
  }
</style>
