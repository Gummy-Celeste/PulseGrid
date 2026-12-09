<script lang="ts">
  import type { Snippet } from 'svelte';

  let { children, trailing, label = '筛选' }: { children: Snippet; trailing?: Snippet; label?: string } = $props();
</script>

<div class="filterbar" role="toolbar" aria-label={label}>
  <div class="filterbar__main">{@render children()}</div>
  {#if trailing}<div class="filterbar__trailing">{@render trailing()}</div>{/if}
</div>

<style>
  @layer components {
    .filterbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--sp-3) var(--sp-5);
    }
    .filterbar__main,
    .filterbar__trailing {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--sp-3);
    }
  }
</style>
