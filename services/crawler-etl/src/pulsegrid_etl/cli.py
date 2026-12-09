"""PulseGrid 容器化多源爬虫与大数据 ETL 命令行入口（`pulsegrid-etl`）。"""

from __future__ import annotations

import asyncio
import json
from datetime import UTC, datetime
from typing import Annotated

import httpx
import structlog
import typer

from .anomaly.engine import AnomalyThresholds, detect_anomalies
from .core.config import Settings, get_settings
from .core.models import SourceId
from .core.state import CheckpointStore
from .pipeline.etl import run_etl_pipeline
from .pipeline.nlp import make_hashes, strip_html
from .sink.edge_client import EdgeIngestionClient
from .sources import ALL_ADAPTERS, crawl_all_sources

app = typer.Typer(help="PulseGrid（舆枢）多源大规模采集、Polars/DuckDB ETL 与四维异常检测引擎")
log = structlog.get_logger(__name__)

VALID_SOURCES: set[str] = {a.source_id for a in ALL_ADAPTERS}


async def execute_pipeline_once(
    settings: Settings,
    *,
    target_items: int | None = None,
    only_sources: list[SourceId] | None = None,
    trigger: str = "manual",
    dry_run: bool = False,
) -> dict[str, object]:
    now_dt = datetime.now(UTC)
    started_at = now_dt.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    run_id = "run_" + now_dt.strftime("%Y%m%dT%H%M%SZ")

    checkpoint = CheckpointStore(settings.crawl_state_dir)
    try:
        # 1) 多源异步高并发采集
        crawl_results, source_health = await crawl_all_sources(
            settings,
            checkpoint,
            only_sources=only_sources,
            target_items=target_items,
        )
        all_raw = [it for sr in crawl_results for it in sr.items]

        # 2) 加载本地历史观测账本供增量斜率与异常滑窗使用
        candidate_fps = [make_hashes(r.source_id, strip_html(r.title), None)[1] for r in all_raw if r.title]
        history_map = checkpoint.load_history_map(candidate_fps)

        # 3) Polars + DuckDB + jieba 清洗、TF-IDF 实体提取、跨平台聚类与快照计算
        etl_out = run_etl_pipeline(
            all_raw,
            history_map,
            parquet_dir=settings.crawl_state_dir,
        )

        # 4) 拉取远端规则配置（若可用）并运行四维异常检测引擎
        remote_rules: dict[str, object] | None = None
        if not dry_run:
            async with EdgeIngestionClient(settings) as sink:
                remote_rules = await sink.fetch_remote_rules()
        thresholds = AnomalyThresholds.from_api_dict(remote_rules)
        alerts = detect_anomalies(etl_out.items, etl_out.topics, history_map, thresholds)

        # 5) 更新本地历史热度序列与位次账本
        ledger_updates = []
        for it in etl_out.items:
            prev = history_map.get(it.fingerprint)
            hh = ([*prev.heat_history, it.heat]) if prev else [it.heat]
            ledger_updates.append(
                (
                    it.fingerprint,
                    it.source_id,
                    it.first_seen_at,
                    it.last_seen_at,
                    it.rank_current,
                    it.rank_best,
                    hh,
                )
            )
        checkpoint.upsert_history(ledger_updates)

        summary: dict[str, object] = {
            "run_id": run_id,
            "raw_fetched": len(all_raw),
            "clean_items": len(etl_out.items),
            "duplicates_removed": etl_out.duplicate_count,
            "topics_clustered": len(etl_out.topics),
            "snapshots_generated": len(etl_out.snapshots),
            "alerts_triggered": len(alerts),
            "etl_duration_ms": etl_out.etl_duration_ms,
            "etl_ms_per_10k": etl_out.etl_ms_per_10k,
            "per_source": {sr.source_id: len(sr.items) for sr in crawl_results},
            "parquet_path": str(etl_out.parquet_path) if etl_out.parquet_path else None,
        }

        # 6) HMAC-SHA256 签名分片推送至 Cloudflare Edge API (D1 + R2 + KV + SSE)
        if not dry_run and etl_out.items:
            async with EdgeIngestionClient(settings) as sink:
                push_res = await sink.push_all(
                    run_id=run_id,
                    trigger=trigger,
                    started_at=started_at,
                    crawl_results=crawl_results,
                    source_health=source_health,
                    etl_out=etl_out,
                    alerts=alerts,
                    settings=settings,
                )
            summary["push"] = {
                "batches": push_res.batches_pushed,
                "inserted": push_res.items_inserted,
                "updated": push_res.items_updated,
                "skipped": push_res.items_skipped,
                "alerts_new": push_res.alerts_new,
                "d1_rows_written": push_res.d1_rows_written,
                "d1_rows_read": push_res.d1_rows_read,
                "d1_changes": push_res.d1_changes,
                "r2_raw_files": push_res.r2_raw_files,
                "r2_articles": push_res.r2_articles,
                "r2_images": push_res.r2_images,
                "bytes_raw_gz": push_res.bytes_raw_gz,
            }
        return summary
    finally:
        checkpoint.close()


