"""NLP 与文本特征工程（离线确定性运行）：
· HTML 剥离与 Unicode NFKC 归一化
· 多格式时间解析统一为 UTC ISO-8601
· jieba 中文分词 + 中英双语停用词过滤
· 64-bit SimHash 与 SHA-256 内容指纹
· 领域分类推断与含否定词/程度副词修正的多维情感极性计算
"""

from __future__ import annotations

import email.utils
import hashlib
import html
import re
import unicodedata
from datetime import UTC, datetime, timedelta, timezone

import jieba
from bs4 import BeautifulSoup

from ..core.models import Category, SentimentLabel

# 静默初始化 jieba 词典，避免标准错误输出干扰结构化日志
jieba.setLogLevel(20)

_CN_TZ = timezone(timedelta(hours=8))
_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"\s+")
_WORD_RE = re.compile(r"[\u4e00-\u9fff]{2,}|[a-zA-Z0-9][a-zA-Z0-9+#.-]{0,24}")

STOPWORDS: frozenset[str] = frozenset(
    {
        "的",
        "了",
        "和",
        "是",
        "在",
        "就",
        "都",
        "而",
        "及",
        "与",
        "着",
        "或",
        "一个",
        "没有",
        "我们",
        "你们",
        "他们",
        "是否",
        "如何",
        "怎么",
        "什么",
        "哪些",
        "为什么",
        "看待",
        "评价",
        "回应",
        "表示",
        "称",
        "记者",
        "报道",
        "消息",
        "新闻",
        "今日",
        "近日",
        "目前",
        "其中",
        "以及",
        "通过",
        "进行",
        "相关",
        "工作",
        "发布",
        "显示",
        "获悉",
        "关注",
        "引发",
        "成为",
        "可以",
        "可能",
        "这个",
        "那个",
        "自己",
        "因为",
        "所以",
        "如果",
        "但",
        "并",
        "对",
        "为",
        "被",
        "将",
        "已",
        "有",
        "上",
        "下",
        "中",
        "年",
        "月",
        "日",
        "时",
        "分",
        "the",
        "and",
        "for",
        "that",
        "this",
        "with",
        "from",
        "are",
        "was",
        "were",
        "will",
        "have",
        "has",
        "had",
        "not",
        "but",
        "what",
        "when",
        "where",
        "who",
        "why",
        "how",
        "into",
        "over",
        "after",
        "before",
        "new",
        "news",
        "says",
        "said",
        "about",
        "more",
        "than",
        "its",
        "their",
        "your",
        "our",
        "out",
        "can",
    }
)

# 情感词典（覆盖社会舆情、财经、科技与国际高频极性词，离线零依赖稳定运行）
POS_WORDS: dict[str, float] = {
    "突破": 1.4,
    "创新": 1.1,
    "增长": 1.0,
    "获批": 0.9,
    "成功": 1.2,
    "夺冠": 1.4,
    "利好": 1.3,
    "提升": 0.8,
    "领先": 1.0,
    "大涨": 1.2,
    "回暖": 1.0,
    "复苏": 1.1,
    "落地": 0.6,
    "表彰": 1.1,
    "救出": 1.3,
    "获救": 1.4,
    "优胜": 1.0,
    "突破性": 1.5,
    "丰收": 1.1,
    "减免": 0.9,
    "补贴": 0.8,
    "开源": 0.7,
    "升级": 0.6,
    "稳健": 0.9,
    "繁荣": 1.1,
    "合作": 0.7,
    "达成": 0.7,
    "守护": 0.9,
    "点赞": 1.0,
    "好评": 1.1,
    "向好": 1.0,
    "新高": 1.1,
    "盈利": 1.0,
    "攻克": 1.3,
    "圆满": 1.2,
    "breakthrough": 1.4,
    "success": 1.2,
    "growth": 1.0,
    "win": 1.1,
    "surge": 0.7,
    "launch": 0.5,
    "improve": 0.9,
    "record": 0.6,
    "safe": 0.8,
    "rescue": 1.2,
    "approved": 0.9,
    "open": 0.4,
}

