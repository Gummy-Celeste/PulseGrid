<script lang="ts" generics="T">
  import type { Snippet } from 'svelte';
  import { flip } from 'svelte/animate';
  import { cubicOut } from 'svelte/easing';
  import { prefersReducedMotion } from '$lib/motion/springs';
  import type { Column } from './types';

  interface Props {
    columns: Column[];
    rows: T[];
    rowKey: (row: T) => string;
    cell: Snippet<[T, Column]>;
    label: string;
    selectedKey?: string | null;
    onselect?: (row: T, el: HTMLElement) => void;
    rowTitle?: (row: T) => string;
    rowClass?: (row: T) => string;
    loading?: boolean;
    skeletonRows?: number;
    /** 重排时使用 FLIP 平滑位移 */
    animateReorder?: boolean;
    empty?: Snippet;
  }

  let {
    columns,
    rows,
    rowKey,
    cell,
    label,
    selectedKey = null,
    onselect,
    rowTitle,
    rowClass,
    loading = false,
    skeletonRows = 12,
    animateReorder = true,
    empty
  }: Props = $props();

  const track = (cols: Column[]) => cols.map((c) => c.width).join(' ');
  const colsLg = $derived(track(columns));
  const colsMd = $derived(track(columns.filter((c) => (c.prio ?? 1) < 3)));
  const colsSm = $derived(track(columns.filter((c) => (c.prio ?? 1) < 2)));

  const flipParams = $derived({ duration: animateReorder && !prefersReducedMotion() ? 320 : 0, easing: cubicOut });

  let root: HTMLDivElement | undefined = $state();

  function activate(row: T, el: HTMLElement) {
    onselect?.(row, el);
  }

  function onRowKey(e: KeyboardEvent, row: T) {
    const el = e.currentTarget as HTMLElement;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activate(row, el);
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      const rowEls = [...(root?.querySelectorAll<HTMLElement>('[data-row]') ?? [])];
      const i = rowEls.indexOf(el);
      let n = i;
      if (e.key === 'ArrowDown') n = Math.min(rowEls.length - 1, i + 1);
      else if (e.key === 'ArrowUp') n = Math.max(0, i - 1);
      else if (e.key === 'Home') n = 0;
      else n = rowEls.length - 1;
      e.preventDefault();
      rowEls[n]?.focus();
    }
  }
</script>

<div class="data-grid-host" bind:this={root}>
  <div
    class="data-grid"
    role="table"
    aria-label={label}
    aria-busy={loading}
    aria-rowcount={rows.length}
    style:--cols-lg={colsLg}
    style:--cols-md={colsMd}
    style:--cols-sm={colsSm}
  >
    <div class="data-grid__row data-grid__row--head" role="row">
      {#each columns as col (col.key)}
        <div role="columnheader" data-prio={col.prio ?? 1} class:cell--end={col.align === 'end'}>{col.label}</div>
      {/each}
    </div>

    {#if loading && rows.length === 0}
      {#each Array.from({ length: skeletonRows }, (_, i) => i) as i (i)}
        <div class="data-grid__row" role="row" aria-hidden="true" style="cursor: default">
          {#each columns as col (col.key)}
            <div role="cell" data-prio={col.prio ?? 1} class:cell--end={col.align === 'end'}>
              <span class="skeleton motion-skeleton" style:inline-size={col.skeleton ?? '60%'} style:block-size="0.875rem" style:display="inline-block"></span>
            </div>
          {/each}
        </div>
      {/each}
    {:else}
      {#each rows as row (rowKey(row))}
        {@const key = rowKey(row)}
        <div
          class="data-grid__row {rowClass?.(row) ?? ''}"
          role="row"
          data-row
          tabindex="0"
          aria-selected={selectedKey === key}
          title={rowTitle?.(row)}
          animate:flip={flipParams}
          onclick={(e) => activate(row, e.currentTarget)}
          onkeydown={(e) => onRowKey(e, row)}
        >
          {#each columns as col (col.key)}
            <div role="cell" data-prio={col.prio ?? 1} class:cell--end={col.align === 'end'}>
              {@render cell(row, col)}
            </div>
          {/each}
        </div>
      {/each}
    {/if}
  </div>

  {#if !loading && rows.length === 0}
    {#if empty}{@render empty()}{/if}
  {/if}
</div>

<style>
  @layer components {
    .cell--end { text-align: end; justify-self: end; }
    [role='cell'], [role='columnheader'] { min-inline-size: 0; }
  }
</style>
