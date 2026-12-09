import { cors } from 'hono/cors';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../types';

/** CORS：来源白名单取自 CORS_ORIGINS；写操作头与 SSE / 缓存观测头显式放行 */
export const corsMiddleware: MiddlewareHandler<AppEnv> = (c, next) => {
  const allowed = c.env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  return cors({
    origin: (origin) => (allowed.includes('*') || allowed.includes(origin) ? origin : null),
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Authorization', 'Content-Type', 'Last-Event-ID', 'X-PG-Timestamp', 'X-PG-Nonce', 'X-PG-Signature', 'X-PG-Batch-Id'],
    exposeHeaders: ['X-PG-Cache', 'Server-Timing', 'ETag', 'Content-Range', 'Accept-Ranges'],
    maxAge: 86_400
  })(c, next);
};

/** 请求计时 + 缓存状态观测头（压测脚本据此统计缓存命中率与服务端耗时） */
export const timing: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('startedAt', performance.now());
  c.set('cacheState', 'BYPASS');
  await next();
  const ms = performance.now() - c.get('startedAt');
  c.res.headers.set('Server-Timing', `app;dur=${ms.toFixed(1)}`);
  c.res.headers.set('X-PG-Cache', c.get('cacheState'));
};
