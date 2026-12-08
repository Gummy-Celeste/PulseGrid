"""全球新闻与科技社区适配器：BBC News（含 BBC 中文 + 全球多频道 RSS）与 Hacker News（Firebase Top + Algolia 深度分页 + 评论抽样）。"""

from __future__ import annotations

import asyncio

import feedparser

from ..core.http import ResilientHttpClient
from ..core.models import RawCrawledItem, SourceId
from ..core.resilience import SourceCircuitBreaker
from .base import BaseSourceAdapter, SourceCrawlResult, extract_article_paragraphs

# ── 1 · BBC News（BBC 中文简体 + 全球 6 大频道 RSS）──────────────────────────
BBC_FEEDS: tuple[tuple[str, str, str], ...] = (
    ("zhongwen_simp", "https://feeds.bbci.co.uk/zhongwen/simp/rss.xml", "world"),
    ("world", "https://feeds.bbci.co.uk/news/world/rss.xml", "world"),
    ("asia", "https://feeds.bbci.co.uk/news/world/asia/rss.xml", "world"),
    ("business", "https://feeds.bbci.co.uk/news/business/rss.xml", "finance"),
    ("technology", "https://feeds.bbci.co.uk/news/technology/rss.xml", "tech"),
    ("science", "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml", "tech"),
    ("health", "https://feeds.bbci.co.uk/news/health/rss.xml", "society"),
)


class BBCAdapter(BaseSourceAdapter):
    source_id: SourceId = "bbc"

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

        for feed_key, feed_url, cat in BBC_FEEDS:
            if len(res.items) >= max_items:
                break
            try:
                xml_text = await http.get_text(feed_url, breaker=breaker)
            except Exception as exc:
                res.errors.append(f"feed {feed_key}: {exc}")
                continue
            parsed = feedparser.parse(xml_text)
            res.raw_snapshots.append({"feed": feed_key, "entries": len(parsed.entries)})

            for idx, entry in enumerate(parsed.entries):
                title = str(entry.get("title") or "").strip()
                link = str(entry.get("link") or "").strip()
                if not title or not link or link in seen:
                    continue
                seen.add(link)
                guid = str(entry.get("id") or link)
                summary = str(entry.get("summary") or entry.get("description") or "").strip()

                thumb = None
                thumbs = entry.get("media_thumbnail")
                if isinstance(thumbs, list) and thumbs and isinstance(thumbs[0], dict):
                    thumb = str(thumbs[0].get("url") or "").strip() or None

                # BBC 中文频道赋予略高权重便于跨语种话题观察
                base_heat = 190_000 if feed_key == "zhongwen_simp" else 135_000
                heat = max(28_000, base_heat - idx * 2_400)
                res.items.append(
                    RawCrawledItem(
                        source_id="bbc",
                        source_item_id=guid.rsplit("/", 1)[-1],
                        url=link,
                        title=title,
                        summary=summary or None,
                        body_html_or_text=summary if len(summary) >= 60 else None,
                        image_url=thumb,
                        author="BBC News",
                        category_hint=cat,
                        published_raw=str(entry.get("published") or ""),
                        raw_heat=heat,
                        raw_payload={"feed": feed_key, "guid": guid},
                    )
                )
                if len(res.items) >= max_items:
                    break

        # 对前若干篇 BBC 报道抓取正文段落
        targets = res.items[: min(enrich_limit, 25)]

        async def _enrich(item: RawCrawledItem) -> None:
            try:
                html = await http.get_text(item.url)
                body = extract_article_paragraphs(html, ("main article", "article", "main"))
                if body:
                    item.body_html_or_text = body
            except Exception:
                return

        if targets:
            await asyncio.gather(*(_enrich(t) for t in targets))

        if res.items:
            res.cursor_state["latest_url"] = res.items[0].url
        return res


