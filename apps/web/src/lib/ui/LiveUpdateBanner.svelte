<script lang="ts">
  import { fly } from 'svelte/transition';
  import { prefersReducedMotion } from '$lib/motion/springs';

  interface Props {
    /** 新增条数（胶囊主文案）；0 时显示“N 条热点已更新” */
    newCount: number;
    updatedCount?: number;
    alertCount?: number;
    onmerge: () => void;
  }
  let { newCount, updatedCount = 0, alertCount = 0, onmerge }: Props = $props();

  const text = $derived(
    newCount > 0
      ? `新增 ${newCount} 条热点动态`
      : updatedCount > 0
        ? `${updatedCount} 条热点热度已更新`
        : '有新的热点数据'
  );
</script>

<!-- 非侵入式胶囊：sticky 悬浮于列表顶部，不挤占布局、不抢焦点、不重置滚动 -->
<div class="banner-host" aria-live="polite" aria-atomic="true">
  <button
    type="button"
    class="live-pill banner"
    onclick={onmerge}
    transition:fly={{ y: -10, duration: prefersReducedMotion() ? 0 : 200 }}
  >
    <span>{text}{alertCount > 0 ? ` · 含 ${alertCount} 条新告警` : ''} · 点击合入视图</span>
  </button>
</div>

<style>
  @layer components {
    .banner-host {
      position: sticky;
      inset-block-start: var(--sp-2);
      z-index: calc(var(--z-sticky) + 2);
      display: grid;
      justify-items: center;
      block-size: 0;
      overflow: visible;
      pointer-events: none;
    }
    .banner {
      pointer-events: auto;
      min-block-size: var(--hit-compact);
      box-shadow: var(--elev-float);
    }
  }
</style>