NEG_WORDS: dict[str, float] = {
    "事故": -1.5,
    "遇难": -1.8,
    "死亡": -1.7,
    "伤亡": -1.7,
    "被查": -1.3,
    "落马": -1.4,
    "违纪": -1.3,
    "违法": -1.4,
    "欺诈": -1.5,
    "造假": -1.6,
    "暴跌": -1.4,
    "亏损": -1.2,
    "裁员": -1.2,
    "破产": -1.6,
    "坍塌": -1.7,
    "爆炸": -1.7,
    "火灾": -1.5,
    "冲突": -1.3,
    "袭击": -1.6,
    "制裁": -1.1,
    "争议": -0.9,
    "质疑": -0.9,
    "曝光": -0.8,
    "违规": -1.2,
    "罚款": -1.1,
    "召回": -1.1,
    "故障": -1.1,
    "宕机": -1.2,
    "泄露": -1.4,
    "漏洞": -1.2,
    "侵权": -1.2,
    "投诉": -1.0,
    "维权": -0.9,
    "危机": -1.4,
    "警告": -0.9,
    "受灾": -1.4,
    "暴雨": -0.7,
    "地震": -1.3,
    "中毒": -1.5,
    "停牌": -0.8,
    "退市": -1.4,
    "谣言": -1.1,
    "crash": -1.4,
    "crisis": -1.4,
    "attack": -1.6,
    "killed": -1.8,
    "dead": -1.7,
    "layoff": -1.2,
    "layoffs": -1.2,
    "breach": -1.4,
    "vulnerability": -1.2,
    "fraud": -1.5,
    "fail": -1.1,
    "war": -1.5,
    "sanction": -1.1,
    "lawsuit": -1.1,
    "outage": -1.2,
    "ban": -1.0,
    "scam": -1.5,
    "fine": -1.0,
}

NEGATIONS: frozenset[str] = frozenset(
    {"不", "没", "没有", "未", "并非", "勿", "莫", "无", "否", "not", "no", "never", "without"}
)
INTENSIFIERS: dict[str, float] = {
    "极": 1.4,
    "极其": 1.5,
    "严重": 1.45,
    "重大": 1.35,
    "大幅": 1.3,
    "骤": 1.4,
    "暴": 1.4,
    "全面": 1.25,
    "非常": 1.3,
    "高度": 1.2,
    "惨重": 1.5,
    "massive": 1.4,
    "critical": 1.4,
    "severe": 1.45,
}

CATEGORY_RULES: tuple[tuple[Category, tuple[str, ...]], ...] = (
    (
        "tech",
        (
            "芯片",
            "人工智能",
            "大模型",
            "AI",
            "量子",
            "算法",
            "软件",
            "开源",
            "鸿蒙",
            "苹果",
            "华为",
            "英伟达",
            "机器人",
            "航天",
            "卫星",
            "5G",
            "6G",
            "算力",
            "科技",
            "手机",
            "open",
            "llm",
            "gpu",
            "linux",
            "rust",
            "python",
        ),
    ),
    (
        "finance",
        (
            "股市",
            "A股",
            "港股",
            "美股",
            "基金",
            "银行",
            "央行",
            "利率",
            "通胀",
            "财报",
            "营收",
            "IPO",
            "融资",
            "市值",
            "房价",
            "关税",
            "经济",
            "债券",
            "汇率",
            "亿元",
            "market",
            "bank",
            "stock",
            "economy",
            "tariff",
        ),
    ),
    (
        "politics",
        (
            "国务院",
            "中央",
            "总书记",
            "全国人大",
            "政协",
            "外交部",
            "国防部",
            "政策",
            "反腐",
            "被查",
            "双开",
            "违纪",
            "干部",
            "政府",
            "法案",
            "法规",
        ),
    ),
    (
        "world",
        (
            "美国",
            "俄罗斯",
            "乌克兰",
            "中东",
            "以色列",
            "伊朗",
            "欧盟",
            "联合国",
            "北约",
            "日本",
            "韩国",
            "总统",
            "首相",
            "白宫",
            "外媒",
            "国际",
            "ukraine",
            "israel",
            "gaza",
            "trump",
            "eu",
            "nato",
        ),
    ),
    (
        "sports",
        ("比赛", "联赛", "欧冠", "NBA", "世界杯", "奥运", "国足", "夺冠", "男篮", "女排", "运动员", "决赛"),
    ),
    ("entertainment", ("电影", "票房", "电视剧", "综艺", "演唱会", "明星", "导演", "热播", "动漫", "游戏")),
)


