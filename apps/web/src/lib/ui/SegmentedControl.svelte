<script lang="ts" generics="V extends string">
  import { tick } from 'svelte';

  interface Option {
    value: V;
    label: string;
    count?: number | null;
  }

  interface Props {
    options: Option[];
    value: V;
    label: string;
    onchange?: (v: V) => void;
    /** compact = 紧凑型分段器（适用于卡片头部工具栏） */
    compact?: boolean;
  }

  let { options, value = $bindable(), label, onchange, compact = false }: Props = $props();

  let root: HTMLDivElement | undefined = $state();
  let indX = $state(0);
  let indW = $state(0);
  let ready = $state(false);

  function measure(enableTransition: boolean) {
    if (!root) return;
    const active = root.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!active) return;
    indX = active.offsetLeft;
    indW = active.offsetWidth;
    if (enableTransition && !ready) {
      requestAnimationFrame(() => {
        ready = true;
      });
    }
  }

  $effect(() => {
    void value;
    void options;
    tick().then(() => measure(true));
  });

  $effect(() => {
    if (!root) return;
    const ro = new ResizeObserver(() => measure(false));
    ro.observe(root);
    return () => ro.disconnect();
  });

  function select(v: V) {
    if (v === value) return;
    value = v;
    onchange?.(v);
  }

  function onkeydown(e: KeyboardEvent) {
    const idx = options.findIndex((o) => o.value === value);
    let next = idx;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % options.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + options.length) % options.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    else return;
    e.preventDefault();
    const target = options[next];
    if (!target) return;
    select(target.value);
    tick().then(() => root?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
  }
</script>

<div
  class="segmented"
  class:segmented--compact={compact}
  data-ready={ready}
  role="radiogroup"
  tabindex="-1"
  aria-label={label}
  bind:this={root}
  {onkeydown}
>
  <span class="segmented__indicator" style:--_x="{indX}px" style:--_w="{indW}px" aria-hidden="true"></span>
  {#each options as opt (opt.value)}
    <button
      type="button"
      role="radio"
      class="segmented__item"
      aria-checked={opt.value === value}
      tabindex={opt.value === value ? 0 : -1}
      onclick={() => select(opt.value)}
    >
      <span>{opt.label}</span>
      {#if opt.count !== undefined && opt.count !== null}
        <span class="seg__count num">{opt.count}</span>
      {/if}
    </button>
  {/each}
</div>

<style>
  @layer components {
    .segmented--compact {
      min-block-size: calc(1.75rem + 6px);
    }
    .segmented--compact .segmented__item {
      min-block-size: 1.75rem;
      padding-inline: 0.75rem;
      font-size: var(--fs-xs);
    }
    .seg__count {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-inline-size: 1.15rem;
      block-size: 1.05rem;
      padding-inline: 0.3rem;
      font-size: var(--fs-2xs);
      font-family: var(--font-mono);
      color: var(--ink-2);
      background: rgba(118, 118, 128, 0.14);
      border-radius: var(--radius-full);
    }
    .segmented__item[aria-checked="true"] .seg__count {
      color: var(--accent);
      background: var(--accent-soft);
    }
  }
</style>
