/**
 * SSE 实时信号客户端（单例）。
 *  · 仅接收“信号”（heat_update / alert / crawl_run），不接收数据体 → 由各模块决定何时、如何合入视图
 *  · 首屏核心 JSON 数据完成加载后再延迟连接，绝不与首屏 API 争抢连接或阻塞渲染
 *  · 具备指数退避重连与后台标签页自动休眠机制，防止弱网下高频重连拖死移动端/浏览器连接池
 */
import { API_BASE, CONFIGURED_API_BASE, invalidateCache } from './client';
import type { SseSignal } from './types';

type Handler<T extends SseSignal['type']> = (e: Extract<SseSignal, { type: T }>) => void;
type AnyHandler = (e: SseSignal) => void;

class StreamStore {
  status = $state<'idle' | 'connecting' | 'live' | 'reconnecting'>('idle');
  lastEventAt = $state<number | null>(null);
  eventCount = $state(0);

  #es: EventSource | null = null;
  #handlers = new Map<string, Set<AnyHandler>>();
  #lifecycleBound = false;
  #active = false;
  #failCount = 0;
  #retryTimer: ReturnType<typeof setTimeout> | null = null;

  start(): void {
    if (typeof EventSource === 'undefined') return;
    this.#active = true;
    this.#bindLifecycle();
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (this.#es || this.#retryTimer) return;
    this.#connect();
  }

  #bindLifecycle(): void {
    if (this.#lifecycleBound || typeof window === 'undefined') return;
    this.#lifecycleBound = true;
    window.addEventListener('pagehide', () => this.stop());
    window.addEventListener('beforeunload', () => this.stop());
    document.addEventListener('visibilitychange', () => {
      if (!this.#active) return;
      if (document.visibilityState === 'hidden') {
        this.#closeSocket();
      } else if (!this.#es && !this.#retryTimer) {
        this.#failCount = 0;
        this.#connect();
      }
    });
  }

  #pickBase(): string {
    if (API_BASE === '' && CONFIGURED_API_BASE && this.#failCount % 2 === 1) {
      return CONFIGURED_API_BASE;
    }
    return API_BASE;
  }

  #connect(): void {
    if (!this.#active || this.#es || typeof EventSource === 'undefined') return;
    this.status = this.#failCount > 0 ? 'reconnecting' : 'connecting';
    const base = this.#pickBase();
    let es: EventSource;
    try {
      es = new EventSource(`${base}/api/stream`);
    } catch {
      this.status = 'idle';
      return;
    }
    this.#es = es;

    es.onopen = () => {
      this.#failCount = 0;
      this.status = 'live';
    };

    es.onerror = () => {
      // 主动关闭底层 EventSource，改由可控退避定时器重连，杜绝弱网下浏览器失控重连阻塞页面
      this.#closeSocket();
      if (!this.#active) return;
      this.#failCount++;
      if (this.#failCount > 6) {
        this.status = 'idle';
        return;
      }
      this.status = 'reconnecting';
      const delayMs = Math.min(30_000, 4_000 * Math.pow(1.6, this.#failCount - 1));
      this.#retryTimer = setTimeout(() => {
        this.#retryTimer = null;
        if (this.#active && (typeof document === 'undefined' || document.visibilityState !== 'hidden')) {
          this.#connect();
        }
      }, delayMs);
    };

    for (const type of ['hello', 'heat_update', 'alert', 'crawl_run', 'ping'] as const) {
      es.addEventListener(type, (ev) => {
        let payload: SseSignal;
        try {
          payload = JSON.parse((ev as MessageEvent<string>).data) as SseSignal;
        } catch {
          return;
        }
        this.#failCount = 0;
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

  #closeSocket(): void {
    if (this.#retryTimer) {
      clearTimeout(this.#retryTimer);
      this.#retryTimer = null;
    }
    this.#es?.close();
    this.#es = null;
  }

  stop(): void {
    this.#active = false;
    this.#failCount = 0;
    this.#closeSocket();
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
