/**
 * 主题状态（Svelte 5 Runes）。
 * · mode：用户选择 'light' | 'dark' | 'system'，持久化于 localStorage('pg-theme')
 * · resolved：解析后的实际主题
 * · 切换使用 View Transitions API 做整页交叉淡化；不支持 / reduced-motion 时降级到 .theme-animating 的颜色插值
 */
export type ThemeMode = 'light' | 'dark' | 'system';
const STORAGE_KEY = 'pg-theme';

function readStored(): ThemeMode {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

class ThemeStore {
  mode = $state<ThemeMode>('system');
  systemDark = $state(false);
  resolved = $derived<'light' | 'dark'>(this.mode === 'system' ? (this.systemDark ? 'dark' : 'light') : this.mode);

  /** 在根布局的 $effect 中调用一次；返回清理函数 */
  init(): () => void {
    this.mode = readStored();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    this.systemDark = mq.matches;
    const onChange = (e: MediaQueryListEvent) => (this.systemDark = e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }

  set(next: ThemeMode): void {
    const apply = () => {
      this.mode = next;
      const root = document.documentElement;
      if (next === 'system') {
        delete root.dataset.theme;
      } else {
        root.dataset.theme = next;
      }
      try {
        if (next === 'system') localStorage.removeItem(STORAGE_KEY);
        else localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* 隐私模式下忽略 */
      }
    };

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return apply();

    if (typeof document.startViewTransition === 'function') {
      document.startViewTransition(apply);
    } else {
      const root = document.documentElement;
      root.classList.add('theme-animating');
      apply();
      window.setTimeout(() => root.classList.remove('theme-animating'), 400);
    }
  }

  toggle(): void {
    this.set(this.resolved === 'dark' ? 'light' : 'dark');
  }
}

export const theme = new ThemeStore();
