"""安全批量入库通道（HMAC-SHA256 签名 + Gzip 压缩 + R2 非结构化对象直传 + D1 分片幂等推送）。"""

from __future__ import annotations

import asyncio
import gzip
import hashlib
import hmac
import secrets
import time
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote

import httpx
import orjson
import structlog
from tenacity import retry, stop_after_attempt, wait_exponential_jitter

from ..core.config import Settings
from ..core.http import ResilientHttpClient
from ..core.models import (
    AnomalyAlertPayload,
    CleanNewsItem,
    SourceHealthPayload,
)
from ..pipeline.etl import EtlBatchOutput
from ..sources.base import SourceCrawlResult

log = structlog.get_logger(__name__)


def build_hmac_headers(
    secret: str,
    method: str,
    pathname: str,
    body_bytes: bytes,
    *,
    batch_id: str | None = None,
) -> dict[str, str]:
    """生成与 Edge API hmacAuth 中间件严格一致的签名头。
    签名原文 = f"{timestamp}.{nonce}.{METHOD}.{pathname}.{sha256_hex(body_bytes)}"
    """
    ts = str(int(time.time()))
    nonce = secrets.token_urlsafe(16)
    body_sha = hashlib.sha256(body_bytes).hexdigest()
    signing_str = f"{ts}.{nonce}.{method.upper()}.{pathname}.{body_sha}"
    sig = hmac.new(secret.encode("utf-8"), signing_str.encode("utf-8"), hashlib.sha256).hexdigest()
    headers = {
        "x-pg-timestamp": ts,
        "x-pg-nonce": nonce,
        "x-pg-signature": sig,
    }
    if batch_id:
        headers["x-pg-batch-id"] = batch_id
    return headers


@dataclass
class PushSummary:
    run_id: str
    batches_pushed: int
    items_inserted: int
    items_updated: int
    items_skipped: int
    alerts_new: int
    d1_rows_written: int
    d1_rows_read: int
    d1_changes: int
    r2_raw_files: int
    r2_images: int
    r2_articles: int
    bytes_raw_gz: int


