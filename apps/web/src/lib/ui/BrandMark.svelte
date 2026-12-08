<script lang="ts">
  interface Props {
    /** 仅展示图形标识（用于窄侧栏或独立徽标展示） */
    compact?: boolean;
  }
  let { compact = false }: Props = $props();
</script>

<span class="brand-lockup" class:brand-lockup--compact={compact}>
  <svg
    class="brand-mark"
    width="34"
    height="34"
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="pg-squircle-grad" x1="6" y1="2" x2="30" y2="34" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#2997FF" />
        <stop offset="52%" stop-color="#0071E3" />
        <stop offset="100%" stop-color="#0055B3" />
      </linearGradient>
      <linearGradient id="pg-rim-grad" x1="18" y1="2" x2="18" y2="34" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.38" />
        <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.06" />
      </linearGradient>
    </defs>

    <!-- Apple 连续曲率超椭圆（Squircle）底座 -->
    <path
      d="M18 2C28.6 2 34 7.4 34 18C34 28.6 28.6 34 18 34C7.4 34 2 28.6 2 18C2 7.4 7.4 2 18 2Z"
      fill="url(#pg-squircle-grad)"
    />
    <path
      d="M18 2.5C28.25 2.5 33.5 7.75 33.5 18C33.5 28.25 28.25 33.5 18 33.5C7.75 33.5 2.5 28.25 2.5 18C2.5 7.75 7.75 2.5 18 2.5Z"
      stroke="url(#pg-rim-grad)"
      stroke-width="1"
    />

    <!-- 3×3 精密监测节点矩阵 -->
    <g fill="#FFFFFF" fill-opacity="0.32">
      <circle cx="10.5" cy="10.5" r="1.25" />
      <circle cx="18" cy="10.5" r="1.25" />
      <circle cx="25.5" cy="10.5" r="1.25" />
      <circle cx="10.5" cy="18" r="1.25" />
      <circle cx="25.5" cy="18" r="1.25" />
      <circle cx="10.5" cy="25.5" r="1.25" />
      <circle cx="18" cy="25.5" r="1.25" />
      <circle cx="25.5" cy="25.5" r="1.25" />
    </g>

    <!-- 舆情脉冲波形主线 -->
    <path
      d="M7.5 18.5H12.2L15.4 11.2L19.6 24.4L22.6 16.2L24.5 18.5H28.5"
      stroke="#FFFFFF"
      stroke-width="2.15"
      stroke-linecap="round"
      stroke-linejoin="round"
    />

    <!-- 峰值焦点微光节点 -->
    <circle cx="15.4" cy="11.2" r="3.4" fill="#FFFFFF" fill-opacity="0.24" />
    <circle cx="15.4" cy="11.2" r="1.65" fill="#FFFFFF" />
  </svg>

  {#if !compact}
    <span class="brand-wordmark">
      <span class="brand-wordmark__en">PulseGrid</span>
      <span class="brand-wordmark__cn">舆枢 · 实时舆情洞察</span>
    </span>
  {/if}
</span>

<style>
  @layer components {
    .brand-lockup {
      display: inline-flex;
      align-items: center;
      gap: 0.65rem;
      min-inline-size: 0;
      user-select: none;
    }
    .brand-mark {
      flex-shrink: 0;
      filter: drop-shadow(0 1px 3px rgba(0, 113, 227, 0.16));
    }
    .brand-wordmark {
      display: grid;
      gap: 1px;
      min-inline-size: 0;
    }
    .brand-wordmark__en {
      font-size: 0.96875rem;
      font-weight: var(--fw-bold);
      letter-spacing: -0.024em;
      line-height: 1.15;
      color: var(--ink-1);
    }
    .brand-wordmark__cn {
      font-size: var(--fs-2xs);
      font-weight: var(--fw-medium);
      color: var(--ink-3);
      line-height: 1.2;
      white-space: nowrap;
    }
  }
</style>
