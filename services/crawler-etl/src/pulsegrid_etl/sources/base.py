"""数据源采集适配器抽象基类与 HTML 正文提取工具。"""

from __future__ import annotations

import abc
from dataclasses import dataclass, field

from bs4 import BeautifulSoup

from ..core.http import ResilientHttpClient
from ..core.models import RawCrawledItem, SourceId
from ..core.resilience import SourceCircuitBreaker


@dataclass
class SourceCrawlResult:
    source_id: SourceId
    items: list[RawCrawledItem] = field(default_factory=list)
    raw_snapshots: list[dict[str, object]] = field(default_factory=list)
    cursor_state: dict[str, object] = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)


class BaseSourceAdapter(abc.ABC):
    source_id: SourceId

    @abc.abstractmethod
    async def fetch(
        self,
        http: ResilientHttpClient,
        breaker: SourceCircuitBreaker,
        *,
        cursor: dict[str, object],
        max_items: int,
        enrich_limit: int,
    ) -> SourceCrawlResult:
        """执行单源异步采集，返回原始条目、原始报文快照与更新后的断点游标。"""


def extract_article_paragraphs(html: str, selectors: tuple[str, ...]) -> str | None:
    """从详情页 HTML 中按候选选择器抽取正文段落，剥离脚本与广告节点。"""
    if not html:
        return None
    soup = BeautifulSoup(html, "html.parser")
    for bad in soup(["script", "style", "noscript", "iframe", "svg", "footer", "nav"]):
        bad.decompose()
    container = None
    for sel in selectors:
        container = soup.select_one(sel)
        if container is not None:
            break
    target = container or soup.find("article") or soup.body
    if target is None:
        return None
    paras: list[str] = []
    for p in target.find_all(["p", "h2", "h3", "blockquote", "li"]):
        txt = " ".join(p.get_text(" ", strip=True).split())
        if len(txt) >= 10:
            paras.append(txt)
    if not paras:
        raw_txt = " ".join(target.get_text(" ", strip=True).split())
        return raw_txt if len(raw_txt) >= 40 else None
    joined = "\n\n".join(paras)
    return joined if len(joined) >= 40 else None