@app.command("run")
def cmd_run(
    target_items: Annotated[int | None, typer.Option("--target-items", "-n", help="目标采集总条数")] = None,
    sources: Annotated[
        str | None, typer.Option("--sources", "-s", help="逗号分隔源 ID，缺省为全部 9 源")
    ] = None,
    trigger: Annotated[str, typer.Option("--trigger", help="schedule | manual | backfill")] = "manual",
    dry_run: Annotated[bool, typer.Option("--dry-run", help="仅本地抓取与 ETL，不推送至 Edge API")] = False,
) -> None:
    """执行单次完整采集 → Polars/DuckDB ETL → 四维异常检测 → 边缘入库流水线。"""
    settings = get_settings()
    only: list[SourceId] | None = None
    if sources:
        parsed = [s.strip() for s in sources.split(",") if s.strip()]
        invalid = [s for s in parsed if s not in VALID_SOURCES]
        if invalid:
            raise typer.BadParameter(f"未知数据源: {invalid}；可选: {sorted(VALID_SOURCES)}")
        only = parsed  # type: ignore[assignment]

    result = asyncio.run(
        execute_pipeline_once(
            settings,
            target_items=target_items,
            only_sources=only,
            trigger=trigger,
            dry_run=dry_run,
        )
    )
    typer.echo(json.dumps(result, ensure_ascii=False, indent=2))


@app.command("daemon")
def cmd_daemon(
    interval_seconds: Annotated[int, typer.Option("--interval", "-i", help="增量调度周期（秒）")] = 600,
    first_backfill_target: Annotated[
        int, typer.Option("--initial-target", help="首次启动全量采集目标")
    ] = 5200,
    incremental_target: Annotated[
        int, typer.Option("--incremental-target", help="后续定时增量采集目标")
    ] = 900,
) -> None:
    """常驻容器守护模式：首次启动自动完成 ≥5,000 条全量建库，随后按固定周期增量更新与异常巡检。"""
    settings = get_settings()

    async def _loop() -> None:
        first = True
        while True:
            tgt = first_backfill_target if first else incremental_target
            trig = "backfill" if first else "schedule"
            try:
                res = await execute_pipeline_once(settings, target_items=tgt, trigger=trig)
                log.info("daemon.cycle.ok", summary=res)
                first = False
            except Exception as exc:
                log.error("daemon.cycle.error", error=str(exc))
            await asyncio.sleep(max(30, interval_seconds))

    asyncio.run(_loop())


@app.command("status")
def cmd_status() -> None:
    """检查 Edge API 连通性及本地断点续爬账本状态。"""
    settings = get_settings()
    resp = httpx.get(f"{settings.pulsegrid_api_base.rstrip('/')}/api/health", timeout=8.0)
    typer.echo(json.dumps(resp.json(), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    app()
