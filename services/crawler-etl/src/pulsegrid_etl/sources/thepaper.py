"""澎湃新闻（thepaper）采集适配器：右侧实时热榜 + 8 大频道历史游标分页 + 移动站正文抽取。"""

from __future__ import annotations

import asyncio
import json
import re

from ..core.http import ResilientHttpClient
from ..core.models import RawCrawledItem, SourceId
from ..core.resilience import SourceCircuitBreaker
from .base import BaseSourceAdapter, SourceCrawlResult, extract_article_paragraphs

# 频道 ID → 分类映射
THEPAPER_CHANNELS: tuple[tuple[str, str], ...] = (
    ("25950", "politics"),  # 时事 / 中国政库
    ("25951", "finance"),  # 财经
    ("119908", "tech"),  # 澎湃科技
    ("25462", "world"),  # 国际 / 澎湃世界观
    ("25429", "society"),  # 社会 / 直击现场
    ("25952", "society"),  # 思想市场
    ("25953", "society"),  # 生活 / 文旅
    ("25428", "politics"),  # 人事风向 / 打虎记
)

_NEXT_DATA_RE = re.compile(r'<script id="__NEXT_DATA__" type="application/json">(.*?)</script>', re.S)


def _parse_cn_int(val: object) -> int:
    """兼容澎湃热门稿件中的中文数字格式，如 '1.2万'、'980+'、''。"""
    if val is None:
        return 0
    if isinstance(val, (int, float)):
        return max(0, int(val))
    s = str(val).strip().replace(",", "").replace("+", "")
    if not s:
        return 0
    m_wan = re.match(r"^(\d+(?:\.\d+)?)\s*[万wW]", s)
    if m_wan:
        return int(float(m_wan.group(1)) * 10_000)
    m_num = re.match(r"^(\d+(?:\.\d+)?)", s)
    return int(float(m_num.group(1))) if m_num else 0


def _item_from_node(
    node: dict[str, object], *, rank: int | None, category_hint: str
) -> RawCrawledItem | None:
    cont_id = str(node.get("contId") or "").strip()
    title = str(node.get("name") or "").strip()
    if not cont_id or not title:
        return None
    url = str(node.get("link") or "").strip() or f"https://www.thepaper.cn/newsDetail_forward_{cont_id}"
    pic = str(node.get("pic") or node.get("smallPic") or node.get("sharePic") or "").strip() or None
    author = str(node.get("trackAuthor") or "").strip() or None

    praise = _parse_cn_int(node.get("praiseTimes"))
    inter = _parse_cn_int(node.get("interactionNum"))
    # 综合热度：热榜位次优先赋予阶梯热度，流式频道结合点赞与评论互动计算
    if rank is not None:
        raw_heat = max(80_000, 980_000 - (rank - 1) * 28_000 + praise * 25 + inter * 80)
    else:
        raw_heat = 25_000 + praise * 45 + inter * 120

    node_info = node.get("nodeInfo")
    summary_parts: list[str] = []
    if isinstance(node_info, dict) and node_info.get("name"):
        summary_parts.append(f"栏目：{node_info['name']}")
        if node_info.get("desc"):
            summary_parts.append(str(node_info["desc"]))
    tags = node.get("tagList")
    if isinstance(tags, list) and tags:
        tag_names = [str(t.get("tag")) for t in tags if isinstance(t, dict) and t.get("tag")]
        if tag_names:
            summary_parts.append("标签：" + "、".join(tag_names[:6]))

    pub_raw = node.get("pubTimeLong") or node.get("publishTime")
    return RawCrawledItem(
        source_id="thepaper",
        source_item_id=cont_id,
        url=url,
        title=title,
        summary=" · ".join(summary_parts) if summary_parts else None,
        image_url=pic,
        author=author,
        category_hint=category_hint,
        published_raw=pub_raw if isinstance(pub_raw, (str, int, float)) else None,
        raw_heat=raw_heat,
        rank=rank,
        comment_count=inter,
        raw_payload={"contId": cont_id, "name": title, "praiseTimes": praise, "interactionNum": inter},
    )


