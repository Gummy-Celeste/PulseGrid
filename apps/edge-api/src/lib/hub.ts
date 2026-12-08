/**
 * 进程内唤醒中枢：同一 isolate 内的 SSE 连接可在 Ingestion 完成瞬间被唤醒（无需等待下一次 KV 轮询）。
 * 跨 isolate 的一致性由 KV 事件环 + 轮询保证；启用 Durable Objects 后可由 DO 统一扇出。
 */
const waiters = new Set<() => void>();

export function wakeAll(): void {
  for (const w of [...waiters]) w();
}

/** 等待至多 ms 毫秒；被 wakeAll() 或 signal.abort 提前唤醒。返回是否被提前唤醒。 */
export function waitForWake(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (woken: boolean) => {
      clearTimeout(timer);
      waiters.delete(onWake);
      signal?.removeEventListener('abort', onAbort);
      resolve(woken);
    };
    const onWake = () => done(true);
    const onAbort = () => done(true);
    const timer = setTimeout(() => done(false), ms);
    waiters.add(onWake);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
