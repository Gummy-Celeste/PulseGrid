<script lang="ts">
  import type { Snippet } from 'svelte';
  import AnimatedNumber from './AnimatedNumber.svelte';
  import { fmtInt } from '$lib/format';

  interface Props {
    label: string;
    value: number | string | null;
    format?: (n: number) => string;
    delta?: string | null;
    dir?: 'up' | 'down' | 'flat';
    hint?: string;
    loading?: boolean;
    children?: Snippet;
  }

  let { label, value, format = fmtInt, delta = null, dir = 'flat', hint, loading = false, children }: Props = $props();
</script>

<div class="metric" title={hint}>
  <span class="metric__label">{label}</span>
  {#if loading && value === null}
    <span class="skeleton motion-skeleton" style="block-size: 2.5rem; inline-size: 7rem"></span>
  {:else}
    <span class="metric__value">
      {#if typeof value === 'number'}
        <AnimatedNumber {value} {format} />
      {:else}
        {value ?? '—'}
      {/if}
    </span>
  {/if}
  <span class="metric__delta" data-dir={dir === 'flat' ? undefined : dir}>
    {#if children}{@render children()}{:else}{delta ?? '\u00a0'}{/if}
  </span>
</div>
