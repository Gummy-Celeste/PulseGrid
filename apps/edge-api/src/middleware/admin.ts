import type { MiddlewareHandler } from 'hono';
import { secureTokenEqual } from '../lib/crypto';
import { ApiError } from '../lib/http';
import type { AppEnv } from '../types';

/** 管理写操作的轻量 Token 解锁：Authorization: Bearer <ADMIN_API_TOKEN>。只读接口无需任何凭证。 */
export const adminAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const expected = c.env.ADMIN_API_TOKEN;
  if (!expected) throw new ApiError(500, 'SERVER_MISCONFIGURED', '服务端未配置 ADMIN_API_TOKEN');
  const header = c.req.header('authorization') ?? '';
  const m = /^Bearer\s+(.+)$/i.exec(header);
  if (!m?.[1]) throw new ApiError(401, 'ADMIN_TOKEN_REQUIRED', '该操作需要管理 Token');
  if (!(await secureTokenEqual(m[1], expected))) throw new ApiError(403, 'ADMIN_TOKEN_INVALID', '管理 Token 无效');
  await next();
};