def strip_html(raw: str | None) -> str:
    """剥离 HTML 标签、解码实体并归一化空白与全半角编码（NFKC）。"""
    if not raw:
        return ""
    unescaped = html.unescape(raw)
    if "<" in unescaped and ">" in unescaped:
        soup = BeautifulSoup(unescaped, "html.parser")
        for bad in soup(["script", "style", "noscript"]):
            bad.decompose()
        for blk in soup.find_all(["p", "div", "br", "li", "h1", "h2", "h3", "h4", "tr"]):
            blk.append(" ")
        text = soup.get_text("")
    else:
        text = _TAG_RE.sub(" ", unescaped)
    norm = unicodedata.normalize("NFKC", text)
    return _WS_RE.sub(" ", norm).strip()


def normalize_markdown_body(raw: str | None, comments: list[str] | None = None) -> str | None:
    """将原始 HTML/文本清洗为结构化段落的 Markdown 语料，并附加评论抽样章节。"""
    if not raw and not comments:
        return None
    body_text = ""
    if raw:
        unescaped = html.unescape(raw)
        if "<p" in unescaped.lower() or "<div" in unescaped.lower() or "<br" in unescaped.lower():
            soup = BeautifulSoup(unescaped, "html.parser")
            for bad in soup(["script", "style", "noscript"]):
                bad.decompose()
            blocks = [
                _WS_RE.sub(" ", unicodedata.normalize("NFKC", el.get_text(" ", strip=True))).strip()
                for el in soup.find_all(["p", "h2", "h3", "blockquote", "li"])
            ]
            blocks = [b for b in blocks if len(b) >= 4]
            body_text = "\n\n".join(blocks) if blocks else strip_html(unescaped)
        else:
            lines = [
                _WS_RE.sub(" ", unicodedata.normalize("NFKC", ln)).strip() for ln in unescaped.splitlines()
            ]
            body_text = "\n\n".join(ln for ln in lines if ln)

    if comments:
        sample_md = "\n".join(f"- {strip_html(c)}" for c in comments[:8] if strip_html(c))
        if sample_md:
            body_text = f"{body_text}\n\n## 评论抽样\n\n{sample_md}".strip()

    return body_text if len(body_text) >= 12 else None


def parse_utc_iso(raw: str | int | float | None, fallback_now: datetime | None = None) -> str:
    """将毫秒/秒时间戳、RFC-2822、ISO-8601 或北京时间字符串统一转换为 UTC ISO-8601。"""
    now = fallback_now or datetime.now(UTC)
    dt: datetime | None = None

    if isinstance(raw, (int, float)) or (isinstance(raw, str) and raw.strip().isdigit()):
        val = float(raw)
        if val > 1e11:  # 毫秒
            val /= 1000.0
        if 9e8 < val < 4e9:
            dt = datetime.fromtimestamp(val, tz=UTC)
    elif isinstance(raw, str) and raw.strip():
        s = raw.strip()
        # 1) ISO-8601
        try:
            cand = datetime.fromisoformat(s.replace("Z", "+00:00"))
            dt = cand.replace(tzinfo=_CN_TZ).astimezone(UTC) if cand.tzinfo is None else cand.astimezone(UTC)
        except Exception:
            dt = None
        # 2) RFC-2822（RSS pubDate）
        if dt is None:
            try:
                cand = email.utils.parsedate_to_datetime(s)
                dt = cand.replace(tzinfo=UTC) if cand.tzinfo is None else cand.astimezone(UTC)
            except Exception:
                dt = None
        # 3) 常见中文日期格式
        if dt is None:
            for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y/%m/%d %H:%M:%S"):
                try:
                    dt = datetime.strptime(s, fmt).replace(tzinfo=_CN_TZ).astimezone(UTC)
                    break
                except ValueError:
                    continue

    if dt is None or dt > now + timedelta(minutes=10):
        dt = now
    return dt.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def tokenize(text: str) -> list[str]:
    """中英混合分词 + 停用词过滤，输出高质量语义词元序列。"""
    if not text:
        return []
    lowered = unicodedata.normalize("NFKC", text).lower()
    raw_tokens = jieba.lcut(lowered, cut_all=False)
    out: list[str] = []
    for tok in raw_tokens:
        t = tok.strip()
        if len(t) < 2 or t in STOPWORDS:
            continue
        if _WORD_RE.fullmatch(t):
            out.append(t)
    return out


