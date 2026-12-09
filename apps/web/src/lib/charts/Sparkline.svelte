<script lang="ts">
  import { scaleLinear } from 'd3-scale';
  import { area, curveMonotoneX, line } from 'd3-shape';
  import { theme } from '$lib/theme/theme.svelte';
  import { cssColor, setupCanvas } from './utils';

  interface Props {
    values: number[];
    width?: number;
    height?: number;
    /** 末端是否以异常色标记（存在活跃告警） */
    anomaly?: boolean;
    label?: string;
  }
  let { values, width = 96, height = 28, anomaly = false, label = '热度走势' }: Props = $props();

  let canvas: HTMLCanvasElement | undefined = $state();

  function draw() {
    if (!canvas) return;
    const ctx = setupCanvas(canvas, width, height);
    if (!ctx) return;
    const pad = 4;
    const stroke = cssColor('--chart-line', canvas);
    const areaTint = cssColor('--chart-area', canvas);
    const track = cssColor('--line-1', canvas);
    const accent = cssColor('--chart-anomaly', canvas);
    const activeColor = anomaly ? accent : stroke;

    if (values.length < 2) {
      // 单采样点或新入榜条目：绘制极浅水平导轨 + 居中呼吸焦点圆点（告别生硬断线感）
      const midY = Math.round(height / 2) + 0.5;
      ctx.strokeStyle = track;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, midY);
      ctx.lineTo(width - pad, midY);
      ctx.stroke();

      if (values.length === 1) {
        const cx = Math.round(width / 2);
        ctx.save();
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = activeColor;
        ctx.beginPath();
        ctx.arc(cx, midY, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = activeColor;
        ctx.beginPath();
        ctx.arc(cx, midY, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }

    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const x = scaleLinear()
      .domain([0, values.length - 1])
      .range([pad, width - pad - 2]);
    const y = scaleLinear()
      .domain([lo === hi ? lo - 1 : lo, lo === hi ? hi + 1 : hi])
      .range([height - pad, pad]);

    const grad = ctx.createLinearGradient(0, pad, 0, height - pad);
    grad.addColorStop(0, areaTint);
    grad.addColorStop(1, 'rgba(0, 113, 227, 0)');

    const areaGen = area<number>()
      .x((_, i) => x(i))
      .y0(height - pad)
      .y1((d) => y(d))
      .curve(curveMonotoneX)
      .context(ctx);
    ctx.beginPath();
    areaGen(values);
    ctx.fillStyle = grad;
    ctx.fill();

    const lineGen = line<number>()
      .x((_, i) => x(i))
      .y((d) => y(d))
      .curve(curveMonotoneX)
      .context(ctx);
    ctx.beginPath();
    lineGen(values);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.45;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    const lastX = x(values.length - 1);
    const lastY = y(values[values.length - 1] ?? lo);
    ctx.fillStyle = activeColor;
    ctx.beginPath();
    ctx.arc(lastX, lastY, anomaly ? 3 : 2.1, 0, Math.PI * 2);
    ctx.fill();
  }

  $effect(() => {
    void values;
    void anomaly;
    void width;
    void height;
    void theme.resolved;
    requestAnimationFrame(draw);
  });
</script>

<canvas bind:this={canvas} style:inline-size="{width}px" style:block-size="{height}px" aria-label="{label}：{values.length} 个采样点"></canvas>

<style>
  @layer components {
    canvas {
      display: block;
    }
  }
</style>
