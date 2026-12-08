"""36氪（kr36）采集适配器：实时热榜（hotRankList）+ 7×24 快讯流深度游标分页（每条自带完整非结构化正文）。"""

from __future__ import annotations

import time
from urllib.parse import parse_qs, unquote, urlparse

from ..core.http import ResilientHttpClient
from ..core.models import RawCrawledItem, SourceId
from ..core.resilience import SourceCircuitBreaker
from .base import BaseSourceAdapter, SourceCrawlResult


def _extract_kr_url(item_id: str, route: str | None, *, is_newsflash: bool) -> str:
    if route and "url=" in route:
        parsed = parse_qs(urlparse(route).query)
        raw = parsed.get("url", [""])[0]
        if raw:
            decoded = unquote(raw)
            if decoded.startswith(("http://", "https://")):
                return decoded
    return f"https://36kr.com/{'newsflashes' if is_newsflash else 'p'}/{item_id}"


class Kr36Adapter(BaseSourceAdapter):
    source_id: SourceId = "kr36"

    async def fetch(
        self,
        http: ResilientHttpClient,
        breaker: SourceCircuitBreaker,
        *,
        cursor: dict[str, object],
        max_items: int,
        enrich_limit: int,
    ) -> SourceCrawlResult:
        del enrich_limit  # 36氪快讯接口已内联完整正文
        res = SourceCrawlResult(source_id=self.source_id, cursor_state=dict(cursor))
        seen: set[str] = set()
        now_ms = int(time.time() * 1000)

        # 1) 36氪实时热榜（带真实排名）
        try:
            hot_doc = await http.post_json(
                "https://gateway.36kr.com/api/mis/nav/home/nav/rank/hot",
                {"partner_id": "wap", "param": {"siteId": 1, "platformId": 2}, "timestamp": now_ms},
                breaker=breaker,
                headers={"Origin": "https://m.36kr.com", "Referer": "https://m.36kr.com/"},
            )
            hot_list = (hot_doc.get("data") or {}).get("hotRankList") or []
            res.raw_snapshots.append({"endpoint": "rank/hot", "count": len(hot_list)})
            for rank_idx, entry in enumerate(hot_list, start=1):
                if not isinstance(entry, dict):
                    continue
                tm = entry.get("templateMaterial") or {}
                if not isinstance(tm, dict):
                    continue
                item_id = str(tm.get("itemId") or entry.get("itemId") or "").strip()
                title = str(tm.get("widgetTitle") or "").strip()
                if not item_id or not title or item_id in seen:
                    continue
                seen.add(item_id)
                stat_read = int(tm.get("statRead") or 0)
                stat_comment = int(tm.get("statComment") or 0)
                stat_praise = int(tm.get("statPraise") or tm.get("statCollect") or 0)
                heat = max(75_000, 620_000 - (rank_idx - 1) * 14_000 + stat_read * 2 + stat_praise * 50)
                img = str(tm.get("widgetImage") or "").strip() or None
                summary = str(tm.get("summary") or tm.get("widgetContent") or "").strip() or None
                res.items.append(
                    RawCrawledItem(
                        source_id="kr36",
                        source_item_id=item_id,
                        url=f"https://36kr.com/p/{item_id}",
                        title=title,
                        summary=summary,
                        body_html_or_text=summary if summary and len(summary) >= 50 else None,
                        image_url=img,
                        author=str(tm.get("authorName") or "").strip() or None,
                        category_hint="tech",
                        published_raw=tm.get("publishTime"),
                        raw_heat=heat,
                        rank=rank_idx,
                        comment_count=stat_comment,
                        raw_payload={"itemId": item_id, "rank": rank_idx, "statRead": stat_read},
                    )
                )
        except Exception as exc:
            res.errors.append(f"hotRank: {exc}")

        # 2) 7×24 快讯流深度游标分页（pageCallback）
        page_event = 0
        page_callback: str | None = None
        max_pages = max(2, (max_items - len(res.items)) // 45 + 3)

        for _page in range(min(max_pages, 30)):
            if len(res.items) >= max_items:
                break
            param: dict[str, object] = {"pageSize": 50, "pageEvent": page_event, "siteId": 1, "platformId": 2}
            if page_callback:
                param["pageCallback"] = page_callback
            try:
                doc = await http.post_json(
                    "https://gateway.36kr.com/api/mis/nav/newsflash/flow",
                    {"partner_id": "wap", "param": param, "timestamp": int(time.time() * 1000)},
                    breaker=breaker,
                    headers={"Origin": "https://m.36kr.com", "Referer": "https://m.36kr.com/newsflashes"},
                )
            except Exception as exc:
                res.errors.append(f"newsflash p{_page}: {exc}")
                break
            data = doc.get("data") if isinstance(doc, dict) else None
            if not isinstance(data, dict):
                break
            item_list = data.get("itemList") or []
            if not item_list:
                break
            for idx, entry in enumerate(item_list):
                if not isinstance(entry, dict):
                    continue
                tm = entry.get("templateMaterial") or {}
                if not isinstance(tm, dict):
                    continue
                item_id = str(tm.get("itemId") or entry.get("itemId") or "").strip()
                title = str(tm.get("widgetTitle") or "").strip()
                body = str(tm.get("widgetContent") or "").strip()
                if not item_id or not title or item_id in seen:
                    continue
                seen.add(item_id)
                url = f"https://36kr.com/newsflashes/{item_id}"
                ext_url = _extract_kr_url(item_id, str(tm.get("sourceUrlRoute") or ""), is_newsflash=True)
                full_md = f"{body}\n\n原文线索：{ext_url}" if body and ext_url != url else body
                cat = (
                    "finance"
                    if any(k in title for k in ("融资", "IPO", "股", "基金", "营收", "财报", "亿元", "银行"))
                    else "tech"
                )
                heat = max(20_000, 145_000 - _page * 3_800 - idx * 60)
                res.items.append(
                    RawCrawledItem(
                        source_id="kr36",
                        source_item_id=item_id,
                        url=url,
                        title=title,
                        summary=body[:220] if body else None,
                        body_html_or_text=full_md or None,
                        category_hint=cat,
                        published_raw=tm.get("publishTime"),
                        raw_heat=heat,
                        raw_payload={"itemId": item_id, "publishTime": tm.get("publishTime")},
                    )
                )
                if len(res.items) >= max_items:
                    break
            if not data.get("hasNextPage") or not data.get("pageCallback"):
                break
            page_event = 1
            page_callback = str(data["pageCallback"])

        if res.items:
            res.cursor_state["latest_item_id"] = res.items[0].source_item_id
        return res
