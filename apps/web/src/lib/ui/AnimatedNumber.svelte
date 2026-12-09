<script lang="ts">
  import { Spring } from 'svelte/motion';
  import { prefersReducedMotion, SPRING } from '$lib/motion/springs';
  import { fmtInt } from '$lib/format';

  let { value, format = fmtInt }: { value: number; format?: (n: number) => string } = $props();

  // 弹簧驱动的数值滚动：目标变化时物理插值；首次渲染与减少动效偏好下直接到位
  const spring = new Spring(0, SPRING.smooth);
  let first = true;

  $effect(() => {
    const v = value;
    if (first || prefersReducedMotion()) {
      void spring.set(v, { instant: true });
      first = false;
    } else {
      spring.target = v;
    }
  });
</script>

<span class="num">{format(spring.current)}</span>
