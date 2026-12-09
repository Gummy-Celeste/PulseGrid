"""IT之家（ithome）采集适配器：全文 RSS 订阅源 + 移动站时间戳游标分页流 + 详情页正文抽取。"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta, timezone

import feedparser

from ..core.http import ResilientHttpClient
from ..core.models import RawCrawledItem, SourceId
from ..core.resilience import SourceCircuitBreaker
from .base import BaseSourceAdapter, SourceCrawlResult, extract_article_paragraphs

_CN_TZ = timezone(timedelta(hours=8))


def _orderdate_to_ms(raw: str) -> int | None:
    if not raw:
        return None
    try:
        # 形如 2026-12-07T13:22:58.14（北京时间无时区后缀）
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=_CN_TZ)
        return int(dt.astimezone(UTC).timestamp() * 1000)
    except Exception:
        return None


class ITHomeAdapter(BaseSourceAdapter):
    source_id: SourceId = "ithome"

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
        seen: set[str] = set()

        # 1) 官方 RSS（自带完整 HTML 正文段落与配图！）
        try:
            xml_text = await http.get_text("https://www.ithome.com/rss/", breaker=breaker)
            feed = feedparser.parse(xml_text)
            res.raw_snapshots.append({"endpoint": "ithome_rss", "entries": len(feed.entries)})
            for idx, entry in enumerate(feed.entries):
                title = str(entry.get("title") or "").strip()
                link = str(entry.get("link") or "").strip()
                if not title or not link:
                    continue
                nid = link.rstrip("/").rsplit("/", 1)[-1].replace(".htm", "")
                if nid in seen:
                    continue
                seen.add(nid)
                raw_desc = str(entry.get("summary") or entry.get("description") or "")
                body = extract_article_paragraphs(raw_desc, ("div", "body")) or raw_desc
                res.items.append(
                    RawCrawledItem(
                        source_id="ithome",
                        source_item_id=nid,
                        url=link,
                        title=title,
                        summary=(body[:200] if body else None),
                        body_html_or_text=body if body and len(body) >= 40 else None,
                        category_hint="tech",
                        published_raw=str(entry.get("published") or ""),
                        raw_heat=max(55_000, 260_000 - idx * 3_200),
                        raw_payload={"newsid": nid, "link": link},
                    )
                )
        except Exception as exc:
            res.errors.append(f"rss: {exc}")

        # 2) 移动站 JSON 时间游标分页接口（ot 毫秒时间戳向历史翻页）
        ot_ms = 0
        max_pages = max(2, (max_items - len(res.items)) // 22 + 3)
        for page_idx in range(min(max_pages, 45)):
            if len(res.items) >= max_items:
                break
            url = f"https://m.ithome.com/api/news/newslistpageget?Tag=&ot={ot_ms}&page=0"
            try:
                doc = await http.get_json(url, breaker=breaker, headers={"Referer": "https://m.ithome.com/"})
            except Exception as exc:
                res.errors.append(f"newslist p{page_idx}: {exc}")
                break
            rows = doc.get("Result") if isinstance(doc, dict) else None
            if not isinstance(rows, list) or not rows:
                break
            last_ms: int | None = None
            for node in rows:
                if not isinstance(node, dict) or node.get("isad") in (True, "True", 1):
                    continue
                nid = str(node.get("newsid") or "").strip()
                title = str(node.get("title") or "").strip()
                if not nid or not title:
                    continue
                order_str = str(node.get("orderdate") or node.get("postdate") or "")
                ms = _orderdate_to_ms(order_str)
                if ms is not None:
                    last_ms = ms if last_ms is None else min(last_ms, ms)
                if nid in seen:
                    continue
                seen.add(nid)
                wap_url = str(node.get("WapNewsUrl") or f"https://m.ithome.com/html/{nid}.htm")
                desc = str(node.get("description") or "").strip()
                img = str(node.get("image") or "").strip() or None
                cc = int(node.get("commentcount") or 0)
                hc = int(node.get("hitcount") or 0)
                heat = max(22_000, 120_000 - page_idx * 2_000 + cc * 280 + hc * 3)
                res.items.append(
                    RawCrawledItem(
                        source_id="ithome",
                        source_item_id=nid,
                        url=wap_url,
                        title=title,
                        summary=desc or None,
                        body_html_or_text=desc if len(desc) >= 65 else None,
                        image_url=img,
                        category_hint="tech",
                        published_raw=ms or order_str,
                        raw_heat=heat,
                        comment_count=cc,
                        raw_payload={"newsid": nid, "commentcount": cc, "hitcount": hc},
                    )
                )
                if len(res.items) >= max_items:
                    break
            if last_ms is None or last_ms == ot_ms:
                break
            ot_ms = last_ms - 1000

        # 3) 对缺少长文的头部高评文章补抓 HTML 正文
        targets = [it for it in res.items if not it.body_html_or_text or len(it.body_html_or_text) < 150][
            :enrich_limit
        ]

        async def _enrich(item: RawCrawledItem) -> None:
            try:
                html = await http.get_text(item.url, headers={"Referer": "https://m.ithome.com/"})
                body = extract_article_paragraphs(
                    html, ("div#paragraph", "div.post_content", "div.news-content", "article")
                )
                if body:
                    item.body_html_or_text = body
            except Exception:
                return

        if targets:
            await asyncio.gather(*(_enrich(t) for t in targets))

        if res.items:
            res.cursor_state["latest_newsid"] = res.items[0].source_item_id
        return res
