import type { MiddlewareHandler } from 'hono';
import { INGEST_HEADERS } from '@pulsegrid/shared-types';
import { hmacSha256Hex, sha256Hex, signingString, timingSafeEqual } from '../lib/crypto';
import { ApiError } from '../lib/http';
import type { AppEnv } from '../types';

const MAX_BODY_BYTES = 8 * 1024 * 1024;

/**
 * HMAC-SHA256 Ingestion 鉴权
 *   签名原文 = `${timestamp}.${nonce}.${METHOD}.${path}.${sha256_hex(body)}`
 *   signature = hex(HMAC_SHA256(INGEST_HMAC_SECRET, 签名原文))
 *
 * 防护：
 *   1. 时间戳窗口（INGEST_MAX_SKEW_SECONDS）→ 限制重放窗口
 *   2. nonce 一次性（D1 ingest_nonces 主键约束）→ 窗口内也无法重放
 *   3. 方法 + 路径纳入签名 → 签名不可挪用于其他端点
 *   4. 常量时间比较 → 抵御时序侧信道
 *   5. 先验签、后解析 → 未授权请求不消耗 JSON / Zod 的 CPU
 * 请求体在此一次性读取并放入 context，后续处理器直接使用字节（支持 gzip 压缩体，签名针对线上字节）。
 */
export const hmacAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const secret = c.env.INGEST_HMAC_SECRET;
  if (!secret) throw new ApiError(500, 'SERVER_MISCONFIGURED', '服务端未配置 INGEST_HMAC_SECRET');

  const h = c.req.raw.headers;
  const timestamp = h.get(INGEST_HEADERS.timestamp);
  const nonce = h.get(INGEST_HEADERS.nonce);
  const signature = h.get(INGEST_HEADERS.signature);
  if (!timestamp || !nonce || !signature) throw new ApiError(401, 'MISSING_SIGNATURE', '缺少签名头');
  if (!/^\d{10,13}$/.test(timestamp) || !/^[A-Za-z0-9_-]{8,64}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(signature)) {
    throw new ApiError(401, 'MALFORMED_SIGNATURE', '签名头格式无效');
  }

  const tsMs = timestamp.length === 13 ? Number(timestamp) : Number(timestamp) * 1000;
  const skew = Number(c.env.INGEST_MAX_SKEW_SECONDS || '300') * 1000;
  if (Math.abs(Date.now() - tsMs) > skew) throw new ApiError(401, 'TIMESTAMP_SKEW', '请求时间戳超出允许窗口');

  const declared = Number(h.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', `请求体超过 ${MAX_BODY_BYTES} 字节`);
  const body = new Uint8Array(await c.req.arrayBuffer());
  if (body.byteLength > MAX_BODY_BYTES) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', `请求体超过 ${MAX_BODY_BYTES} 字节`);

  const url = new URL(c.req.url);
  const expected = await hmacSha256Hex(
    secret,
    signingString({ method: c.req.method, path: url.pathname, timestamp, nonce, bodySha256: await sha256Hex(body) })
  );
  if (!timingSafeEqual(expected, signature)) throw new ApiError(401, 'BAD_SIGNATURE', '签名校验失败');

  // nonce 一次性：主键冲突即重放
  const nowSec = Math.floor(Date.now() / 1000);
  try {
    await c.env.DB.prepare('INSERT INTO ingest_nonces (nonce, ts) VALUES (?, ?)').bind(nonce, nowSec).run();
  } catch {
    throw new ApiError(409, 'REPLAYED_NONCE', 'nonce 已被使用');
  }
  // 抽样清理窗口外的过期 nonce（约 1/16 请求触发一次，避免每个分片都发起额外 DELETE 写事务）
  if ((nonce.charCodeAt(0) & 0x0f) === 0) {
    c.executionCtx.waitUntil(
      c.env.DB.prepare('DELETE FROM ingest_nonces WHERE ts < ?')
        .bind(nowSec - Math.ceil(skew / 1000) * 2)
        .run()
        .then(() => undefined, () => undefined)
    );
  }

  c.set('rawBody', body);
  await next();
};
