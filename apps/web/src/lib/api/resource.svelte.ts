import { ApiRequestError } from '$lib/api/client';

/**
 * 轻量异步资源状态机（Svelte 5 Runes）。
 *  · 切换参数时旧数据保持显示（stale-while-revalidate），只有“首次无数据”才展示骨架 → 杜绝闪烁与布局抖动
 *  · 内置竞态保护：只采纳最新一次请求的结果
 */
export class Resource<T> {
  data = $state<T | null>(null);
  loading = $state(false);
  error = $state<string | null>(null);
  #seq = 0;
  #loader: () => Promise<T>;

  constructor(loader: () => Promise<T>) {
    this.#loader = loader;
  }

  setLoader(loader: () => Promise<T>): void {
    this.#loader = loader;
  }

  async load(): Promise<T | null> {
    const seq = ++this.#seq;
    this.loading = true;
    this.error = null;
    try {
      const result = await this.#loader();
      if (seq === this.#seq) this.data = result;
      return result;
    } catch (e) {
      if (seq === this.#seq) {
        this.error = e instanceof ApiRequestError ? e.message : e instanceof Error ? e.message : '加载失败';
      }
      return null;
    } finally {
      if (seq === this.#seq) this.loading = false;
    }
  }
}
