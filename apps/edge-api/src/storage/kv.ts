import type { SseEvent } from '@pulsegrid/shared-types';
import { wakeAll } from '../lib/hub';
import type { Env } from '../types';

/**
 * KV 缓存层
 * ─────────────────────────────────────────────────────────────────────────
 * 失效策略：epoch 版本戳。每次 Ingestion 写入成功后 bump epoch（同时携带 SSE 事件环，见下），
 * 缓存条目记录写入时的 epoch；读取时若 epoch 不一致即视为过期 → 无需按前缀删除（KV 不支持）。
 *
 * 分层：
 *   L1 isolate 内存（≤ 2s，吸收突发并发，目标 <5ms）
 *   L2 KV（epoch + 软 TTL；命中 <50ms 边缘读取）
 *
 * Free Tier 预算（KV：100k 读 / 1k 写 每日）：
 *   · 每次请求最多 2 次 KV 读（epoch + 条目），L1 命中则 0 次
 *   · 写仅发生在 “epoch 变化后的首次 miss” 与 Ingestion 的 1 次 state 写
 */

interface CacheEntry<T> {
  v: T;
  at: number;
  epoch: number;
}

interface StreamState {
  epoch: number;
  seq: number;
  events: (SseEvent & { id: number })[];
}

const STATE_KEY = 'stream:state';
const RING_SIZE = 50;
const L1_TTL_MS = 2000;

const l1 = new Map<string, { at: number; epoch: number; v: unknown }>();
let l1Epoch: { at: number; epoch: number } | null = null;

export async function readState(env: Env): Promise<StreamState> {
  const s = await env.CACHE.get<StreamState>(STATE_KEY, 'json');
  return s ?? { epoch: 0, seq: 0, events: [] };
}

async function readEpoch(env: Env): Promise<number> {
  const now = Date.now();
  if (l1Epoch && now - l1Epoch.at < L1_TTL_MS) return l1Epoch.epoch;
  const epoch = (await readState(env)).epoch;
  l1Epoch = { at: now, epoch };
  return epoch;
}

export interface CacheResult<T> {
  value: T;
  state: 'HIT' | 'MISS';
}

/**
 * 读穿缓存。ttlSeconds 为软 TTL（epoch 未变化时的最大有效期）。
 * 任何 KV 异常都降级为直接回源，缓存层绝不让请求失败。
 */
export async function cached<T>(env: Env, key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<CacheResult<T>> {
  const now = Date.now();
  let epoch = 0;
  try {
    const mem = l1.get(key);
    if (mem && now - mem.at < L1_TTL_MS && l1Epoch && mem.epoch === l1Epoch.epoch) {
      return { value: mem.v as T, state: 'HIT' };
    }

    const [e, entry] = await Promise.all([readEpoch(env), env.CACHE.get<CacheEntry<T>>(`c:${key}`, 'json')]);
    epoch = e;
    if (entry && entry.epoch === epoch && now - entry.at < ttlSeconds * 1000) {
      l1.set(key, { at: now, epoch, v: entry.v });
      return { value: entry.v, state: 'HIT' };
    }
  } catch {
    // KV 不可用：直接回源
    return { value: await loader(), state: 'MISS' };
  }

  const value = await loader();
  l1.set(key, { at: now, epoch, v: value });
  const fresh: CacheEntry<T> = { v: value, at: now, epoch };
  // KV 最小 expirationTtl 为 60s
  await env.CACHE.put(`c:${key}`, JSON.stringify(fresh), { expirationTtl: Math.max(60, ttlSeconds * 4) }).catch(() => undefined);
  return { value, state: 'MISS' };
}

/**
 * Ingestion / 管理写操作后调用：bump epoch 并追加 SSE 事件（单次 KV 写）。
 * 返回新的 state。并发写入存在“读-改-写”竞争，单爬虫顺序推送场景下可接受；
 * 多写者场景应启用 FEATURE_DURABLE_OBJECTS（由 DO 串行化）。
 */
export async function bumpEpoch(env: Env, events: SseEvent[] = []): Promise<StreamState> {
  const prev = await readState(env);
  let seq = prev.seq;
  const stamped = events.map((e) => ({ ...e, id: ++seq }));
  const next: StreamState = {
    epoch: Math.max(Date.now(), prev.epoch + 1),
    seq,
    events: [...prev.events, ...stamped].slice(-RING_SIZE)
  };
  await env.CACHE.put(STATE_KEY, JSON.stringify(next));
  l1.clear();
  l1Epoch = { at: Date.now(), epoch: next.epoch };
  wakeAll();
  return next;
}

/** 管理员“清空缓存”：仅 bump epoch，不产生事件 */
export async function purgeCache(env: Env): Promise<number> {
  return (await bumpEpoch(env)).epoch;
}

/** 仅测试使用：清空进程内 L1 */
export function _resetL1(): void {
  l1.clear();
  l1Epoch = null;
}
