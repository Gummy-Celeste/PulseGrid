<script lang="ts">
  import { untrack } from 'svelte';
  import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force';
  import { scaleLinear, scaleSqrt } from 'd3-scale';
  import { theme } from '$lib/theme/theme.svelte';
  import { fmtCompact, fmtInt, SOURCE_IDS, sourcePlat, sourceShort } from '$lib/format';
  import { prefersReducedMotion } from '$lib/motion/springs';
  import type { ResonanceData } from '$lib/api/types';
  import { cssColor, platVar, setupCanvas } from './utils';

  interface Props {
    data: ResonanceData;
    maxTopics?: number;
    height?: number;
    selectedId?: string | null;
    onselect: (topicId: string) => void;
  }
  let { data, maxTopics = 28, height = 420, selectedId = null, onselect }: Props = $props();

  interface GNode extends SimulationNodeDatum {
    id: string;
    kind: 'platform' | 'topic';
    r: number;
    label: string;
    weight: number;
    sentiment: number;
    plat: number;
  }
  type GLink = SimulationLinkDatum<GNode> & { w: number; plat: number };

  let width = $state(640);
  let canvas: HTMLCanvasElement | undefined = $state();
  let nodeCount = $state(0);
  let nodes: GNode[] = [];
  let links: GLink[] = [];
  let sim: Simulation<GNode, GLink> | null = null;
  let hoverNode = $state<GNode | null>(null);
  let tip = $state<{ x: number; y: number; node: GNode } | null>(null);
  let raf = 0;

  function build() {
    sim?.stop();
    const topics = data.clusters.slice(0, maxTopics);
    const topicIds = new Set(topics.map((t) => t.id));
    const perPlatformItems = new Map<string, number>();
    for (const c of data.matrix) if (topicIds.has(c.topic_id)) perPlatformItems.set(c.source_id, (perPlatformItems.get(c.source_id) ?? 0) + c.item_count);

    const rPlat = scaleSqrt().domain([0, Math.max(1, ...perPlatformItems.values())]).range([10, 24]);
    const rTopic = scaleSqrt().domain([0, Math.max(1, ...topics.map((t) => t.heat_total))]).range([4, 16]);

    const cx = width / 2;
    const cy = height / 2;
    const ringR = Math.min(width, height) / 2 - 38;
    const platforms = SOURCE_IDS.filter((s) => perPlatformItems.has(s));

    nodes = [
      ...platforms.map((s, i) => {
        const ang = (i / Math.max(1, platforms.length)) * Math.PI * 2 - Math.PI / 2;
        return {
          id: `p:${s}`,
          kind: 'platform' as const,
          r: rPlat(perPlatformItems.get(s) ?? 0),
          label: sourceShort(s),
          weight: perPlatformItems.get(s) ?? 0,
          sentiment: 0,
          plat: sourcePlat(s),
          x: cx + Math.cos(ang) * ringR,
          y: cy + Math.sin(ang) * ringR,
          fx: cx + Math.cos(ang) * ringR,
          fy: cy + Math.sin(ang) * ringR
        };
      }),
      ...topics.map((t, i) => ({
        id: `t:${t.id}`,
        kind: 'topic' as const,
        r: rTopic(t.heat_total),
        label: t.label,
        weight: t.heat_total,
        sentiment: t.sentiment_avg,
        plat: 0,
        x: cx + Math.cos(i) * 20,
        y: cy + Math.sin(i) * 20
      }))
    ];
    nodeCount = nodes.length;
    const nodeIds = new Set(nodes.map((n) => n.id));
    links = data.matrix
      .filter((c) => topicIds.has(c.topic_id) && nodeIds.has(`p:${c.source_id}`))
      .map((c) => ({ source: `t:${c.topic_id}`, target: `p:${c.source_id}`, w: c.item_count, plat: sourcePlat(c.source_id) }));

    sim = forceSimulation<GNode>(nodes)
      .force('link', forceLink<GNode, GLink>(links).id((n) => n.id).distance(ringR * 0.55).strength(0.25))
      .force('charge', forceManyBody<GNode>().strength((n) => (n.kind === 'platform' ? 0 : -42)))
      .force('collide', forceCollide<GNode>().radius((n) => n.r + 3))
      .force('x', forceX<GNode>(cx).strength(0.045))
      .force('y', forceY<GNode>(cy).strength(0.045))
      .alphaDecay(0.045)
      .stop();

    if (prefersReducedMotion()) {
      // 减少动效：同步迭代到稳定，仅绘制最终静态布局
      for (let i = 0; i < 260; i++) sim.tick();
      draw();
    } else {
      cancelAnimationFrame(raf);
      const step = () => {
        if (!sim) return;
        sim.tick();
        draw();
        if (sim.alpha() > 0.02) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }
  }

  function draw() {
    if (!canvas) return;
    const ctx = setupCanvas(canvas, width, height);
    if (!ctx) return;
    const ink = cssColor('--ink-1', canvas);
    const ink3 = cssColor('--ink-3', canvas);
    const surface = cssColor('--surface-0', canvas);
    const up = cssColor('--signal-up', canvas);
    const down = cssColor('--signal-down', canvas);
    const accent = cssColor('--accent', canvas);
    const wScale = scaleLinear().domain([1, Math.max(2, ...links.map((l) => l.w))]).range([0.8, 3.4]);

    for (const l of links) {
      const s = l.source as GNode;
      const t = l.target as GNode;
      if (s.x === undefined || t.x === undefined || s.y === undefined || t.y === undefined) continue;
      const active = hoverNode && (hoverNode.id === s.id || hoverNode.id === t.id);
      ctx.globalAlpha = hoverNode ? (active ? 0.9 : 0.08) : 0.38;
      ctx.strokeStyle = cssColor(platVar(l.plat), canvas);
      ctx.lineWidth = wScale(l.w);
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    for (const n of nodes) {
      if (n.x === undefined || n.y === undefined) continue;
      const dim = hoverNode && hoverNode.id !== n.id && !links.some((l) => ((l.source as GNode).id === hoverNode?.id && (l.target as GNode).id === n.id) || ((l.target as GNode).id === hoverNode?.id && (l.source as GNode).id === n.id));
      ctx.globalAlpha = dim ? 0.25 : 1;
      if (n.kind === 'platform') {
        ctx.fillStyle = cssColor(platVar(n.plat), canvas);
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = '600 10px ' + cssColor('--font-sans', canvas);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (n.r >= 14) ctx.fillText(n.label.slice(0, 3), n.x, n.y + 0.5);
        else {
          ctx.fillStyle = ink;
          ctx.fillText(n.label, n.x, n.y + n.r + 10);
        }
      } else {
        const color = n.sentiment <= -0.14 ? down : n.sentiment >= 0.14 ? up : ink3;
        ctx.fillStyle = surface;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = n.id === `t:${selectedId}` ? accent : color;
        ctx.stroke();
        if (n.id === `t:${selectedId}`) {
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r + 4, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  function nodeAt(e: MouseEvent): GNode | null {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    let best: GNode | null = null;
    let bestD = Infinity;
    for (const n of nodes) {
      if (n.x === undefined || n.y === undefined) continue;
      const d = Math.hypot(n.x - px, n.y - py);
      if (d <= n.r + 6 && d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  }

  $effect(() => {
    void data;
    void width;
    void height;
    void maxTopics;
    untrack(build);
    return () => {
      cancelAnimationFrame(raf);
      sim?.stop();
    };
  });

  $effect(() => {
    void hoverNode;
    void selectedId;
    void theme.resolved;
    requestAnimationFrame(draw);
  });
</script>

<div class="force" bind:clientWidth={width} style:block-size="{height}px">
  <canvas
    bind:this={canvas}
    style:inline-size="{width}px"
    style:block-size="{height}px"
    aria-label="话题聚类力导向图：{nodeCount} 个节点"
    style:cursor={hoverNode?.kind === 'topic' ? 'pointer' : 'default'}
    onpointermove={(e) => {
      hoverNode = nodeAt(e);
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      tip = hoverNode ? { x: e.clientX - rect.left, y: e.clientY - rect.top, node: hoverNode } : null;
    }}
    onpointerleave={() => {
      hoverNode = null;
      tip = null;
    }}
    onclick={(e) => {
      const n = nodeAt(e);
      if (n?.kind === 'topic') onselect(n.id.slice(2));
    }}
  ></canvas>
  {#if tip}
    <div class="tip" style:inset-inline-start="{Math.min(tip.x + 14, Math.max(8, width - 200))}px" style:inset-block-start="{Math.min(tip.y + 14, height - 70)}px" role="status">
      <p class="tip__title">{tip.node.label}</p>
      <p class="text-2">
        {#if tip.node.kind === 'platform'}{fmtInt(tip.node.weight)} 篇参与聚类的报道{:else}累计热度 {fmtCompact(tip.node.weight)} · 情感 {tip.node.sentiment >= 0 ? '+' : '−'}{Math.abs(tip.node.sentiment).toFixed(2)}{/if}
      </p>
    </div>
  {/if}
</div>

<style>
  @layer components {
    .force { position: relative; min-inline-size: 0; }
    canvas { display: block; }
    .tip {
      position: absolute;
      inline-size: 12rem;
      padding: var(--sp-2) var(--sp-3);
      background: var(--surface-0);
      border-radius: var(--radius-2);
      box-shadow: var(--elev-float);
      font-size: var(--fs-xs);
      pointer-events: none;
    }
    .tip__title { font-weight: var(--fw-semibold); overflow-wrap: anywhere; }
  }
</style>
