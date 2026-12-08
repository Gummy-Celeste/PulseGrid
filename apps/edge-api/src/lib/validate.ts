import type { z, ZodTypeAny } from 'zod';
import { ApiError } from './http';
import type { AppContext } from '../types';

function fail(error: z.ZodError, where: string): never {
  const issues = error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
  throw new ApiError(400, 'VALIDATION_ERROR', `${where}参数校验失败：${issues[0]?.path || '(root)'} ${issues[0]?.message ?? ''}`.trim(), issues);
}

export function parseQuery<S extends ZodTypeAny>(c: AppContext, schema: S): z.output<S> {
  const r = schema.safeParse(c.req.query());
  if (!r.success) fail(r.error, '查询');
  return r.data;
}

export function parseBody<S extends ZodTypeAny>(raw: unknown, schema: S): z.output<S> {
  const r = schema.safeParse(raw);
  if (!r.success) fail(r.error, '请求体');
  return r.data;
}

export function parseParam(value: string | undefined, re: RegExp, name: string): string {
  if (!value || !re.test(value)) throw new ApiError(400, 'VALIDATION_ERROR', `路径参数 ${name} 无效`);
  return value;
}

export const ID_RE = /^[a-f0-9]{24}$/;
export const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
