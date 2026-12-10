import { Hono } from 'hono';
import type { SseEvent } from '@pulsegrid/shared-types';
import { waitForWake } from '../lib/hub';
import { readState } from '../storage/kv';
import type { AppEnv } from '../types';

export const stream = new Hono<AppEnv>();

const encoder = new TextEncoder();

function formatSseFrame(event: SseEvent, id?: number): Uint8Array {
  const lines: string[] = [];
  if (id !== undefined) lines.push(`id: ${id}`);
  lines.push(`event: ${event.type}`);
  lines.push(`data: ${JSON.stringify(event)}`);
  return encoder.encode(`${lines.join('\n')}\n\n`);
}

/**
 * GET /api/stream — Server-Sent Events 实时信号流
 * ─────────────────────────────────────────────────────────────────────────
 * 设计要点：
 *  · 只推送轻量信号（heat_update / alert / crawl_run / ping），不推大数据体，遵循非侵入式交互红线。
 *  · 支持 Last-Event-ID 请求头或 ?last_event_id= 查询串断线补发（基于 KV 50 条环形缓冲）。
 *  · 同 isolate 写入由 waitForWake 零延迟唤醒；跨 isolate 写入由轻量轮询（默认 4s）发现。
 *  · 支持 ?once=1（握手+补发后立即关闭）与 ?max_events=N（收到 N 条增量事件后关闭），便于单测与压测。
 */
stream.get('/', async (c) => {
  const once = c.req.query('once') === '1' || c.req.query('once') === 'true';
  const maxEventsRaw = Number(c.req.query('max_events') ?? '0');
  const maxEvents = Number.isFinite(maxEventsRaw) && maxEventsRaw > 0 ? Math.floor(maxEventsRaw) : 0;

  const lastIdHeader = c.req.header('last-event-id') ?? c.req.query('last_event_id');
  const requestedLastId = lastIdHeader && /^\d+$/.test(lastIdHeader) ? Number(lastIdHeader) : null;

  const heartbeatMs = Math.max(2000, Number(c.env.SSE_HEARTBEAT_SECONDS || '20') * 1000);
  const pollMs = Math.max(1000, Number(c.env.SSE_POLL_SECONDS || '10') * 1000);
  const maxLifetimeMs = Math.max(5000, Number(c.env.SSE_MAX_LIFETIME_SECONDS || '180') * 1000);

  const clientId = crypto.randomUUID().slice(0, 12);
  const abortSignal = c.req.raw.signal;
  const initialState = await readState(c.env);

  let cursorSeq = requestedLastId !== null ? requestedLastId : initialState.seq;
  let emittedCount = 0;
  let closed = false;

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const safeEnqueue = (chunk: Uint8Array): boolean => {
        if (closed || abortSignal.aborted) return false;
        try {
          controller.enqueue(chunk);
          return true;
        } catch {
          closed = true;
          return false;
        }
      };

      const finish = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          /* 已关闭 */
        }
      };

      // 1) 重连间隔建议 + hello 握手帧
      safeEnqueue(encoder.encode('retry: 6000\n\n'));
      safeEnqueue(
        formatSseFrame({
          type: 'hello',
          server_time: new Date().toISOString(),
          client_id: clientId
        })
      );

      // 2) 若携带 Last-Event-ID，立即补发环形缓冲中的遗漏事件
      if (requestedLastId !== null) {
        for (const ev of initialState.events) {
          if (ev.id > cursorSeq) {
            const { id, ...payload } = ev;
            if (!safeEnqueue(formatSseFrame(payload, id))) return finish();
            cursorSeq = id;
            emittedCount++;
            if (maxEvents > 0 && emittedCount >= maxEvents) return finish();
          }
        }
      }

      if (once) return finish();

      // 3) 长连接循环：同进程唤醒 + KV 轮询 + 定时心跳（严格限制单连接 KV 子请求次数 ≤ 35，规避 Free Tier 50 次上限）
      const deadline = Date.now() + maxLifetimeMs;
      let lastPingAt = Date.now();
      let pollCount = 0;
      const maxPolls = 35;

      while (!closed && !abortSignal.aborted && Date.now() < deadline && pollCount < maxPolls) {
        const now = Date.now();
        const untilPing = Math.max(200, heartbeatMs - (now - lastPingAt));
        const waitMs = Math.min(pollMs, untilPing, Math.max(200, deadline - now));

        await waitForWake(waitMs, abortSignal);
        if (closed || abortSignal.aborted) break;

        try {
          pollCount++;
          const st = await readState(c.env);
          if (st.seq > cursorSeq) {
            for (const ev of st.events) {
              if (ev.id > cursorSeq) {
                const { id, ...payload } = ev;
                if (!safeEnqueue(formatSseFrame(payload, id))) return finish();
                cursorSeq = id;
                emittedCount++;
                lastPingAt = Date.now();
                if (maxEvents > 0 && emittedCount >= maxEvents) return finish();
              }
            }
          }
        } catch {
          /* KV 瞬时抖动忽略，等待下一轮 */
        }

        if (Date.now() - lastPingAt >= heartbeatMs) {
          if (!safeEnqueue(formatSseFrame({ type: 'ping', at: new Date().toISOString() }))) break;
          lastPingAt = Date.now();
        }
      }

      finish();
    },
    cancel() {
      closed = true;
    }
  });

  // 注意：严禁在此手动添加 `connection: keep-alive` —— HTTP/2 & HTTP/3 (RFC 9113 §8.2.2) 严禁出现 Connection 头，
  // 否则 Safari / WebKit 及严格 HTTP/2 客户端会直接抛出 ERR_HTTP2_PROTOCOL_ERROR 并中断同源并发 API 请求。
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no'
    }
  });
});
