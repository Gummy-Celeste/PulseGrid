<script lang="ts">
  import type { Severity } from '$lib/api/types';

  let { level, simulated = false }: { level: Severity | null | undefined; simulated?: boolean } = $props();
</script>

{#if level}
  <span class="sev" data-level={level} title={simulated ? '[模拟演练] 告警等级 ' + level : '告警等级 ' + level}>{level}</span>
{:else}
  <span class="text-3" aria-label="无告警">—</span>
{/if}
