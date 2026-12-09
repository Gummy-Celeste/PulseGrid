"""多源异步采集编排器：管理 9 个数据源适配器、单源故障隔离熔断与配额分配。"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime

import structlog

from ..core.config import Settings
from ..core.http import ResilientHttpClient
from ..core.models import SourceHealthPayload, SourceId
from ..core.state import CheckpointStore
from .base import BaseSourceAdapter, SourceCrawlResult
from .chinanews import ChinaNewsAdapter
from .global_feeds import BBCAdapter, HackerNewsAdapter
from .ithome import ITHomeAdapter
from .kr36 import Kr36Adapter
from .rankings import BaiduAdapter, WeiboAdapter, ZhihuAdapter
from .thepaper import ThePaperAdapter

log = structlog.get_logger(__name__)

ALL_ADAPTERS: tuple[BaseSourceAdapter, ...] = (
    ThePaperAdapter(),
    ChinaNewsAdapter(),
    Kr36Adapter(),
    ITHomeAdapter(),
    HackerNewsAdapter(),
    BaiduAdapter(),
    ZhihuAdapter(),
    BBCAdapter(),
    WeiboAdapter(),
)

# 各源容量权重：热榜型源条目天然固定（50~220），流式分页源按比例分摊大规模采集目标（≥5,000+）
_SOURCE_WEIGHTS: dict[SourceId, float] = {
    "thepaper": 0.25,
    "chinanews": 0.25,
    "kr36": 0.19,
    "ithome": 0.16,
    "hackernews": 0.15,
    "baidu": 0.05,
    "zhihu": 0.05,
    "bbc": 0.06,
    "weibo": 0.02,
}


def compute_source_quotas(target_total: int, active_ids: list[SourceId]) -> dict[SourceId, int]:
    # 留出 ~16% 余量抵消跨频道/跨源去重损耗，保证最终落库稳定超越 target_total
    gross = int(target_total * 1.18)
    w_sum = sum(_SOURCE_WEIGHTS.get(sid, 0.1) for sid in active_ids) or 1.0
    quotas: dict[SourceId, int] = {}
    for sid in active_ids:
        share = int(gross * (_SOURCE_WEIGHTS.get(sid, 0.1) / w_sum))
        quotas[sid] = max(60, share)
    return quotas


async def crawl_all_sources(
    settings: Settings,
    checkpoint: CheckpointStore,
    *,
    only_sources: list[SourceId] | None = None,
    target_items: int | None = None,
) -> tuple[list[SourceCrawlResult], list[SourceHealthPayload]]:
    adapters = [a for a in ALL_ADAPTERS if not only_sources or a.source_id in only_sources]
    active_ids = [a.source_id for a in adapters]
    breakers = checkpoint.build_breakers(
        active_ids,
        failure_threshold=settings.cb_failure_threshold,
        recovery_seconds=settings.cb_recovery_seconds,
    )
    quotas = compute_source_quotas(target_items or settings.crawl_target_items, active_ids)

    async with ResilientHttpClient(
        rate_per_host=settings.crawl_rate_per_host,
        timeout=settings.crawl_request_timeout,
        concurrency=settings.crawl_concurrency,
    ) as http:

        async def _run_one(adapter: BaseSourceAdapter) -> SourceCrawlResult:
            sid = adapter.source_id
            breaker = breakers[sid]
            cur = checkpoint.get_cursor(sid)
            quota = quotas[sid]
            log.info("source.crawl.start", source=sid, quota=quota)
            try:
                res = await adapter.fetch(
                    http,
                    breaker,
                    cursor=cur,
                    max_items=quota,
                    enrich_limit=settings.crawl_body_enrich_per_source,
                )
                now_str = datetime.now(UTC).isoformat().replace("+00:00", "Z")
                checkpoint.save_cursor(sid, res.cursor_state, now_str)
                log.info(
                    "source.crawl.done",
                    source=sid,
                    fetched=len(res.items),
                    errors=len(res.errors),
                    health=breaker.health_status,
                )
                return res
            except Exception as exc:
                # 单源崩溃绝不扩散到全局任务
                breaker.record_failure(exc)
                log.warning("source.crawl.isolated_failure", source=sid, error=str(exc))
                return SourceCrawlResult(source_id=sid, errors=[str(exc)])

        results = await asyncio.gather(*(_run_one(a) for a in adapters))

    health_payloads = [breakers[a.source_id].to_payload() for a in adapters]
    return list(results), health_payloads
