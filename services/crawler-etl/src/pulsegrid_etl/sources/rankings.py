"""中文主流实时热榜适配器组：百度热搜（baidu）、微博热搜（weibo）、知乎热榜（zhihu）。"""

from __future__ import annotations

import re
from urllib.parse import quote

from ..core.http import ResilientHttpClient
from ..core.models import RawCrawledItem, SourceId
from ..core.resilience import SourceCircuitBreaker
from .base import BaseSourceAdapter, SourceCrawlResult

# ── 1 · 百度热搜（多榜单：实时 / 财经 / 小说 / 电视剧 / 汽车 / 游戏）──────────
BAIDU_TABS: tuple[tuple[str, str], ...] = (
    ("realtime", "society"),
    ("finance", "finance"),
    ("car", "tech"),
    ("teleplay", "entertainment"),
    ("novel", "entertainment"),
    ("game", "tech"),
)


def _iter_baidu_entries(cards: list[object]) -> list[dict[str, object]]:
    out: list[dict[str, object]] = []
    for card in cards:
        if not isinstance(card, dict):
            continue
        c_list = card.get("content") or []
        for c in c_list:
            if not isinstance(c, dict):
                continue
            if isinstance(c.get("content"), list):
                for sub in c["content"]:
                    if isinstance(sub, dict):
                        out.append(sub)
            else:
                out.append(c)
    return out


class BaiduAdapter(BaseSourceAdapter):
    source_id: SourceId = "baidu"

    async def fetch(
        self,
        http: ResilientHttpClient,
        breaker: SourceCircuitBreaker,
        *,
        cursor: dict[str, object],
        max_items: int,
        enrich_limit: int,
    ) -> SourceCrawlResult:
        del enrich_limit
        res = SourceCrawlResult(source_id=self.source_id, cursor_state=dict(cursor))
        seen: set[str] = set()

        for tab, cat in BAIDU_TABS:
            if len(res.items) >= max_items:
                break
            api_url = f"https://top.baidu.com/api/board?platform=wise&tab={tab}"
            try:
                doc = await http.get_json(
                    api_url, breaker=breaker, headers={"Referer": "https://top.baidu.com/"}
                )
            except Exception as exc:
                res.errors.append(f"tab {tab}: {exc}")
                continue
            cards = (doc.get("data") or {}).get("cards") or []
            entries = _iter_baidu_entries(cards)
            res.raw_snapshots.append({"tab": tab, "count": len(entries)})

            rank_counter = 0
            for node in entries:
                word = str(node.get("word") or node.get("query") or "").strip()
                if not word or word in seen:
                    continue
                seen.add(word)
                is_top = bool(node.get("isTop"))
                if not is_top:
                    rank_counter += 1
                rank = (1 if is_top else rank_counter) if tab == "realtime" else None
                raw_score = str(node.get("hotScore") or "").strip()
                digits = re.sub(r"\D", "", raw_score)
                heat = int(digits) if digits else max(60_000, 950_000 - (rank_counter * 16_000))
                desc = str(node.get("desc") or "").strip() or None
                img = str(node.get("img") or "").strip() or None
                url = str(
                    node.get("rawUrl") or node.get("url") or f"https://www.baidu.com/s?wd={quote(word)}"
                )
                res.items.append(
                    RawCrawledItem(
                        source_id="baidu",
                        source_item_id=f"{tab}:{word}",
                        url=url,
                        title=word,
                        summary=desc,
                        body_html_or_text=f"百度热搜话题：{word}\n\n{desc}" if desc else None,
                        image_url=img if img and img.startswith("http") else None,
                        category_hint=cat,
                        raw_heat=heat,
                        rank=rank,
                        raw_payload={
                            "tab": tab,
                            "word": word,
                            "hotScore": raw_score,
                            "index": node.get("index"),
                        },
                    )
                )
                if len(res.items) >= max_items:
                    break

        if res.items:
            res.cursor_state["top_word"] = res.items[0].title
        return res


# ── 2 · 微博热搜（公开侧栏热搜 JSON 接口）────────────────────────────────────
class WeiboAdapter(BaseSourceAdapter):
    source_id: SourceId = "weibo"

    async def fetch(
        self,
        http: ResilientHttpClient,
        breaker: SourceCircuitBreaker,
        *,
        cursor: dict[str, object],
        max_items: int,
        enrich_limit: int,
    ) -> SourceCrawlResult:
        del enrich_limit
        res = SourceCrawlResult(source_id=self.source_id, cursor_state=dict(cursor))
        seen: set[str] = set()

        try:
            doc = await http.get_json(
                "https://weibo.com/ajax/side/hotSearch",
                breaker=breaker,
                headers={"Referer": "https://weibo.com/"},
            )
        except Exception as exc:
            res.errors.append(f"hotSearch: {exc}")
            return res

        data = doc.get("data") if isinstance(doc, dict) else None
        if not isinstance(data, dict):
            return res

        # 置顶政务热点 + 实时热搜 50 强
        hotgov = data.get("hotgov")
        if isinstance(hotgov, dict) and hotgov.get("word"):
            w = str(hotgov.get("word") or hotgov.get("name") or "").strip("# ")
            if w:
                seen.add(w)
                res.items.append(
                    RawCrawledItem(
                        source_id="weibo",
                        source_item_id=f"gov:{w}",
                        url=str(hotgov.get("url") or f"https://s.weibo.com/weibo?q={quote('#' + w + '#')}"),
                        title=w,
                        summary="微博热搜置顶要闻",
                        category_hint="politics",
                        raw_heat=1_350_000,
                        rank=1,
                        raw_payload=dict(hotgov),
                    )
                )

        realtime = data.get("realtime") or []
        res.raw_snapshots.append({"endpoint": "side/hotSearch", "realtime_count": len(realtime)})
        for idx, node in enumerate(realtime, start=1):
            if not isinstance(node, dict) or node.get("is_ad") == 1:
                continue
            word = str(node.get("note") or node.get("word") or "").strip()
            if not word or word in seen:
                continue
            seen.add(word)
            scheme = str(node.get("word_scheme") or f"#{word}#")
            num = int(node.get("num") or 0) or max(80_000, 1_200_000 - idx * 20_000)
            real_rank = int(node.get("realpos") or idx)
            label = str(node.get("label_name") or node.get("icon_desc") or "").strip()
            raw_cat = str(node.get("category") or "")
            summary = (
                f"微博实时热搜第 {real_rank} 位"
                + (f" · 标签【{label}】" if label else "")
                + (f" · 领域：{raw_cat}" if raw_cat else "")
            )
            res.items.append(
                RawCrawledItem(
                    source_id="weibo",
                    source_item_id=word,
                    url=f"https://s.weibo.com/weibo?q={quote(scheme)}",
                    title=word,
                    summary=summary,
                    body_html_or_text=f"话题：{scheme}\n{summary}\n实时搜索热度：{num:,}",
                    category_hint=raw_cat or "society",
                    raw_heat=num,
                    rank=real_rank,
                    raw_payload={
                        "word": word,
                        "num": num,
                        "realpos": real_rank,
                        "label": label,
                        "category": raw_cat,
                    },
                )
            )
            if len(res.items) >= max_items:
                break

        if res.items:
            res.cursor_state["top_word"] = res.items[0].title
        return res


