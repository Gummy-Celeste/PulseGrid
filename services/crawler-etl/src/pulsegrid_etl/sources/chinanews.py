"""中国新闻网（chinanews）采集适配器：滚动 RSS + 7 大频道 JSONP 分页流 + 详情页正文抽取。"""

from __future__ import annotations

import asyncio
import json
import re

import feedparser

from ..core.http import ResilientHttpClient
from ..core.models import RawCrawledItem, SourceId
from ..core.resilience import SourceCircuitBreaker
from .base import BaseSourceAdapter, SourceCrawlResult, extract_article_paragraphs

CHINANEWS_CHANNELS: tuple[tuple[str, str], ...] = (
    ("sh", "society"),  # 社会
    ("gn", "politics"),  # 国内 / 时政
    ("gj", "world"),  # 国际
    ("cj", "finance"),  # 财经
    ("ty", "sports"),  # 体育
    ("yl", "entertainment"),  # 文娱
    ("dwq", "society"),  # 大湾区 / 区域社会
)

_JSONP_PREFIX_RE = re.compile(r"specialcnsdata\s*=\s*\{")


def _extract_cns_json(raw_txt: str) -> dict[str, object] | None:
    """从 `specialcnsdata = {...}; newslist = specialcnsdata;` JSONP 文本中精准解码首个 JSON 对象。"""
    m = _JSONP_PREFIX_RE.search(raw_txt)
    if not m:
        return None
    brace_pos = raw_txt.find("{", m.start())
    if brace_pos < 0:
        return None
    try:
        obj, _ = json.JSONDecoder().raw_decode(raw_txt, brace_pos)
        return obj if isinstance(obj, dict) else None
    except Exception:
        return None


def _normalize_url(u: str) -> str:
    u = u.strip()
    if u.startswith("//"):
        return f"https:{u}"
    if u.startswith("/"):
        return f"https://www.chinanews.com.cn{u}"
    return u


class ChinaNewsAdapter(BaseSourceAdapter):
    source_id: SourceId = "chinanews"

    async def fetch(
        self,
        http: ResilientHttpClient,
        breaker: SourceCircuitBreaker,
        *,
        cursor: dict[str, object],
        max_items: int,
        enrich_limit: int,
    ) -> SourceCrawlResult:
        res = SourceCrawlResult(source_id=self.source_id, cursor_state=dict(cursor))
        seen_urls: set[str] = set()

        # 1) 即时滚动新闻 RSS
        try:
            xml_text = await http.get_text(
                "https://www.chinanews.com.cn/rss/scroll-news.xml",
                breaker=breaker,
            )
            feed = feedparser.parse(xml_text)
            res.raw_snapshots.append({"endpoint": "scroll-news.xml", "entries": len(feed.entries)})
            for entry in feed.entries:
                title = str(entry.get("title") or "").strip()
                link = _normalize_url(str(entry.get("link") or ""))
                if not title or not link or link in seen_urls:
                    continue
                seen_urls.add(link)
                desc = str(entry.get("summary") or entry.get("description") or "").strip()
                res.items.append(
                    RawCrawledItem(
                        source_id="chinanews",
                        source_item_id=link.rsplit("/", 1)[-1].replace(".shtml", ""),
                        url=link,
                        title=title,
                        summary=desc or None,
                        body_html_or_text=desc if len(desc) >= 60 else None,
                        category_hint="society",
                        published_raw=str(entry.get("published") or ""),
                        raw_heat=48_000,
                        raw_payload={"title": title, "link": link},
                    )
                )
        except Exception as exc:
            res.errors.append(f"rss: {exc}")

        # 2) 多频道 JSONP 分页流（每页 50 条）
        per_channel_pages = max(2, ((max_items - len(res.items)) // (len(CHINANEWS_CHANNELS) * 45)) + 2)
        for ch_code, cat in CHINANEWS_CHANNELS:
            if len(res.items) >= max_items:
                break
            for pager in range(min(per_channel_pages, 10)):
                if len(res.items) >= max_items:
                    break
                api_url = f"https://channel.chinanews.com.cn/cns/cjs/{ch_code}.shtml?pager={pager}&pagenum=50"
                try:
                    raw_txt = await http.get_text(
                        api_url,
                        breaker=breaker,
                        headers={"Referer": "https://www.chinanews.com.cn/"},
                    )
                except Exception as exc:
                    res.errors.append(f"channel {ch_code} p{pager}: {exc}")
                    break
                doc = _extract_cns_json(raw_txt)
                if not doc:
                    break
                docs = doc.get("docs") or []
                if not docs:
                    break
                for idx, d in enumerate(docs):
                    if not isinstance(d, dict):
                        continue
                    title = str(d.get("title") or "").strip()
                    url = _normalize_url(str(d.get("url") or ""))
                    if not title or not url or url in seen_urls:
                        continue
                    seen_urls.add(url)
                    content = str(d.get("content") or "").strip()
                    img = str(d.get("img_cns") or d.get("galleryphoto") or "").strip()
                    img_url = _normalize_url(img) if img else None
                    # 越新的滚动稿件赋予越高实时热度
                    heat = max(18_000, 95_000 - pager * 7_500 - idx * 110 + (15_000 if img_url else 0))
                    res.items.append(
                        RawCrawledItem(
                            source_id="chinanews",
                            source_item_id=str(d.get("id") or url.rsplit("/", 1)[-1]),
                            url=url,
                            title=title,
                            summary=content or None,
                            body_html_or_text=content if len(content) >= 75 else None,
                            image_url=img_url,
                            category_hint=cat,
                            published_raw=str(d.get("pubtime") or ""),
                            raw_heat=heat,
                            raw_payload={"id": d.get("id"), "channel": ch_code, "pubtime": d.get("pubtime")},
                        )
                    )
                    if len(res.items) >= max_items:
                        break

        # 3) 对靠前稿件抓取详情页完整长文
        targets = [it for it in res.items if not it.body_html_or_text or len(it.body_html_or_text) < 160][
            :enrich_limit
        ]

        async def _enrich(item: RawCrawledItem) -> None:
            try:
                html = await http.get_text(item.url, headers={"Referer": "https://www.chinanews.com.cn/"})
                body = extract_article_paragraphs(
                    html, ("div.left_zw", "div.content_desc", "div#cont_1_1_2", "article")
                )
                if body:
                    item.body_html_or_text = body
            except Exception:
                return

        if targets:
            await asyncio.gather(*(_enrich(t) for t in targets))

        if res.items:
            res.cursor_state["latest_url"] = res.items[0].url
        return res
