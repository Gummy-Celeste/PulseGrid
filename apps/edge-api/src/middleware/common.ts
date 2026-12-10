import { cors } from 'hono/cors';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../types';

/**
 * 校验请求 Origin 是否命中白名单规则：
 *  · "*" 放行任意来源
 *  · 精确匹配（如 https://gummy.dpdns.org、https://www.gummy.dpdns.org）
 *  · 端口通配（如 http://localhost:*、http://127.0.0.1:*）
 *  · 单级子域通配（如 https://*.pulsegrid-bkn.pages.dev）
 */
export function isAllowedOrigin(origin: string, patterns: readonly string[]): boolean {
  if (!origin) return false;
  for (const rule of patterns) {
    if (rule === '*' || rule === origin) return true;
    if (rule.endsWith(':*')) {
      const base = rule.slice(0, -2);
      if (origin === base) return true;
      if (origin.startsWith(`${base}:`)) {
        const port = origin.slice(base.length + 1);
        if (/^\d{1,5}$/.test(port)) return true;
      }
      continue;
    }
    const wildcardIdx = rule.indexOf('://*.');
    if (wildcardIdx > 0) {
      const scheme = rule.slice(0, wildcardIdx + 3);
      const suffix = rule.slice(wildcardIdx + 4); // 保留前导 "."
      if (origin.startsWith(scheme) && origin.endsWith(suffix)) {
        const sub = origin.slice(scheme.length, origin.length - suffix.length);
        if (/^[a-z0-9-]+$/i.test(sub)) return true;
      }
    }
  }
  return false;
}

/** CORS：来源白名单取自 CORS_ORIGINS；回显具体 Origin（不与 Authorization 等凭证头冲突），显式放行预检与自定义头 */
export const corsMiddleware: MiddlewareHandler<AppEnv> = (c, next) => {
  const allowed = (c.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return cors({
    origin: (origin) => (isAllowedOrigin(origin, allowed) ? origin : null),
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: [
      'Accept',
      'Authorization',
      'X-Admin-Token',
      'Content-Type',
      'Last-Event-ID',
      'X-PG-Timestamp',
      'X-PG-Nonce',
      'X-PG-Signature',
      'X-PG-Batch-Id'
    ],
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
