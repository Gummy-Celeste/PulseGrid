import type { ApiMeta } from './types';

function normalizeApiBase(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (!trimmed) return import.meta.env.DEV ? '' : 'http://127.0.0.1:8787';
  const cleaned = trimmed.replace(/\/+$/, '').replace(/\/api$/i, '');
  if (/^(https?:\/\/|\/)/i.test(cleaned)) return cleaned;
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleaned);
  return `${isLocal ? 'http' : 'https'}://${cleaned}`;
}

export const CONFIGURED_API_BASE: string = normalizeApiBase(import.meta.env.VITE_API_BASE as string | undefined);

/**
 * 国内直连加速与高可用多路策略：
 *  · 当用户通过已挂载 `/api/*` 边缘路由的同源主域名（gummy.dpdns.org / www.gummy.dpdns.org）访问时，
 *    优先走同源相对路径 `""`，直接复用加载页面时已成功建立的同一条 HTTP/2 / HTTP/3 TLS 连接，
 *    规避跨子域二次 DNS 解析与国内网络新建 TLS 握手命中慢速 Anycast 节点的超时风险，同时省去 CORS 预检；
 *  · 若同源路径因任何原因不可用或返回非 JSON，自动无缝回退至独立 API 子域 `https://api.gummy.dpdns.org`；
 *  · 在 `.pages.dev` 预览域下则直接请求 `CONFIGURED_API_BASE`（`https://api.gummy.dpdns.org`）。
 */
function isSameOriginApiHost(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname.toLowerCase();
  return h === 'gummy.dpdns.org' || h === 'www.gummy.dpdns.org';
}

export const API_BASE: string = isSameOriginApiHost() ? '' : CONFIGURED_API_BASE;

let preferredBase: string | null = null;

function candidateBases(): string[] {
  if (API_BASE === '' && CONFIGURED_API_BASE && CONFIGURED_API_BASE !== '') {
    if (preferredBase === CONFIGURED_API_BASE) return [CONFIGURED_API_BASE, ''];
    return ['', CONFIGURED_API_BASE];
  }
  return [API_BASE];
}

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

export interface Envelope<T> {
  data: T;
  meta: ApiMeta;
}

interface CacheEntry {
  at: number;
  value: Envelope<unknown>;
}

/**
 * 双层客户端缓存（内存 Map + sessionStorage 持久化 SWR）：
 *  · 同 URL 在 ttl 内直接返回内存副本 → 切换模块 / 筛选零延迟（< 5ms，零骨架屏闪烁）
 *  · 页面刷新（F5）时可从 sessionStorage 即时水合上次快照，同时后台静默回源刷新
 *  · 瞬时网络抖动或本地代理端口波动（500/502/503/504）自动快速重试，避免偶发报错中断阅读
 */
const LEGACY_STORAGE_PREFIX = 'pg.swr.v1:';
const STORAGE_PREFIX = 'pg.swr.v2:';
const MAX_PERSIST_CHARS = 180_000;
const memory = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<Envelope<unknown>>>();
let tokenProvider: () => string | null = () => null;

// 启动时清理历史旧版缓存前缀，防止曾被异常响应污染的本地快照引发渲染故障
if (typeof sessionStorage !== 'undefined') {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(LEGACY_STORAGE_PREFIX)) sessionStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}

function readPersisted(path: string): CacheEntry | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_PREFIX + path);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry;
    if (parsed && typeof parsed.at === 'number' && parsed.value) {
      memory.set(path, parsed);
      return parsed;
    }
  } catch {
    /* 忽略解析或隐私模式异常 */
  }
  return null;
}

function writePersisted(path: string, entry: CacheEntry): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    const raw = JSON.stringify(entry);
    if (raw.length > MAX_PERSIST_CHARS) return;
    sessionStorage.setItem(STORAGE_PREFIX + path, raw);
  } catch {
    /* 超出配额时清理旧缓存并跳过，绝不影响主流程 */
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k?.startsWith(STORAGE_PREFIX)) sessionStorage.removeItem(k);
      }
    } catch {
      /* ignore */
    }
  }
}

export function setTokenProvider(fn: () => string | null): void {
  tokenProvider = fn;
}

export function invalidateCache(prefix?: string): void {
  if (!prefix) {
    memory.clear();
    if (typeof sessionStorage !== 'undefined') {
      try {
        for (let i = sessionStorage.length - 1; i >= 0; i--) {
          const k = sessionStorage.key(i);
          if (k?.startsWith(STORAGE_PREFIX)) sessionStorage.removeItem(k);
        }
      } catch {
        /* ignore */
      }
    }
    return;
  }
  for (const k of memory.keys()) if (k.includes(prefix)) memory.delete(k);
  if (typeof sessionStorage !== 'undefined') {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k?.startsWith(STORAGE_PREFIX) && k.includes(prefix)) sessionStorage.removeItem(k);
      }
    } catch {
      /* ignore */
    }
  }
}

/** 读取未过期缓存（maxAgeMs 传 Infinity 时可读取陈旧快照用于 SWR 首屏秒开） */
export function peekCache<T>(path: string, maxAgeMs = 20_000): Envelope<T> | null {
  const hit = memory.get(path) ?? readPersisted(path);
  return hit && Date.now() - hit.at < maxAgeMs ? (hit.value as Envelope<T>) : null;
}

function isJsonResponse(res: Response): boolean {
  const ct = (res.headers.get('content-type') ?? '').toLowerCase();
  return ct.includes('application/json') || ct.includes('+json');
}

