import { ApiError } from '../lib/http';

/**
 * R2 键空间（与 docs/ARCHITECTURE.md §3.3 对应）：
 *   raw/{yyyy-mm-dd}/{source}/{batch_id}.json.gz
 *   articles/{item_id}.md
 *   media/{item_id}.{webp|jpg}
 *   exports/{timestamp}/{file}
 */
export const keys = {
  raw: (date: string, source: string, batchId: string) => `raw/${date}/${source}/${batchId}.json.gz`,
  article: (itemId: string) => `articles/${itemId}.md`,
  media: (itemId: string, ext: 'webp' | 'jpg') => `media/${itemId}.${ext}`,
  exportObject: (ts: string, file: string) => `exports/${ts}/${file}`
};

/** 允许通过 Ingestion 对象通道直传的 key 白名单（防止任意路径写入） */
const UPLOADABLE: { re: RegExp; contentType: string }[] = [
  { re: /^raw\/\d{4}-\d{2}-\d{2}\/[a-z0-9_]{2,32}\/[A-Za-z0-9_-]{6,64}\.json\.gz$/, contentType: 'application/gzip' },
  { re: /^media\/[a-f0-9]{24}\.webp$/, contentType: 'image/webp' },
  { re: /^media\/[a-f0-9]{24}\.jpg$/, contentType: 'image/jpeg' }
];

export function assertUploadableKey(key: string): string {
  const rule = UPLOADABLE.find((r) => r.re.test(key));
  if (!rule) throw new ApiError(400, 'INVALID_OBJECT_KEY', `不允许写入的对象键：${key}`);
  return rule.contentType;
}

export async function putObject(
  bucket: R2Bucket,
  key: string,
  body: ArrayBuffer | Uint8Array | string,
  contentType: string,
  meta?: Record<string, string>
): Promise<void> {
  await bucket.put(key, body, { httpMetadata: { contentType }, customMetadata: meta });
}

/** 读取对象；支持 Range（Inspector 流式读取长文）与条件请求 */
export async function getObject(bucket: R2Bucket, key: string, headers?: Headers): Promise<R2ObjectBody | null> {
  const opts: R2GetOptions = {};
  if (headers?.has('range')) opts.range = headers;
  const obj = await bucket.get(key, opts);
  return obj ?? null;
}

export function objectHeaders(obj: R2Object, extra: Record<string, string> = {}): Headers {
  const h = new Headers(extra);
  obj.writeHttpMetadata(h);
  h.set('etag', obj.httpEtag);
  h.set('accept-ranges', 'bytes');
  return h;
}

/** UTC 日期 yyyy-mm-dd */
export const utcDate = (iso: string) => iso.slice(0, 10);