class EdgeIngestionClient:
    def __init__(self, settings: Settings) -> None:
        self.base_url = settings.pulsegrid_api_base.rstrip("/")
        self.secret = settings.pulsegrid_hmac_secret
        self.chunk_size = settings.ingest_chunk_size
        self.image_limit = settings.crawl_image_download_limit
        self._client: httpx.AsyncClient | None = None

    async def __aenter__(self) -> EdgeIngestionClient:
        self._client = httpx.AsyncClient(
            timeout=httpx.Timeout(35.0, connect=10.0),
            limits=httpx.Limits(max_connections=16, max_keepalive_connections=8),
        )
        return self

    async def __aexit__(self, *_: object) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    async def fetch_remote_rules(self) -> dict[str, object] | None:
        """从 Edge API 拉取动态配置的四维异常阈值（失败时静默回退至本地默认阈值）。"""
        assert self._client is not None
        try:
            r = await self._client.get(f"{self.base_url}/api/admin/rules", timeout=5.0)
            if r.status_code == 200:
                doc = r.json()
                data = doc.get("data") if isinstance(doc, dict) else None
                if isinstance(data, dict) and isinstance(data.get("rules"), dict):
                    return data["rules"]
        except Exception:
            return None
        return None

    @retry(
        wait=wait_exponential_jitter(multiplier=0.6, max=6.0),
        stop=stop_after_attempt(4),
        reraise=True,
    )
    async def put_r2_object(self, key: str, raw_bytes: bytes, content_type: str) -> None:
        assert self._client is not None
        pathname = "/api/ingest/objects"
        headers = {
            **build_hmac_headers(self.secret, "PUT", pathname, raw_bytes),
            "Content-Type": content_type,
        }
        resp = await self._client.put(
            f"{self.base_url}{pathname}?key={quote(key, safe='')}",
            content=raw_bytes,
            headers=headers,
        )
        if resp.status_code >= 400:
            raise RuntimeError(f"PUT object {key} failed ({resp.status_code}): {resp.text[:240]}")

    @retry(
        wait=wait_exponential_jitter(multiplier=0.6, max=8.0),
        stop=stop_after_attempt(4),
        reraise=True,
    )
    async def post_batch(self, payload: dict[str, Any]) -> dict[str, Any]:
        assert self._client is not None
        pathname = "/api/ingest/batches"
        batch_id = str(payload["batch_id"])
        gz_bytes = gzip.compress(orjson.dumps(payload), compresslevel=6)
        headers = {
            **build_hmac_headers(self.secret, "POST", pathname, gz_bytes, batch_id=batch_id),
            "Content-Type": "application/json",
            "Content-Encoding": "gzip",
        }
        resp = await self._client.post(f"{self.base_url}{pathname}", content=gz_bytes, headers=headers)
        if resp.status_code >= 400:
            raise RuntimeError(f"POST batch {batch_id} failed ({resp.status_code}): {resp.text[:300]}")
        doc = resp.json()
        return doc.get("data") or {}

    async def push_all(
        self,
        *,
        run_id: str,
        trigger: str,
        started_at: str,
        crawl_results: list[SourceCrawlResult],
        source_health: list[SourceHealthPayload],
        etl_out: EtlBatchOutput,
        alerts: list[AnomalyAlertPayload],
        settings: Settings,
    ) -> PushSummary:
        now_dt = datetime.now(UTC)
        date_str = now_dt.strftime("%Y-%m-%d")

        # ── 1. 上传各源原始抓取响应报文快照至 R2: raw/{date}/{source}/{run_id}.json.gz ──
        raw_keys_by_source: dict[str, str] = {}
        bytes_raw_total = 0
        r2_raw_files = 0

        for sr in crawl_results:
            if not sr.items and not sr.raw_snapshots:
                continue
            raw_doc = {
                "run_id": run_id,
                "source": sr.source_id,
                "captured_at": now_dt.isoformat().replace("+00:00", "Z"),
                "endpoints": sr.raw_snapshots,
                "records": [
                    {
                        "source_item_id": it.source_item_id,
                        "url": it.url,
                        "title": it.title,
                        "rank": it.rank,
                        "raw_heat": it.raw_heat,
                        "published_raw": it.published_raw,
                        "payload": it.raw_payload,
                    }
                    for it in sr.items
                ],
            }
            gz_raw = gzip.compress(orjson.dumps(raw_doc), compresslevel=6)
            r_key = f"raw/{date_str}/{sr.source_id}/{run_id}.json.gz"
            await self.put_r2_object(r_key, gz_raw, "application/gzip")
            raw_keys_by_source[sr.source_id] = r_key
            bytes_raw_total += len(gz_raw)
            r2_raw_files += 1

        # ── 2. 下载并压缩高热新闻配图为 WebP 缩略资产直传 R2: media/{id}.webp ─────────
        img_candidates = [it for it in etl_out.items if it.image_url][: self.image_limit]
        r2_images = 0
        if img_candidates:
            async with ResilientHttpClient(
                rate_per_host=settings.crawl_rate_per_host * 1.5,
                timeout=10.0,
                concurrency=10,
            ) as media_http:

                async def _proc_img(item: CleanNewsItem) -> bool:
                    assert item.image_url is not None
                    webp = await media_http.fetch_thumbnail_webp(item.image_url)
                    if not webp:
                        return False
                    m_key = f"media/{item.id}.webp"
                    try:
                        await self.put_r2_object(m_key, webp, "image/webp")
                        item.r2_image_key = m_key
                        return True
                    except Exception:
                        return False

                flags = await asyncio.gather(*(_proc_img(it) for it in img_candidates))
                r2_images = sum(1 for ok_flag in flags if ok_flag)

        # ── 3. 先推送话题聚类簇（外键前置依赖），每批 ≤ 150 个话题 ──────────────────
        batches_pushed = 0
        d1_rows_written = 0
        d1_rows_read = 0
        d1_changes = 0

        def _acc_d1(res: dict[str, Any]) -> None:
            nonlocal d1_rows_written, d1_rows_read, d1_changes
            d1_rows_written += int(res.get("d1_rows_written") or 0)
            d1_rows_read += int(res.get("d1_rows_read") or 0)
            d1_changes += int(res.get("d1_changes") or 0)

        topic_dicts = [t.model_dump() for t in etl_out.topics]
        for t_idx in range(0, len(topic_dicts), 150):
            t_chunk = topic_dicts[t_idx : t_idx + 150]
            tp_res = await self.post_batch(
                {
                    "batch_id": f"{run_id}_tp_{t_idx // 150:02d}",
                    "topics": t_chunk,
                    "items": [],
                }
            )
            _acc_d1(tp_res)
            batches_pushed += 1

        # ── 4. 按源分组并按 chunk_size（默认 30）分片并发推送新闻实体与 R2 正文 ─────
        by_source: dict[str, list[CleanNewsItem]] = defaultdict(list)
        for it in etl_out.items:
            by_source[it.source_id].append(it)

        item_chunks: list[tuple[str | None, list[dict[str, Any]]]] = []
        for sid, s_items in by_source.items():
            rk = raw_keys_by_source.get(sid)
            for i in range(0, len(s_items), self.chunk_size):
                part = [x.model_dump(exclude={"image_url"}) for x in s_items[i : i + self.chunk_size]]
                item_chunks.append((rk, part))

        items_inserted = 0
        items_updated = 0
        items_skipped = 0
        r2_articles = 0

        # 控速并发（4 路并发分片，既快又不压迫本地 SQLite 写锁）
        sem = asyncio.Semaphore(4)

        async def _push_item_chunk(idx: int, rk: str | None, part: list[dict[str, Any]]) -> dict[str, Any]:
            async with sem:
                return await self.post_batch(
                    {
                        "batch_id": f"{run_id}_it_{idx:04d}",
                        "r2_raw_key": rk,
                        "items": part,
                    }
                )

        if item_chunks:
            chunk_results = await asyncio.gather(
                *(_push_item_chunk(idx, rk, part) for idx, (rk, part) in enumerate(item_chunks))
            )
            batches_pushed += len(chunk_results)
            for cr in chunk_results:
                items_inserted += int(cr.get("items_inserted") or 0)
                items_updated += int(cr.get("items_updated") or 0)
                items_skipped += int(cr.get("items_skipped") or 0)
                r2_articles += int(cr.get("r2_objects_written") or 0)
                _acc_d1(cr)

        # ── 5. 分批推送时序热度快照（每批 ≤ 400 条纯 D1 写入，无 R2 子请求）──────────
        snap_dicts = [s.model_dump() for s in etl_out.snapshots]
        for s_idx in range(0, len(snap_dicts), 400):
            s_part = snap_dicts[s_idx : s_idx + 400]
            sn_res = await self.post_batch(
                {
                    "batch_id": f"{run_id}_sn_{s_idx // 400:03d}",
                    "snapshots": s_part,
                }
            )
            _acc_d1(sn_res)
            batches_pushed += 1

        # ── 6. 终结批次：推送四维异常告警、9 源健康状态与 crawl_runs 审计总账 ───────
        finished_dt = datetime.now(UTC)
        finished_iso = finished_dt.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
        started_dt = datetime.fromisoformat(started_at.replace("Z", "+00:00"))
        duration_ms = max(1, int((finished_dt - started_dt).total_seconds() * 1000))

        fetched_total = sum(len(sr.items) for sr in crawl_results)
        err_total = sum(len(sr.errors) for sr in crawl_results)
        status = "success" if err_total == 0 else ("partial" if len(etl_out.items) > 0 else "failed")

        final_res = await self.post_batch(
            {
                "batch_id": f"{run_id}_fin",
                "alerts": [a.model_dump() for a in alerts[:100]],
                "sources": [sh.model_dump() for sh in source_health],
                "run": {
                    "id": run_id,
                    "source_id": None,
                    "trigger": trigger,
                    "status": status,
                    "started_at": started_at,
                    "finished_at": finished_iso,
                    "duration_ms": duration_ms,
                    "fetched_count": fetched_total,
                    "inserted_count": items_inserted,
                    "duplicate_count": etl_out.duplicate_count,
                    "error_count": err_total,
                    "bytes_raw": bytes_raw_total,
                    "bytes_content": etl_out.bytes_content,
                    "etl_ms_per_10k": etl_out.etl_ms_per_10k,
                    "note": f"sources={len(crawl_results)} topics={len(etl_out.topics)} alerts={len(alerts)} r2_img={r2_images}",
                },
            }
        )
        _acc_d1(final_res)
        batches_pushed += 1
        alerts_new = int(final_res.get("alerts_new") or 0)

        log.info(
            "sink.push.complete",
            run_id=run_id,
            batches=batches_pushed,
            inserted=items_inserted,
            updated=items_updated,
            skipped=items_skipped,
            alerts_new=alerts_new,
            d1_rows_written=d1_rows_written,
            d1_rows_read=d1_rows_read,
            d1_changes=d1_changes,
            r2_raw=r2_raw_files,
            r2_articles=r2_articles,
            r2_images=r2_images,
        )

        return PushSummary(
            run_id=run_id,
            batches_pushed=batches_pushed,
            items_inserted=items_inserted,
            items_updated=items_updated,
            items_skipped=items_skipped,
            alerts_new=alerts_new,
            d1_rows_written=d1_rows_written,
            d1_rows_read=d1_rows_read,
            d1_changes=d1_changes,
            r2_raw_files=r2_raw_files,
            r2_images=r2_images,
            r2_articles=r2_articles,
            bytes_raw_gz=bytes_raw_total,
        )