async function parseError(res: Response): Promise<ApiRequestError> {
  if (isJsonResponse(res)) {
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string } };
      return new ApiRequestError(
        res.status,
        body.error?.code ?? 'HTTP_ERROR',
        body.error?.message ?? `服务响应异常 (HTTP ${res.status})`
      );
    } catch {
      /* fallthrough */
    }
  }
  return new ApiRequestError(res.status, 'HTTP_ERROR', `服务连接繁忙，请稍后重试 (HTTP ${res.status})`);
}

async function readJsonPayload<T>(res: Response): Promise<{ data: T; meta?: ApiMeta }> {
  if (!isJsonResponse(res)) {
    throw new ApiRequestError(res.status, 'NON_JSON_RESPONSE', '数据服务返回了非 JSON 响应，请稍后刷新重试');
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new ApiRequestError(res.status, 'INVALID_JSON', '数据服务响应解析失败，请稍后刷新重试');
  }
  if (!body || typeof body !== 'object' || !('data' in body) || (body as { data?: unknown }).data === undefined) {
    throw new ApiRequestError(res.status, 'INVALID_ENVELOPE', '数据服务返回结构不完整');
  }
  return body as { data: T; meta?: ApiMeta };
}

function isTransientStatus(status: number): boolean {
  return status === 500 || status === 502 || status === 503 || status === 504;
}

// 兼顾国内移动蜂窝网 / 跨网冷启动传输耗时，单次尝试留足 15s，防止弱网下载中途被过早 abort
const ATTEMPT_TIMEOUT_MS = 15_000;

async function fetchOnceWithTimeout(url: string, init: RequestInit): Promise<Response> {
  if (init.signal) return fetch(url, init);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ATTEMPT_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (err) {
    if (ctrl.signal.aborted) {
      throw new ApiRequestError(0, 'REQUEST_TIMEOUT', '数据服务连接超时，请点击重试');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWithRetry(path: string, init: RequestInit, retries = 2): Promise<Response> {
  const bases = candidateBases();
  let lastErr: unknown;
  for (let bIdx = 0; bIdx < bases.length; bIdx++) {
    const base = bases[bIdx]!;
    const maxTries = bIdx === 0 ? retries : 1;
    for (let attempt = 0; attempt <= maxTries; attempt++) {
      try {
        const res = await fetchOnceWithTimeout(`${base}${path}`, init);
        // 若主路径意外落入静态 HTML 回退，且存在独立 API 子域备选，立即切流至独立 API 域
        const acceptJson = (init.headers as Record<string, string> | undefined)?.accept?.includes('application/json');
        if (acceptJson && res.ok && !isJsonResponse(res) && bIdx + 1 < bases.length) {
          break;
        }
        if (!res.ok && isTransientStatus(res.status) && attempt < maxTries && !init.signal?.aborted) {
          await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
          continue;
        }
        preferredBase = base;
        return res;
      } catch (err) {
        lastErr = err;
        if (init.signal?.aborted) throw err;
        if (attempt < maxTries) {
          await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
        }
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('网络连接失败');
}

export interface GetOptions {
  ttl?: number;
  signal?: AbortSignal;
  force?: boolean;
}

export async function apiGet<T>(path: string, opts: GetOptions = {}): Promise<Envelope<T>> {
  const ttl = opts.ttl ?? 30_000;
  if (!opts.force && ttl > 0) {
    const hit = peekCache<T>(path, ttl);
    if (hit) return hit;
  }
  const existing = inflight.get(path);
  if (existing && !opts.signal) return existing as Promise<Envelope<T>>;

  const task = (async () => {
    const res = await fetchWithRetry(path, {
      signal: opts.signal,
      headers: { accept: 'application/json' }
    });
    if (!res.ok) {
      // 若存在本地陈旧缓存快照，瞬时故障时优雅降级返回最近一次有效数据
      const stale = peekCache<T>(path, 10 * 60_000);
      if (stale && isTransientStatus(res.status)) return stale;
      throw await parseError(res);
    }
    const body = await readJsonPayload<T>(res);
    const env: Envelope<T> = {
      data: body.data,
      meta: body.meta ?? { cache: 'BYPASS', took_ms: 0 }
    };
    if (ttl > 0) {
      const entry: CacheEntry = { at: Date.now(), value: env };
      memory.set(path, entry);
      writePersisted(path, entry);
    }
    return env;
  })();

  if (!opts.signal) {
    inflight.set(path, task);
    task.finally(() => inflight.delete(path)).catch(() => undefined);
  }
  return task;
}

export async function apiText(path: string, signal?: AbortSignal): Promise<string> {
  const res = await fetchWithRetry(path, { signal });
  if (!res.ok) throw await parseError(res);
  return res.text();
}

async function authed<T>(method: string, path: string, body?: unknown, token?: string | null): Promise<T> {
  const t = token ?? tokenProvider();
  const res = await fetchWithRetry(
    path,
    {
      method,
      headers: {
        accept: 'application/json',
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(t ? { authorization: `Bearer ${t}` } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    },
    1
  );
  if (!res.ok) throw await parseError(res);
  const json = await readJsonPayload<T>(res);
  return json.data;
}

export const apiPatch = <T>(path: string, body: unknown) => authed<T>('PATCH', path, body);
export const apiPut = <T>(path: string, body: unknown) => authed<T>('PUT', path, body);
export const apiPost = <T>(path: string, body?: unknown) => authed<T>('POST', path, body);
export const apiDelete = <T>(path: string) => authed<T>('DELETE', path);
export const apiVerify = (token: string) => authed<{ unlocked: boolean; simulation_enabled: boolean }>('GET', '/api/admin/verify', undefined, token);

/** 下载类端点的直链（浏览器以 <a download> 原生下载，无需 CORS） */
export const downloadUrl = (path: string) => `${API_BASE}${path}`;