# ── 3 · 知乎热榜（总榜 + 科技 / 数码 / 体育 / 影视 / 焦点 分榜）─────────────
ZHIHU_LISTS: tuple[tuple[str, str], ...] = (
    ("total", "society"),
    ("science", "tech"),
    ("digital", "tech"),
    ("focus", "society"),
    ("sport", "sports"),
    ("film", "entertainment"),
)


def _parse_zhihu_heat(detail_text: str, rank: int | None) -> int:
    # 例如 "1482 万热度" -> 14_820_000 -> 缩放到统一量纲
    m = re.search(r"(\d+(?:\.\d+)?)\s*万", detail_text)
    if m:
        return int(float(m.group(1)) * 1_000)
    digits = re.sub(r"\D", "", detail_text)
    if digits:
        return int(digits)
    return max(50_000, 900_000 - (rank or 25) * 15_000)


class ZhihuAdapter(BaseSourceAdapter):
    source_id: SourceId = "zhihu"

    async def fetch(
        self,
        http: ResilientHttpClient,
        breaker: SourceCircuitBreaker,
        *,
        cursor: dict[str, object],
        max_items: int,
        enrich_limit: int,
    ) -> SourceCrawlResult:
        del enrich_limit
        res = SourceCrawlResult(source_id=self.source_id, cursor_state=dict(cursor))
        seen: set[str] = set()

        for list_name, cat in ZHIHU_LISTS:
            if len(res.items) >= max_items:
                break
            url = f"https://api.zhihu.com/topstory/hot-lists/{list_name}?limit=50"
            try:
                doc = await http.get_json(
                    url, breaker=breaker, headers={"Referer": "https://www.zhihu.com/hot"}
                )
            except Exception as exc:
                res.errors.append(f"list {list_name}: {exc}")
                continue
            rows = doc.get("data") if isinstance(doc, dict) else None
            if not isinstance(rows, list):
                continue
            res.raw_snapshots.append({"list": list_name, "count": len(rows)})

            for idx, entry in enumerate(rows, start=1):
                if not isinstance(entry, dict):
                    continue
                target = entry.get("target") or {}
                if not isinstance(target, dict):
                    continue
                qid = str(target.get("id") or "").strip()
                title = str(target.get("title") or "").strip()
                if not qid or not title or qid in seen:
                    continue
                seen.add(qid)
                excerpt = str(target.get("excerpt") or "").strip()
                detail_text = str(entry.get("detail_text") or "")
                rank = idx if list_name == "total" else None
                heat = _parse_zhihu_heat(detail_text, rank)
                ans_cnt = int(target.get("answer_count") or 0)
                cmt_cnt = int(target.get("comment_count") or 0)

                thumb = None
                children = entry.get("children")
                if isinstance(children, list) and children and isinstance(children[0], dict):
                    thumb = str(children[0].get("thumbnail") or "").strip() or None

                author_obj = target.get("author")
                author = (
                    str(author_obj.get("name") or "").strip() or None
                    if isinstance(author_obj, dict)
                    else None
                )

                res.items.append(
                    RawCrawledItem(
                        source_id="zhihu",
                        source_item_id=qid,
                        url=f"https://www.zhihu.com/question/{qid}",
                        title=title,
                        summary=excerpt or (f"知乎热榜讨论 · {detail_text}" if detail_text else None),
                        body_html_or_text=(
                            f"{excerpt}\n\n讨论热度：{detail_text} · 回答数：{ans_cnt} · 评论数：{cmt_cnt}"
                            if excerpt
                            else None
                        ),
                        image_url=thumb if thumb and thumb.startswith("http") else None,
                        author=author,
                        category_hint=cat,
                        published_raw=target.get("created"),
                        raw_heat=heat,
                        rank=rank,
                        comment_count=ans_cnt + cmt_cnt,
                        raw_payload={"id": qid, "detail_text": detail_text, "answer_count": ans_cnt},
                    )
                )
                if len(res.items) >= max_items:
                    break

        if res.items:
            res.cursor_state["top_qid"] = res.items[0].source_item_id
        return res
