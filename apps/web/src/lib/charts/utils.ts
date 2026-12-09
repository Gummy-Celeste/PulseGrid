/** Canvas / SVG 混合图表引擎的共用工具（仅依赖 d3 的纯数学模块，不使用任何默认图表皮肤）。 */

/** 读取 CSS 自定义属性的计算值（oklch 等现代色彩可直接用于 Canvas 2D） */
export function cssColor(name: string, el: Element = document.documentElement): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || '#888';
}

/** 为 Canvas 设置高 DPI 后备缓冲，返回已缩放的 2D 上下文（逻辑坐标 = CSS 像素） */
export function setupCanvas(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

/** 平台序号 → CSS 变量名 */
export const platVar = (plat: number) => `--plat-${Math.min(9, Math.max(1, plat))}`;

export const sevVar = (sev: string) => (sev === 'P1' ? '--sev-p1' : sev === 'P2' ? '--sev-p2' : '--sev-p3');

/** 在 [lo, hi] 内取整刻度，保证 y 轴“漂亮”上界 */
export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return nice * exp;
}
