import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { ApiErr, ApiOk } from '@pulsegrid/shared-types';
import type { AppContext } from '../types';

/** 业务错误：由全局 onError 统一转为 ApiErr 信封 */
export class ApiError extends Error {
  constructor(
    public readonly status: ContentfulStatusCode,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const notFound = (what: string) => new ApiError(404, 'NOT_FOUND', `${what} 不存在`);
export const badRequest = (message: string, details?: unknown) => new ApiError(400, 'BAD_REQUEST', message, details);

export function errBody(code: string, message: string, details?: unknown): ApiErr {
  return { ok: false, error: { code, message, ...(details === undefined ? {} : { details }) } };
}

/** 统一成功信封；meta.cache / took_ms 由中间件与缓存层填充 */
export function ok<T>(c: AppContext, data: T, extra?: { next_cursor?: string | null }) {
  const body: ApiOk<T> = {
    ok: true,
    data,
    meta: {
      cache: c.get('cacheState') ?? 'BYPASS',
      took_ms: Math.round((performance.now() - c.get('startedAt')) * 10) / 10,
      ...(extra && 'next_cursor' in extra ? { next_cursor: extra.next_cursor ?? null } : {})
    }
  };
  return c.json(body);
}

/** 安全解析 JSON 文本列；损坏数据返回回退值而不是让接口 500 */
export function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}
