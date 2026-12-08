"""工业级爬虫鲁棒性原语：按域名令牌桶限流、User-Agent 池轮换、单源熔断器（Circuit Breaker）。"""

from __future__ import annotations

import asyncio
import itertools
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime
from urllib.parse import urlparse

from .models import CircuitState, HealthStatus, SourceHealthPayload, SourceId

USER_AGENTS: tuple[str, ...] = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
)


class UserAgentPool:
    """线程/协程安全的轮询 UA 池。"""

    def __init__(self, agents: tuple[str, ...] = USER_AGENTS) -> None:
        self._cycle = itertools.cycle(agents)

    def next(self) -> str:
        return next(self._cycle)


class _HostBucket:
    def __init__(self, rate: float, capacity: float) -> None:
        self.rate = rate
        self.capacity = capacity
        self.tokens = capacity
        self.updated_at = time.monotonic()
        self.lock = asyncio.Lock()

    async def acquire(self) -> None:
        async with self.lock:
            now = time.monotonic()
            elapsed = max(0.0, now - self.updated_at)
            self.tokens = min(self.capacity, self.tokens + elapsed * self.rate)
            self.updated_at = now
            if self.tokens >= 1.0:
                self.tokens -= 1.0
                return
            wait_seconds = (1.0 - self.tokens) / self.rate
            self.tokens = 0.0
            self.updated_at = now + wait_seconds
        await asyncio.sleep(wait_seconds)


class TokenBucketRateLimiter:
    """按目标主机（host）隔离的异步令牌桶限流器，保证对任意单个站点温和合规访问。"""

    def __init__(self, rate_per_sec: float = 4.0, burst: float | None = None) -> None:
        self.rate = rate_per_sec
        self.capacity = burst if burst is not None else max(2.0, rate_per_sec * 1.5)
        self._buckets: dict[str, _HostBucket] = {}

    async def acquire(self, url: str) -> None:
        host = urlparse(url).netloc.lower() or "default"
        bucket = self._buckets.get(host)
        if bucket is None:
            bucket = _HostBucket(self.rate, self.capacity)
            self._buckets[host] = bucket
        await bucket.acquire()


class CircuitOpenError(RuntimeError):
    """当某数据源处于熔断打开（OPEN）状态时抛出，编排器捕获后跳过该源而不中断全局任务。"""


@dataclass
class SourceCircuitBreaker:
    """单源故障隔离熔断器（closed → open → half_open）。"""

    source_id: SourceId
    failure_threshold: int = 5
    recovery_seconds: float = 90.0
    state: CircuitState = "closed"
    consecutive_failures: int = 0
    opened_at: float = 0.0
    last_success_at: str | None = None
    last_error_at: str | None = None
    last_error_message: str | None = None
    _probe_in_flight: bool = field(default=False, repr=False)

    def allow_request(self) -> bool:
        if self.state == "closed":
            return True
        if self.state == "open":
            if (time.monotonic() - self.opened_at) >= self.recovery_seconds:
                self.state = "half_open"
                self._probe_in_flight = True
                return True
            return False
        # half_open：仅放行单次探测请求
        if not self._probe_in_flight:
            self._probe_in_flight = True
            return True
        return False

    def record_success(self) -> None:
        self.consecutive_failures = 0
        self.state = "closed"
        self._probe_in_flight = False
        self.last_success_at = datetime.now(UTC).isoformat().replace("+00:00", "Z")

    def record_failure(self, err: Exception | str) -> None:
        self.consecutive_failures += 1
        self._probe_in_flight = False
        self.last_error_at = datetime.now(UTC).isoformat().replace("+00:00", "Z")
        self.last_error_message = str(err)[:450]
        if self.state == "half_open" or self.consecutive_failures >= self.failure_threshold:
            self.state = "open"
            self.opened_at = time.monotonic()

    @property
    def health_status(self) -> HealthStatus:
        if self.state == "open":
            return "down"
        if self.consecutive_failures > 0:
            return "degraded"
        if self.last_success_at:
            return "healthy"
        return "unknown"

    def to_payload(self) -> SourceHealthPayload:
        return SourceHealthPayload(
            id=self.source_id,
            health_status=self.health_status,
            circuit_state=self.state,
            last_success_at=self.last_success_at,
            last_error_at=self.last_error_at,
            last_error_message=self.last_error_message,
            consecutive_failures=self.consecutive_failures,
        )
