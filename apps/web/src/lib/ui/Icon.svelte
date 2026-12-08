<script lang="ts">
  /** 内联 SVG 图标集（1.5px 描边，无外部图标库；currentColor 继承文本色） */
  export type IconName =
    | 'pulse' | 'trend' | 'alert' | 'corpus' | 'ops' | 'search' | 'sun' | 'moon' | 'system' | 'close'
    | 'arrow-up' | 'arrow-down' | 'arrow-right' | 'external' | 'download' | 'lock' | 'unlock' | 'play' | 'pause'
    | 'command' | 'check' | 'chevron-down' | 'back' | 'copy' | 'refresh' | 'flask' | 'dot';

  let { name, size = 18, label }: { name: IconName; size?: number; label?: string } = $props();

  const paths: Record<IconName, string> = {
    pulse: 'M3 12h4l2.5-7 4 14 2.5-7H21',
    trend: 'M3 17l5-6 4 3 8-9M15 5h5v5',
    alert: 'M12 4l9 16H3L12 4zM12 10v4M12 17.2v.1',
    corpus: 'M5 4h10l4 4v12H5V4zM14 4v5h5M8 13h8M8 16.5h8',
    ops: 'M4 6h16M4 12h16M4 18h16M8 4v4M15 10v4M10 16v4',
    search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
    sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
    moon: 'M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z',
    system: 'M4 5h16v11H4V5zM9 20h6M12 16v4',
    close: 'M6 6l12 12M18 6L6 18',
    'arrow-up': 'M12 19V5M6 11l6-6 6 6',
    'arrow-down': 'M12 5v14M6 13l6 6 6-6',
    'arrow-right': 'M5 12h14M13 6l6 6-6 6',
    external: 'M14 4h6v6M20 4l-9 9M18 14v5H5V6h5',
    download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
    lock: 'M6 11h12v9H6v-9zM8.5 11V8a3.5 3.5 0 017 0v3',
    unlock: 'M6 11h12v9H6v-9zM8.5 11V8a3.5 3.5 0 016.7-1.4',
    play: 'M8 5l11 7-11 7V5z',
    pause: 'M8 5v14M16 5v14',
    command: 'M9 6a3 3 0 10-3 3h12a3 3 0 10-3-3v12a3 3 0 103-3H6a3 3 0 103 3V6z',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    'chevron-down': 'M6 9l6 6 6-6',
    back: 'M10 6l-6 6 6 6M4 12h16',
    copy: 'M9 9h11v11H9V9zM5 15V4h11',
    refresh: 'M20 12a8 8 0 11-2.3-5.7M20 4v5h-5',
    flask: 'M9 3h6M10 3v6L4.5 19a1.5 1.5 0 001.3 2.2h12.4a1.5 1.5 0 001.3-2.2L14 9V3M7.5 15h9',
    dot: 'M12 12m-3 0a3 3 0 106 0 3 3 0 10-6 0'
  };
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.5"
  stroke-linecap="round"
  stroke-linejoin="round"
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
  focusable="false"
>
  <path d={paths[name]} />
</svg>
