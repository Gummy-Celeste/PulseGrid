import { Hono } from 'hono';
import { ApiError, notFound } from '../lib/http';
import { ID_RE, parseParam } from '../lib/validate';
import { first } from '../storage/d1';
import { objectHeaders } from '../storage/r2';
import type { AppEnv } from '../types';

export const media = new Hono<AppEnv>();

/**
 * GET /api/media/:id — 新闻封面缩略资产边缘代理
 * · 优先命中 Cloudflare Edge Cache API（caches.default）
 * · 支持 If-None-Match 304 协商缓存
 * · 返回强缓存头 Cache-Control: public, max-age=31536000, immutable
 */
media.get('/:id', async (c) => {
  const id = parseParam(c.req.param('id'), ID_RE, 'id');
  const cacheKey = new Request(new URL(`/api/media/${id}`, c.req.url).toString(), { method: 'GET' });
  const edgeCache = typeof caches !== 'undefined' && 'default' in caches ? caches.default : null;

  if (edgeCache) {
    const hit = await edgeCache.match(cacheKey);
    if (hit) {
      const inm = c.req.header('if-none-match');
      const etag = hit.headers.get('etag');
      if (inm && etag && inm === etag) {
        return new Response(null, { status: 304, headers: { etag, 'cache-control': 'public, max-age=31536000, immutable' } });
      }
      c.set('cacheState', 'HIT');
      return new Response(hit.body, hit);
    }
  }

  const row = await first<{ r2_image_key: string | null }>(c.env.DB, 'SELECT r2_image_key FROM news_items WHERE id = ?', [id]);
  if (!row) throw notFound('新闻条目');
  if (!row.r2_image_key) throw new ApiError(404, 'NO_IMAGE', '该条目无配图资产');

  const obj = await c.env.LAKE.get(row.r2_image_key);
  if (!obj) throw new ApiError(404, 'IMAGE_MISSING', '配图对象暂不可用');

  const inm = c.req.header('if-none-match');
  if (inm && inm === obj.httpEtag) {
    return new Response(null, {
      status: 304,
      headers: { etag: obj.httpEtag, 'cache-control': 'public, max-age=31536000, immutable' }
    });
  }

  const headers = objectHeaders(obj, {
    'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff'
  });
  if (!headers.has('content-type')) {
    headers.set('content-type', row.r2_image_key.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
  }

  c.set('cacheState', 'MISS');
  const res = new Response(obj.body, { status: 200, headers });
  if (edgeCache) {
    c.executionCtx.waitUntil(edgeCache.put(cacheKey, res.clone()).catch(() => undefined));
  }
  return res;
});
