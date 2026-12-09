/**
 * 弹簧物理参数（供 svelte/motion 的 Spring 使用）。
 * stiffness 越大越“紧”，damping 越大越“稳”。三档覆盖全部场景，禁止在组件里散落魔法数字。
 *
 *   snappy  —— 筛选指示器滑块、开关：快速到位，几乎无过冲
 *   smooth  —— 数值滚动（KPI / 热度）、抽屉拖拽回弹：柔和
 *   gentle  —— 大面积位移（图表轴缩放）：舒缓
 *
 * 用法（Phase 3）：
 *   import { Spring } from 'svelte/motion';
 *   const x = new Spring(0, SPRING.snappy);
 */
export const SPRING = {
  snappy: { stiffness: 0.32, damping: 0.78 },
  smooth: { stiffness: 0.18, damping: 0.86 },
  gentle: { stiffness: 0.1, damping: 0.9 }
} as const;

/** FLIP（svelte/animate）统一时长与缓动：榜单重排 */
export const FLIP = {
  duration: 320,
  easing: 'cubic-bezier(0.2, 0, 0, 1)'
} as const;

/** 与 CSS 令牌对应的毫秒值，WAAPI 使用 */
export const DUR = { instant: 90, fast: 140, base: 220, slow: 360 } as const;
export const EASE = {
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  emphasized: 'cubic-bezier(0.05, 0.7, 0.1, 1)',
  exit: 'cubic-bezier(0.3, 0, 0.8, 0.15)'
} as const;

/** 运行时读取用户的减少动效偏好；JS 动效在为 true 时必须直接跳到终态 */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
