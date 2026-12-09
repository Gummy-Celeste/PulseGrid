"""具备限流、指数退避重试、UA 轮换、熔断联动与封面图 WebP 缩略处理的异步 HTTP 客户端。"""

from __future__ import annotations

import asyncio
import io
from typing import Any

import httpx
from PIL import Image
from tenacity import (
    retry,
    retry_if_exception,
    stop_after_attempt,
    wait_exponential_jitter,
)

from .resilience import (
    CircuitOpenError,
    SourceCircuitBreaker,
    TokenBucketRateLimiter,
    UserAgentPool,
)


class TransientHttpError(RuntimeError):
    """可重试的瞬时 HTTP 错误（429 / 5xx / 网络抖动）。"""


def _is_retryable(exc: BaseException) -> bool:
    return isinstance(exc, (TransientHttpError, httpx.TimeoutException, httpx.TransportError))


class ResilientHttpClient:
    def __init__(
        self,
        *,
        rate_per_host: float = 4.0,
        timeout: float = 15.0,
        concurrency: int = 12,
    ) -> None:
        self._limiter = TokenBucketRateLimiter(rate_per_sec=rate_per_host)
        self._ua_pool = UserAgentPool()
        self._sem: asyncio.Semaphore | None = None
        self._concurrency = concurrency
        self._timeout = timeout
        self._client: httpx.AsyncClient | None = None

    async def __aenter__(self) -> ResilientHttpClient:
        self._sem = asyncio.Semaphore(self._concurrency)
        self._client = httpx.AsyncClient(
            http2=True,
            follow_redirects=True,
            timeout=httpx.Timeout(self._timeout, connect=8.0),
            limits=httpx.Limits(max_connections=self._concurrency * 3, max_keepalive_connections=24),
        )
        return self

    async def __aexit__(self, *_: object) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    @retry(
        retry=retry_if_exception(_is_retryable),
        wait=wait_exponential_jitter(multiplier=0.5, max=6.0, jitter=0.5),
        stop=stop_after_attempt(3),
        reraise=True,
    )
    async def _send(
        self,
        method: str,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        json_body: Any = None,
        params: dict[str, Any] | None = None,
    ) -> httpx.Response:
        assert self._client is not None
        assert self._sem is not None
        await self._limiter.acquire(url)
        req_headers = {
            "User-Agent": self._ua_pool.next(),
            "Accept": "application/json, text/plain, application/rss+xml, application/xml, text/html, */*",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
            **(headers or {}),
        }
        async with self._sem:
            resp = await self._client.request(
                method,
                url,
                headers=req_headers,
                json=json_body,
                params=params,
            )
        if resp.status_code == 429 or resp.status_code >= 500:
            raise TransientHttpError(f"HTTP {resp.status_code} for {url}")
        resp.raise_for_status()
        return resp

    async def request(
        self,
        method: str,
        url: str,
        *,
        breaker: SourceCircuitBreaker | None = None,
        headers: dict[str, str] | None = None,
        json_body: Any = None,
        params: dict[str, Any] | None = None,
    ) -> httpx.Response:
        if breaker is not None and not breaker.allow_request():
            raise CircuitOpenError(f"circuit open for {breaker.source_id}")
        try:
            resp = await self._send(method, url, headers=headers, json_body=json_body, params=params)
        except Exception as exc:
            if breaker is not None:
                breaker.record_failure(exc)
            raise
        if breaker is not None:
            breaker.record_success()
        return resp

    async def get_text(
        self,
        url: str,
        *,
        breaker: SourceCircuitBreaker | None = None,
        headers: dict[str, str] | None = None,
        encoding: str | None = None,
    ) -> str:
        resp = await self.request("GET", url, breaker=breaker, headers=headers)
        if encoding:
            return resp.content.decode(encoding, errors="replace")
        return resp.text

    async def get_json(
        self,
        url: str,
        *,
        breaker: SourceCircuitBreaker | None = None,
        headers: dict[str, str] | None = None,
        params: dict[str, Any] | None = None,
    ) -> Any:
        resp = await self.request("GET", url, breaker=breaker, headers=headers, params=params)
        return resp.json()

    async def post_json(
        self,
        url: str,
        body: Any,
        *,
        breaker: SourceCircuitBreaker | None = None,
        headers: dict[str, str] | None = None,
    ) -> Any:
        resp = await self.request("POST", url, breaker=breaker, headers=headers, json_body=body)
        return resp.json()

    async def fetch_thumbnail_webp(self, image_url: str, max_width: int = 640) -> bytes | None:
        """下载新闻配图并压缩为 ≤640px 的 WebP 缩略资产（供 R2 media/{id}.webp 存储）。失败静默返回 None。"""
        if not image_url or not image_url.startswith(("http://", "https://")):
            return None
        try:
            resp = await self._send("GET", image_url)
            raw = resp.content
            if len(raw) < 128 or len(raw) > 8 * 1024 * 1024:
                return None
            with Image.open(io.BytesIO(raw)) as im:
                rgb = im.convert("RGB")
                if rgb.width > max_width:
                    ratio = max_width / float(rgb.width)
                    rgb = rgb.resize((max_width, max(1, int(rgb.height * ratio))), Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                rgb.save(buf, format="WEBP", quality=78, method=4)
                return buf.getvalue()
        except Exception:
            return None
