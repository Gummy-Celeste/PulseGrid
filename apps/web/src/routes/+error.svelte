<script lang="ts">
  import { page } from '$app/state';
  import EmptyState from '$lib/ui/EmptyState.svelte';
  import { goto } from '$app/navigation';
</script>

<div class="page">
  <EmptyState
    tone="error"
    title={page.status === 404 ? '未找到该监测视图' : `页面加载异常 (HTTP ${page.status})`}
    detail={page.error?.message ?? '请检查访问链接或返回实时热点首页。'}
    action={{ label: '返回实时热点首页', run: () => void goto('/') }}
  />
</div>
