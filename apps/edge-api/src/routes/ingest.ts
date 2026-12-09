import { Hono } from 'hono';
import { ApiError, ok, parseJson } from '../lib/http';
import { gunzip } from '../lib/crypto';
import { parseBody } from '../lib/validate';
import { hmacAuth } from '../middleware/hmac';
import { batchInput } from '../schemas/ingest';
import { ingestBatch } from '../services/ingest';
import { assertUploadableKey, putObject } from '../storage/r2';
import type { AppEnv } from '../types';

export const ingest = new Hono<AppEnv>();

ingest.use('*', hmacAuth);

/**
 * 批量入库（结构化 + 正文）。
 * 请求体可为 gzip（Content-Encoding: gzip）；签名针对线上字节。
 */
ingest.post('/batches', async (c) => {
  let bytes = c.get('rawBody');
  if (bytes.byteLength === 0) throw new ApiError(400, 'EMPTY_BODY', '请求体为空');
  if (c.req.header('content-encoding')?.toLowerCase() === 'gzip') {
    try {
      bytes = await gunzip(bytes);
    } catch {
      throw new ApiError(400, 'BAD_GZIP', 'gzip 请求体无法解压');
    }
  }
  const json = parseJson<unknown>(new TextDecoder().decode(bytes), undefined);
  if (json === undefined) throw new ApiError(400, 'BAD_JSON', '请求体不是合法 JSON');

  const maxItems = Number(c.env.INGEST_MAX_ITEMS || '30');
  const batch = parseBody(json, batchInput);
  if (batch.items.length > maxItems) {
    throw new ApiError(413, 'TOO_MANY_ITEMS', `单批次最多 ${maxItems} 条（Free Tier 子请求上限）；请分片推送`, { max_items: maxItems, received: batch.items.length });
  }
  const result = await ingestBatch(c.env, c.executionCtx, batch);
  console.info(
    JSON.stringify({
      event: 'ingest.batch',
      batch_id: result.batch_id,
      received: result.received,
      skipped: result.skipped,
      inserted: result.inserted,
      updated: result.updated,
      items: {
        received: result.items_received,
        inserted: result.items_inserted,
        updated: result.items_updated,
        skipped: result.items_skipped
      },
      d1: {
        rows_written: result.d1_rows_written,
        rows_read: result.d1_rows_read,
        changes: result.d1_changes
      },
      r2_objects_written: result.r2_objects_written
    })
  );
  return ok(c, result);
});

/**
 * 非结构化对象直传（原始报文 .json.gz / 封面图 webp|jpg）。
 * 先传对象、后推批次：D1 行是“可见性开关”，保证读路径不会指向尚未写入的对象。
 */
ingest.put('/objects', async (c) => {
  const key = c.req.query('key') ?? '';
  const contentType = assertUploadableKey(key);
  const body = c.get('rawBody');
  if (body.byteLength === 0) throw new ApiError(400, 'EMPTY_BODY', '对象内容为空');
  const limit = key.startsWith('media/') ? 3 * 1024 * 1024 : 8 * 1024 * 1024;
  if (body.byteLength > limit) throw new ApiError(413, 'OBJECT_TOO_LARGE', `对象超过 ${limit} 字节`);
  await putObject(c.env.LAKE, key, body, contentType);
  return ok(c, { key, bytes: body.byteLength, content_type: contentType });
});
