<script lang="ts">
  import { sourcePlat, sourceShort, sourceName } from '$lib/format';

  let { id, long = false }: { id: string; long?: boolean } = $props();
</script>

<span class="badge badge--source" data-plat={sourcePlat(id)} title={sourceName(id)}>{long ? sourceName(id) : sourceShort(id)}</span>