class ThePaperAdapter(BaseSourceAdapter):
    source_id: SourceId = "thepaper"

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

        # 1) 首页右侧实时热榜与精选栏
        try:
            sb = await http.get_json(
                "https://cache.thepaper.cn/contentapi/wwwIndex/rightSidebar",
                breaker=breaker,
                headers={"Referer": "https://www.thepaper.cn/"},
            )
            data = sb.get("data") if isinstance(sb, dict) else {}
            if isinstance(data, dict):
                hot_list = data.get("hotNews") or []
                res.raw_snapshots.append({"endpoint": "rightSidebar", "hot_count": len(hot_list)})
                for idx, node in enumerate(hot_list, start=1):
                    if isinstance(node, dict):
                        it = _item_from_node(node, rank=idx, category_hint="society")
                        if it and it.source_item_id not in seen:
                            seen.add(it.source_item_id or "")
                            res.items.append(it)
                for extra_key, cat in (
                    ("financialInformationNews", "finance"),
                    ("editorHandpicked", "society"),
                    ("morningEveningNews", "politics"),
                ):
                    for node in data.get(extra_key) or []:
                        if isinstance(node, dict) and len(res.items) < max_items:
                            it = _item_from_node(node, rank=None, category_hint=cat)
                            if it and it.source_item_id not in seen:
                                seen.add(it.source_item_id or "")
                                res.items.append(it)
        except Exception as exc:
            res.errors.append(f"rightSidebar: {exc}")

        # 2) 多频道 startTime 游标深度分页（支撑千条级真实新闻采集）
        per_channel_target = max(30, (max_items - len(res.items)) // len(THEPAPER_CHANNELS) + 25)
        for ch_id, cat in THEPAPER_CHANNELS:
            if len(res.items) >= max_items:
                break
            start_time: int | None = None
            collected_ch = 0
            for _page in range(12):
                if collected_ch >= per_channel_target or len(res.items) >= max_items:
                    break
                try:
                    payload = {
                        "channelId": ch_id,
                        "excludeContIds": [],
                        "listRecommendIds": [],
                        "pageSize": 50,
                        "startTime": start_time,
                    }
                    doc = await http.post_json(
                        "https://api.thepaper.cn/contentapi/nodeCont/getByChannelId",
                        payload,
                        breaker=breaker,
                        headers={"Referer": "https://www.thepaper.cn/"},
                    )
                except Exception as exc:
                    res.errors.append(f"channel {ch_id}: {exc}")
                    break
                ch_data = doc.get("data") if isinstance(doc, dict) else None
                if not isinstance(ch_data, dict):
                    break
                nodes = ch_data.get("list") or []
                if not nodes:
                    break
                for node in nodes:
                    if isinstance(node, dict):
                        it = _item_from_node(node, rank=None, category_hint=cat)
                        if it and it.source_item_id not in seen:
                            seen.add(it.source_item_id or "")
                            res.items.append(it)
                            collected_ch += 1
                            if len(res.items) >= max_items:
                                break
                if not ch_data.get("hasNext") or not ch_data.get("startTime"):
                    break
                start_time = int(ch_data["startTime"])
            res.cursor_state[f"ch_{ch_id}_last_start"] = start_time

        # 3) 对热榜前列与采样条目抓取移动站全文正文（非结构化语料）
        targets = [
            it for it in res.items if it.source_item_id and it.url.startswith("https://www.thepaper.cn/")
        ][:enrich_limit]

        async def _enrich(item: RawCrawledItem) -> None:
            try:
                html = await http.get_text(
                    f"https://m.thepaper.cn/newsDetail_forward_{item.source_item_id}",
                    headers={"Referer": "https://m.thepaper.cn/"},
                )
                m = _NEXT_DATA_RE.search(html)
                if m:
                    nd = json.loads(m.group(1))
                    detail = (
                        nd.get("props", {})
                        .get("pageProps", {})
                        .get("detailData", {})
                        .get("contentDetail", {})
                    )
                    if isinstance(detail, dict):
                        raw_html = str(detail.get("content") or detail.get("txt") or "")
                        body = extract_article_paragraphs(raw_html, ("div",))
                        if body:
                            item.body_html_or_text = body
                        if detail.get("summary") and not item.summary:
                            item.summary = str(detail["summary"]).strip()
                        if detail.get("author") and not item.author:
                            item.author = str(detail["author"]).strip()
                if not item.body_html_or_text:
                    item.body_html_or_text = extract_article_paragraphs(
                        html, ("div.index_cententWrap__Jv8jK", "article", "main")
                    )
            except Exception:
                return

        if targets:
            await asyncio.gather(*(_enrich(t) for t in targets))

        if res.items:
            res.cursor_state["latest_cont_id"] = res.items[0].source_item_id
        return res
