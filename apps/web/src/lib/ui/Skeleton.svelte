<script lang="ts">
  let { width = '100%', height = '0.875rem', block = false }: { width?: string; height?: string; block?: boolean } = $props();
</script>

<span class="skeleton motion-skeleton" style:inline-size={width} style:block-size={height} style:display={block ? 'block' : 'inline-block'} aria-hidden="true"></span>
