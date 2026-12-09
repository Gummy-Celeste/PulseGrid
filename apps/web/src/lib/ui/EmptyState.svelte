<script lang="ts">
  import type { Snippet } from 'svelte';
  import Button from './Button.svelte';

  interface Props {
    title: string;
    detail?: string;
    action?: { label: string; run: () => void };
    tone?: 'empty' | 'error';
    children?: Snippet;
  }
  let { title, detail, action, tone = 'empty', children }: Props = $props();
</script>

<div class="state" class:state--error={tone === 'error'} role={tone === 'error' ? 'alert' : 'status'}>
  <p class="state__title">{title}</p>
  {#if detail}<p class="state__detail text-2">{detail}</p>{/if}
  {@render children?.()}
  {#if action}<Button compact onclick={action.run}>{action.label}</Button>{/if}
</div>

<style>
  @layer components {
    .state {
      display: grid;
      justify-items: start;
      gap: var(--sp-2);
      padding: var(--sp-6) var(--sp-5);
      background: var(--bg-surface);
      border: var(--hairline) solid var(--line-1);
      border-radius: var(--radius-3);
      box-shadow: var(--shadow-card);
    }
    .state--error {
      border-color: rgba(255, 59, 48, 0.24);
      background: var(--sev-p1-soft);
      box-shadow: none;
    }
    .state__title { font-weight: var(--fw-semibold); }
    .state__detail { font-size: var(--fs-sm); max-inline-size: 60ch; }
  }
</style>
