"""采集与 ETL 管线的强类型领域模型（与 @pulsegrid/shared-types 严格镜像）。"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

SourceId = Literal[
    "thepaper",
    "baidu",
    "weibo",
    "zhihu",
    "kr36",
    "ithome",
    "chinanews",
    "bbc",
    "hackernews",
]

Category = Literal[
    "society",
    "politics",
    "finance",
    "tech",
    "entertainment",
    "sports",
    "world",
    "other",
]

SentimentLabel = Literal["negative", "neutral", "positive"]
AlertType = Literal["burst_spike", "rank_velocity", "cross_platform", "sentiment_shock"]
Severity = Literal["P1", "P2", "P3"]
CircuitState = Literal["closed", "open", "half_open"]
HealthStatus = Literal["healthy", "degraded", "down", "unknown"]


class RawCrawledItem(BaseModel):
    """各源适配器产出的原始条目（清洗前）。"""

    source_id: SourceId
    source_item_id: str | None = None
    url: str
    title: str
    summary: str | None = None
    body_html_or_text: str | None = None
    comments_sample: list[str] = Field(default_factory=list)
    image_url: str | None = None
    author: str | None = None
    category_hint: str | None = None
    published_raw: str | int | float | None = None
    raw_heat: int | float | str | None = None
    rank: int | None = None
    comment_count: int = 0
    raw_payload: dict[str, object] = Field(default_factory=dict)


class CleanNewsItem(BaseModel):
    """Polars/DuckDB/jieba 清洗与特征提取后的标准化条目（与 Edge API newsItemInput 对齐）。"""

    id: str
    fingerprint: str
    content_hash: str
    simhash: str
    source_id: SourceId
    source_item_id: str | None = None
    url: str
    title: str
    summary: str | None = None
    category: Category = "other"
    author: str | None = None
    published_at: str
    first_seen_at: str
    last_seen_at: str
    heat: int
    rank_current: int | None = None
    rank_best: int | None = None
    sentiment_score: float
    sentiment_label: SentimentLabel
    entities: list[str] = Field(default_factory=list)
    title_tokens: str = ""
    topic_id: str | None = None
    comment_count: int = 0
    content_md: str | None = None
    image_url: str | None = None
    r2_image_key: str | None = None


class TopicClusterPayload(BaseModel):
    id: str
    label: str
    keywords: list[dict[str, float | str]]
    item_count: int
    platform_count: int
    resonance_index: float
    heat_total: int
    sentiment_avg: float
    first_seen_at: str
    last_seen_at: str
    summary: str | None = None
    summary_source: Literal["workers_ai", "rule"] | None = "rule"


class HeatSnapshotPayload(BaseModel):
    subject_type: Literal["item", "topic"]
    subject_id: str
    source_id: SourceId | Literal["_all"] = "_all"
    granularity: Literal["minute", "hour"]
    bucket_start: str
    heat: int
    rank: int | None = None
    slope: float | None = None


class AnomalyAlertPayload(BaseModel):
    id: str
    type: AlertType
    severity: Severity
    subject_type: Literal["item", "topic"]
    subject_id: str
    title: str
    metric: str
    z_score: float | None = None
    baseline_mean: float | None = None
    observed_value: float
    surge_ratio: float | None = None
    ai_summary: str | None = None
    ai_summary_source: Literal["workers_ai", "rule"] | None = None
    triggered_at: str


class SourceHealthPayload(BaseModel):
    id: SourceId
    health_status: HealthStatus
    circuit_state: CircuitState
    last_success_at: str | None = None
    last_error_at: str | None = None
    last_error_message: str | None = None
    consecutive_failures: int = 0
