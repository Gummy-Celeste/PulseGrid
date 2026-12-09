"""配置中心：支持环境变量与 .env 文件覆盖。"""

from __future__ import annotations

from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Edge API 连接与 HMAC 鉴权
    pulsegrid_api_base: str = Field(default="http://127.0.0.1:8787")
    pulsegrid_hmac_secret: str = Field(default="dev-only-hmac-secret-change-me")

    # 采集规模与并发控制
    crawl_concurrency: int = Field(default=12, ge=1, le=64)
    crawl_target_items: int = Field(default=5200, ge=50, le=50000)
    crawl_rate_per_host: float = Field(default=4.0, gt=0.1, le=30.0)
    crawl_request_timeout: float = Field(default=15.0, gt=1.0, le=60.0)
    crawl_body_enrich_per_source: int = Field(default=80, ge=0, le=1000)
    crawl_image_download_limit: int = Field(default=160, ge=0, le=2000)

    # 熔断参数
    cb_failure_threshold: int = Field(default=5, ge=2, le=20)
    cb_recovery_seconds: float = Field(default=90.0, gt=5.0)

    # 分片入库大小（匹配 Edge API INGEST_MAX_ITEMS=35，保护 Free Tier 子请求配额）
    ingest_chunk_size: int = Field(default=30, ge=1, le=100)

    # 本地断点状态与数据湖缓存目录
    crawl_state_dir: Path = Field(default=Path("data/state"))


def get_settings() -> Settings:
    s = Settings()
    s.crawl_state_dir.mkdir(parents=True, exist_ok=True)
    return s
