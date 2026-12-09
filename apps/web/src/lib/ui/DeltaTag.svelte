<script lang="ts">
  import { deltaDir, fmtDelta } from '$lib/format';

  let { value, arrowOnly = false }: { value: number | null | undefined; arrowOnly?: boolean } = $props();
  const dir = $derived(deltaDir(value));
  const arrow = $derived(dir === 'up' ? '▲' : dir === 'down' ? '▼' : '–');
</script>

<span class="delta" data-dir={dir === 'flat' ? undefined : dir} aria-label={dir === 'up' ? '上升' : dir === 'down' ? '下降' : '持平'}>
  <span aria-hidden="true">{arrow}</span>{#if !arrowOnly}<span>{fmtDelta(value)}</span>{/if}
</span>