# ── 2 · Hacker News（Firebase 实时排名 + Algolia 批量检索 + 热门评论抽样）───
class HackerNewsAdapter(BaseSourceAdapter):
    source_id: SourceId = "hackernews"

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
        rank_map: dict[str, int] = {}

        # 1) Firebase 实时 Top Stories 位次映射
        try:
            top_ids = await http.get_json(
                "https://hacker-news.firebaseio.com/v0/topstories.json",
                breaker=breaker,
            )
            if isinstance(top_ids, list):
                for idx, sid in enumerate(top_ids[:100], start=1):
                    rank_map[str(sid)] = idx
                res.raw_snapshots.append({"endpoint": "topstories.json", "top_count": len(top_ids)})
        except Exception as exc:
            res.errors.append(f"topstories: {exc}")

        def _ingest_algolia_hits(hits: list[object], *, is_front: bool) -> None:
            for hit in hits:
                if not isinstance(hit, dict) or len(res.items) >= max_items:
                    continue
                oid = str(hit.get("objectID") or "").strip()
                title = str(hit.get("title") or "").strip()
                if not oid or not title or oid in seen:
                    continue
                seen.add(oid)
                url = str(hit.get("url") or f"https://news.ycombinator.com/item?id={oid}").strip()
                points = int(hit.get("points") or 0)
                comments = int(hit.get("num_comments") or 0)
                rank = rank_map.get(oid)
                if rank is not None:
                    heat = max(90_000, 820_000 - (rank - 1) * 7_000 + points * 300 + comments * 400)
                else:
                    heat = max(12_000, 18_000 + points * 420 + comments * 550 + (45_000 if is_front else 0))
                story_text = str(hit.get("story_text") or "").strip()
                clean_body = extract_article_paragraphs(story_text, ("body",)) if story_text else None
                res.items.append(
                    RawCrawledItem(
                        source_id="hackernews",
                        source_item_id=oid,
                        url=url,
                        title=title,
                        summary=(
                            clean_body[:220]
                            if clean_body
                            else f"Hacker News Discussion · {points} points · {comments} comments"
                        ),
                        body_html_or_text=clean_body
                        or f"Hacker News Thread: https://news.ycombinator.com/item?id={oid}\nPoints: {points} · Comments: {comments}",
                        author=str(hit.get("author") or "").strip() or None,
                        category_hint="tech",
                        published_raw=hit.get("created_at_i") or hit.get("created_at"),
                        raw_heat=heat,
                        rank=rank,
                        comment_count=comments,
                        raw_payload={"objectID": oid, "points": points, "num_comments": comments},
                    )
                )

        # 2) Front Page + 高赞热门榜单 + 按时间分页流
        endpoints = [
            ("https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=100", True),
            (
                "https://hn.algolia.com/api/v1/search?tags=story&numericFilters=points>25&hitsPerPage=100&page=0",
                False,
            ),
            (
                "https://hn.algolia.com/api/v1/search?tags=story&numericFilters=points>25&hitsPerPage=100&page=1",
                False,
            ),
        ]
        max_date_pages = max(2, (max_items - 200) // 95 + 2)
        for p in range(min(max_date_pages, 12)):
            endpoints.append(
                (f"https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=100&page={p}", False)
            )

        for ep_url, is_front in endpoints:
            if len(res.items) >= max_items:
                break
            try:
                doc = await http.get_json(ep_url, breaker=breaker)
                hits = doc.get("hits") if isinstance(doc, dict) else None
                if isinstance(hits, list):
                    _ingest_algolia_hits(hits, is_front=is_front)
            except Exception as exc:
                res.errors.append(f"algolia: {exc}")
                break

        # 3) 对评论活跃的前若干个讨论帖抽样真实高赞评论（填入 comments_sample 供 Inspector 原文页签展示）
        hot_threads = [it for it in res.items if it.comment_count >= 5 and it.source_item_id][
            : min(enrich_limit, 20)
        ]

        async def _sample_comments(item: RawCrawledItem) -> None:
            try:
                c_doc = await http.get_json(
                    f"https://hn.algolia.com/api/v1/search?tags=comment,story_{item.source_item_id}&hitsPerPage=4"
                )
                hits = c_doc.get("hits") if isinstance(c_doc, dict) else []
                for h in hits or []:
                    if not isinstance(h, dict):
                        continue
                    author = str(h.get("author") or "anon")
                    txt = extract_article_paragraphs(str(h.get("comment_text") or ""), ("body",))
                    if txt:
                        item.comments_sample.append(f"@{author}: {txt[:240]}")
            except Exception:
                return

        if hot_threads:
            await asyncio.gather(*(_sample_comments(t) for t in hot_threads))

        if res.items:
            res.cursor_state["latest_oid"] = res.items[0].source_item_id
        return res
