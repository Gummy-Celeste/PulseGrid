/**
 * SSE 实时信号客户端（单例）。
 *  · 仅接收“信号”（heat_update / alert / crawl_run），不接收数据体 → 由各模块决定何时、如何合入视图
 *  · 页面卸载或 HMR 热更新时主动关闭底层连接，严防半开长连接占用浏览器同源连接池
 */
import { API_BASE, invalidateCache } from './client';
import type { SseSignal } from './types';

type Handler<T extends SseSignal['type']> = (e: Extract<SseSignal, { type: T }>) => void;
type AnyHandler = (e: SseSignal) => void;

class StreamStore {
  status = $state<'idle' | 'connecting' | 'live' | 'reconnecting'>('idle');
  lastEventAt = $state<number | null>(null);
  eventCount = $state(0);

  #es: EventSource | null = null;
  #handlers = new Map<string, Set<AnyHandler>>();
  #unloadBound = false;

  start(): void {
    if (this.#es || typeof EventSource === 'undefined') return;
    this.status = 'connecting';
    let es: EventSource;
    try {
      es = new EventSource(`${API_BASE}/api/stream`);
    } catch {
      this.status = 'idle';
      return;
    }
    this.#es = es;

    if (!this.#unloadBound && typeof window !== 'undefined') {
      this.#unloadBound = true;
      window.addEventListener('pagehide', () => this.stop());
      window.addEventListener('beforeunload', () => this.stop());
    }

    es.onopen = () => {
      this.status = 'live';
    };
    es.onerror = () => {
      this.status = es.readyState === EventSource.CLOSED ? 'idle' : 'reconnecting';
    };

    for (const type of ['hello', 'heat_update', 'alert', 'crawl_run', 'ping'] as const) {
      es.addEventListener(type, (ev) => {
        let payload: SseSignal;
        try {
          payload = JSON.parse((ev as MessageEvent<string>).data) as SseSignal;
        } catch {
          return;
        }
        this.status = 'live';
        this.lastEventAt = Date.now();
        if (type !== 'ping' && type !== 'hello') {
          this.eventCount++;
          invalidateCache();
        }
        for (const h of this.#handlers.get(type) ?? []) h(payload);
      });
    }
  }

  stop(): void {
    this.#es?.close();
    this.#es = null;
    this.status = 'idle';
  }

  /** 订阅某类信号，返回取消订阅函数（用于 $effect 清理） */
  on<T extends SseSignal['type']>(type: T, handler: Handler<T>): () => void {
    let set = this.#handlers.get(type);
    if (!set) this.#handlers.set(type, (set = new Set()));
    set.add(handler as AnyHandler);
    return () => set.delete(handler as AnyHandler);
  }
}

export const stream = new StreamStore();

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    stream.stop();
  });
}