def tokenize_for_fts(title: str) -> str:
    """搜索引擎模式切词（细粒度保留复合词与子词），以空格拼接供 D1 FTS5 索引。"""
    if not title:
        return ""
    lowered = unicodedata.normalize("NFKC", title).lower()
    seen: list[str] = []
    for tok in jieba.lcut_for_search(lowered):
        t = tok.strip()
        if len(t) >= 2 and t not in STOPWORDS and t not in seen:
            seen.append(t)
    return " ".join(seen)[:1400]


def make_hashes(source_id: str, title: str, body: str | None) -> tuple[str, str, str]:
    """返回 (id_24hex, fingerprint_64hex, content_hash_64hex)。"""
    norm_title = re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", title).lower())
    fp = hashlib.sha256(f"{source_id}:{norm_title or title}".encode()).hexdigest()
    norm_body = re.sub(r"[\W_]+", "", (body or "")[:240].lower())
    ch = hashlib.sha256(f"{norm_title}:{norm_body}".encode()).hexdigest()
    return fp[:24], fp, ch


def compute_simhash_hex(tokens: list[str]) -> str:
    """计算 64-bit SimHash（返回 16 位小写 hex），对 4 字以上中文复合词补充二元词根以增强短标题鲁棒性。"""
    if not tokens:
        return "0" * 16
    weights: dict[str, int] = {}
    for t in tokens[:120]:
        weights[t] = weights.get(t, 0) + 2
        if len(t) >= 4 and "\u4e00" <= t[0] <= "\u9fff":
            for k in range(len(t) - 1):
                bi = t[k : k + 2]
                weights[bi] = weights.get(bi, 0) + 1
    v = [0] * 64
    for term, w in weights.items():
        digest = int.from_bytes(hashlib.blake2b(term.encode("utf-8"), digest_size=8).digest(), "big")
        for bit in range(64):
            if (digest >> bit) & 1:
                v[bit] += w
            else:
                v[bit] -= w
    ans = 0
    for bit in range(64):
        if v[bit] > 0:
            ans |= 1 << bit
    return f"{ans:016x}"


def hamming_distance_hex(a: str, b: str) -> int:
    return (int(a, 16) ^ int(b, 16)).bit_count()


def infer_category(title: str, summary: str | None, hint: str | None) -> Category:
    valid: set[str] = {"society", "politics", "finance", "tech", "entertainment", "sports", "world", "other"}
    haystack = f"{title} {(summary or '')[:160]}".lower()
    for cat, keywords in CATEGORY_RULES:
        if any(k.lower() in haystack for k in keywords):
            return cat
    if hint in valid and hint != "other":
        return hint  # type: ignore[return-value]
    return "society"


def compute_sentiment(title: str, body_or_summary: str | None) -> tuple[float, SentimentLabel]:
    """多维词典情感极性打分（标题权重 1.8×，细粒度分词兼顾复合词，支持否定翻转与程度副词增益）。"""
    title_toks = [t.strip().lower() for t in jieba.lcut_for_search(title) if t.strip()]
    body_toks = [t.strip().lower() for t in jieba.lcut_for_search((body_or_summary or "")[:600]) if t.strip()]

    def _score_seq(seq: list[str], weight: float) -> float:
        total = 0.0
        for i, tok in enumerate(seq):
            base = POS_WORDS.get(tok) or NEG_WORDS.get(tok)
            if base is None:
                continue
            window = seq[max(0, i - 2) : i]
            mult = 1.0
            for w in window:
                if w in NEGATIONS:
                    mult *= -0.85
                elif w in INTENSIFIERS:
                    mult *= INTENSIFIERS[w]
            total += base * mult * weight
        return total

    raw = _score_seq(title_toks, 1.8) + _score_seq(body_toks, 0.7)
    # 双曲正切式平滑压缩至 [-1, 1]
    norm = max(-1.0, min(1.0, raw / (abs(raw) + 2.4))) if raw != 0.0 else 0.0
    score = round(norm, 4)
    if score <= -0.14:
        return score, "negative"
    if score >= 0.14:
        return score, "positive"
    return score, "neutral"
