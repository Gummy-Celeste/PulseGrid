import type { Context } from 'hono';

export interface Env {
  // ── 存储绑定 ──
  DB: D1Database;
  LAKE: R2Bucket;
  CACHE: KVNamespace;
  /** Workers AI（可选；仅在 wrangler.toml 取消注释 [ai] 后存在） */
  AI?: Ai;

  // ── 变量 ──
  ENVIRONMENT: string;
  CORS_ORIGINS: string;
  INGEST_MAX_SKEW_SECONDS: string;
  INGEST_MAX_ITEMS: string;
  CACHE_TTL_HOT_BOARD: string;
  CACHE_TTL_KPI: string;
  SSE_HEARTBEAT_SECONDS: string;
  SSE_POLL_SECONDS: string;
  SSE_MAX_LIFETIME_SECONDS: string;
  FEATURE_WORKERS_AI: string;
  FEATURE_DURABLE_OBJECTS: string;
  FEATURE_QUEUES: string;
  FEATURE_SIMULATION: string;

  // ── 机密 ──
  INGEST_HMAC_SECRET: string;
  ADMIN_API_TOKEN: string;
}

export interface Variables {
  /** HMAC 中间件已读取并缓存的原始请求体（避免二次消费 stream） */
  rawBody: Uint8Array;
  startedAt: number;
  cacheState: 'HIT' | 'MISS' | 'BYPASS';
}

export type AppEnv = { Bindings: Env; Variables: Variables };
export type AppContext = Context<AppEnv>;
