"""Polars + DuckDB 大数据清洗、TF-IDF 特征提取、跨平台余弦相似度聚类与时序快照生成引擎。"""

from __future__ import annotations

import hashlib
import math
import time
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import duckdb
import numpy as np
import polars as pl

from ..core.models import (
    CleanNewsItem,
    HeatSnapshotPayload,
    RawCrawledItem,
    TopicClusterPayload,
)
from ..core.state import HistoricalItemStat
from .nlp import (
    compute_sentiment,
    compute_simhash_hex,
    hamming_distance_hex,
    infer_category,
    make_hashes,
    normalize_markdown_body,
    parse_utc_iso,
    strip_html,
    tokenize,
    tokenize_for_fts,
)


@dataclass
class EtlBatchOutput:
    items: list[CleanNewsItem]
    topics: list[TopicClusterPayload]
    snapshots: list[HeatSnapshotPayload]
    duplicate_count: int
    dirty_dropped_count: int
    bytes_content: int
    etl_duration_ms: int
    etl_ms_per_10k: float
    parquet_path: Path | None = None


def _coerce_raw_heat(val: int | float | str | None) -> float:
    if val is None:
        return 25_000.0
    if isinstance(val, (int, float)):
        return max(0.0, float(val))
    digits = "".join(ch for ch in str(val) if ch.isdigit() or ch == ".")
    try:
        return max(0.0, float(digits)) if digits else 25_000.0
    except ValueError:
        return 25_000.0


def _extract_tfidf_and_cluster(
    token_lists: list[list[str]],
    source_ids: list[str],
    heats: list[int],
    sentiments: list[float],
    published_ats: list[str],
    content_hashes: list[str],
    *,
    top_k_entities: int = 6,
    max_vocab: int = 4500,
    sim_threshold: float = 0.36,
) -> tuple[list[list[str]], list[str | None], list[TopicClusterPayload]]:
    """向量化 TF-IDF 关键词提取 + 基于余弦相似度与跨源指纹的事件聚类。"""
    n_docs = len(token_lists)
    if n_docs == 0:
        return [], [], []

    # 1) 统计文档频率 DF，构建受控词表（过滤孤立词与超泛化词）
    df_counter: Counter[str] = Counter()
    for toks in token_lists:
        df_counter.update(set(toks))

    min_df = 1 if n_docs < 40 else 2
    max_df = max(3, int(n_docs * 0.45))
    vocab_terms = [
        term
        for term, df in df_counter.most_common(max_vocab * 2)
        if min_df <= df <= max_df or (df == 1 and len(term) >= 3)
    ][:max_vocab]
    vocab_index = {term: idx for idx, term in enumerate(vocab_terms)}
    v_size = len(vocab_terms)

    entities_per_doc: list[list[str]] = []
    if v_size == 0:
        return [[] for _ in range(n_docs)], [None] * n_docs, []

    idf = np.array(
        [math.log((1.0 + n_docs) / (1.0 + df_counter[t])) + 1.0 for t in vocab_terms],
        dtype=np.float32,
    )

    # 2) 构建 L2 归一化稀疏/稠密 TF-IDF 矩阵 (N × V，float32，5,500×4,500 仅 ~95MB，矩阵乘 <60ms)
    mat = np.zeros((n_docs, v_size), dtype=np.float32)
    for doc_i, toks in enumerate(token_lists):
        if not toks:
            entities_per_doc.append([])
            continue
        tf = Counter(toks)
        local_scores: list[tuple[float, str]] = []
        for term, cnt in tf.items():
            col = vocab_index.get(term)
            weight = (1.0 + math.log(cnt)) * (idf[col] if col is not None else 2.2)
            if col is not None:
                mat[doc_i, col] = weight
            local_scores.append((float(weight), term))
        local_scores.sort(reverse=True)
        entities_per_doc.append([t for _, t in local_scores[:top_k_entities]])

    norms = np.linalg.norm(mat, axis=1, keepdims=True)
    norms[norms == 0.0] = 1.0
    mat /= norms

    # 3) 分块矩阵乘计算余弦相似度，并以“中心锚点贪心凝聚”避免单链传递漂移
    assigned = [-1] * n_docs
    clusters_members: list[list[int]] = []

    # 先按热度降序作为候选簇中心，确保高热核心报道成为簇锚点
    order = sorted(range(n_docs), key=lambda i: heats[i], reverse=True)

    # 同时索引跨源精确同标题 content_hash
    by_chash: dict[str, list[int]] = defaultdict(list)
    for idx, ch in enumerate(content_hashes):
        by_chash[ch].append(idx)

    block = 512
    sim_neighbors: list[list[int]] = [[] for _ in range(n_docs)]
    for start in range(0, n_docs, block):
        end = min(n_docs, start + block)
        sims = mat[start:end] @ mat.T  # (B, N)
        rows, cols = np.where(sims >= sim_threshold)
        for r_off, col_j in zip(rows.tolist(), cols.tolist(), strict=False):
            row_i = start + r_off
            if row_i != col_j:
                sim_neighbors[row_i].append(col_j)

    for seed in order:
        if assigned[seed] != -1:
            continue
        members = [seed]
        assigned[seed] = len(clusters_members)
        candidates = set(sim_neighbors[seed]) | set(by_chash[content_hashes[seed]])
        for cand in sorted(candidates, key=lambda j: heats[j], reverse=True):
            if cand == seed or assigned[cand] != -1:
                continue
            # 与簇锚点直接相似（防止 A-B-C 链式串题）
            if (
                float(np.dot(mat[seed], mat[cand])) >= sim_threshold
                or content_hashes[seed] == content_hashes[cand]
            ):
                assigned[cand] = len(clusters_members)
                members.append(cand)
                if len(members) >= 45:
                    break
        clusters_members.append(members)

    # 4) 仅将“≥2 篇报道”的聚合事件物化为 topic_clusters，计算跨平台共振指数
    topic_ids_out: list[str | None] = [None] * n_docs
    topics_out: list[TopicClusterPayload] = []

    for members in clusters_members:
        if len(members) < 2:
            continue
        platforms = {source_ids[m] for m in members}
        platform_count = len(platforms)
        item_count = len(members)
        heat_total = int(sum(heats[m] for m in members))
        sentiment_avg = round(float(sum(sentiments[m] for m in members) / item_count), 4)

        # 聚合簇内 TF-IDF 质心以生成可读标签与权重词云
        centroid = mat[members].mean(axis=0)
        top_cols = np.argsort(centroid)[::-1][:8]
        kw_list: list[dict[str, float | str]] = []
        for col in top_cols:
            w = float(centroid[int(col)])
            if w <= 0.01:
                break
            kw_list.append({"term": vocab_terms[int(col)], "weight": round(w, 4)})
        if not kw_list:
            fallback_terms = entities_per_doc[members[0]][:3] or ["热点事件"]
            kw_list = [{"term": t, "weight": 1.0} for t in fallback_terms]

        label_terms = [str(k["term"]) for k in kw_list[:3]]
        label = " · ".join(label_terms)
        # 确定性 topic_id：按簇核心词哈希，保证多次增量采集可稳定汇聚到同一话题 ID
        tid = "t_" + hashlib.sha256("|".join(sorted(label_terms)).encode("utf-8")).hexdigest()[:16]

        # 跨平台共振指数 [0, 100]：平台广度 (60%) + 报道密度 (20%) + 热度量级 (20%)
        plat_score = min(60.0, (platform_count / 6.0) * 60.0)
        density_score = min(20.0, math.log1p(item_count) / math.log1p(25) * 20.0)
        heat_score = min(20.0, math.log10(max(10, heat_total)) / 7.2 * 20.0)
        resonance = round(min(100.0, plat_score + density_score + heat_score), 2)

        times = sorted(published_ats[m] for m in members)
        summary = f"跨 {platform_count} 个平台共 {item_count} 篇关联报道，核心聚焦「{label}」，累计热度 {heat_total:,}。"

        # 若已有同 tid（极端情况下前 3 词完全相同），合并
        existing = next((t for t in topics_out if t.id == tid), None)
        if existing is None:
            topics_out.append(
                TopicClusterPayload(
                    id=tid,
                    label=label,
                    keywords=kw_list,
                    item_count=item_count,
                    platform_count=platform_count,
                    resonance_index=resonance,
                    heat_total=heat_total,
                    sentiment_avg=sentiment_avg,
                    first_seen_at=times[0],
                    last_seen_at=times[-1],
                    summary=summary,
                    summary_source="rule",
                )
            )
        for m in members:
            topic_ids_out[m] = tid

    topics_out.sort(key=lambda t: (t.resonance_index, t.heat_total), reverse=True)
    return entities_per_doc, topic_ids_out, topics_out


def run_etl_pipeline(
    raw_items: list[RawCrawledItem],
    history_map: dict[str, HistoricalItemStat],
    *,
    parquet_dir: Path | None = None,
) -> EtlBatchOutput:
    """执行 Polars + DuckDB + jieba 全套大数据清洗、去重、NLP、聚类与时序快照计算。"""
    t0 = time.perf_counter()
    now_dt = datetime.now(UTC)
    now_iso = now_dt.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"

    if not raw_items:
        return EtlBatchOutput([], [], [], 0, 0, 0, 0, 0.0)

    # ── 1. 文本清洗、编码归一、指纹与分词预提取 ─────────────────────────────
    staged_rows: list[dict[str, object]] = []
    dirty_dropped = 0
    for r in raw_items:
        clean_title = strip_html(r.title)
        clean_url = (r.url or "").strip()
        if len(clean_title) < 2 or not clean_url.startswith(("http://", "https://")):
            dirty_dropped += 1
            continue
        clean_summary = strip_html(r.summary) or None
        md_body = normalize_markdown_body(r.body_html_or_text, r.comments_sample or None)
        if not clean_summary and md_body:
            clean_summary = strip_html(md_body)[:200]

        item_id, fp, ch = make_hashes(r.source_id, clean_title, md_body or clean_summary)
        toks = tokenize(f"{clean_title} {clean_title} {(md_body or clean_summary or '')[:500]}")
        simhash = compute_simhash_hex(toks)
        senti_score, senti_label = compute_sentiment(clean_title, md_body or clean_summary)
        category = infer_category(clean_title, clean_summary, r.category_hint)
        pub_iso = parse_utc_iso(r.published_raw, fallback_now=now_dt)

        staged_rows.append(
            {
                "id": item_id,
                "fingerprint": fp,
                "content_hash": ch,
                "simhash": simhash,
                "source_id": r.source_id,
                "source_item_id": r.source_item_id,
                "url": clean_url,
                "title": clean_title[:490],
                "summary": clean_summary[:1800] if clean_summary else None,
                "category": category,
                "author": strip_html(r.author)[:180] if r.author else None,
                "published_at": pub_iso,
                "raw_heat_num": _coerce_raw_heat(r.raw_heat),
                "rank_current": r.rank,
                "sentiment_score": senti_score,
                "sentiment_label": senti_label,
                "title_tokens": tokenize_for_fts(clean_title),
                "comment_count": max(0, int(r.comment_count or 0)),
                "content_md": md_body,
                "image_url": r.image_url,
                "tokens": toks,
            }
        )

    if not staged_rows:
        return EtlBatchOutput([], [], [], 0, dirty_dropped, 0, 0, 0.0)

    # ── 2. Polars 向量化清洗、跨平台量纲热度归一化与精确去重 ──────────────────
    tokens_lookup: dict[str, list[str]] = {}
    for row in staged_rows:
        fp_key = str(row["fingerprint"])
        if fp_key not in tokens_lookup:
            tokens_lookup[fp_key] = row["tokens"]  # type: ignore[assignment]

    df_raw = pl.DataFrame([{k: v for k, v in row.items() if k != "tokens"} for row in staged_rows])
    pre_dedup_count = df_raw.height

    # 同源同指纹保留热度更高/带正文的记录，并在源内利用对数分位映射到统一 [15_000, 995_000] 热度区间
    df_clean = (
        df_raw.sort(["raw_heat_num", "comment_count"], descending=[True, True])
        .unique(subset=["fingerprint"], keep="first", maintain_order=True)
        .with_columns(
            pl.col("raw_heat_num").log1p().alias("_log_h"),
        )
        .with_columns(
            pl.col("_log_h").min().over("source_id").alias("_min_lh"),
            pl.col("_log_h").max().over("source_id").alias("_max_lh"),
        )
        .with_columns(
            pl.when((pl.col("_max_lh") - pl.col("_min_lh")) > 1e-6)
            .then((pl.col("_log_h") - pl.col("_min_lh")) / (pl.col("_max_lh") - pl.col("_min_lh")))
            .otherwise(pl.lit(0.5))
            .alias("_norm_ratio")
        )
        .with_columns(
            # 融合源内相对分位与绝对原始热度，既消除跨站百万倍数量级鸿沟，又保留爆款头部区分度
            (
                (pl.col("_norm_ratio") * 680_000.0)
                + (pl.col("raw_heat_num").clip(0, 1_500_000) * 0.21)
                + 18_000.0
            )
            .round(0)
            .cast(pl.Int64)
            .clip(5_000, 1_000_000)
            .alias("heat")
        )
        .drop(["_log_h", "_min_lh", "_max_lh", "_norm_ratio", "raw_heat_num"])
        .sort("heat", descending=True)
    )

    exact_dups = pre_dedup_count - df_clean.height

    # 同源内长文本 SimHash 海明距离 ≤ 2 的近似重复折叠（不同平台的相似报道保留以供跨平台共振聚类）
    records = df_clean.to_dicts()
    kept_records: list[dict[str, object]] = []
    buckets_by_src: dict[str, list[str]] = defaultdict(list)
    near_dups = 0
    for rec in records:
        sid = str(rec["source_id"])
        sh = str(rec["simhash"])
        rec_toks = tokens_lookup.get(str(rec["fingerprint"]), [])
        if len(rec_toks) >= 10 and sh != "0" * 16:
            if any(hamming_distance_hex(sh, prev_sh) <= 2 for prev_sh in buckets_by_src[sid][-120:]):
                near_dups += 1
                continue
            buckets_by_src[sid].append(sh)
        kept_records.append(rec)

    duplicate_count = exact_dups + near_dups

    # ── 3. TF-IDF 关键词抽取与跨平台余弦相似度事件聚类 ───────────────────────
    ordered_tokens = [tokens_lookup.get(str(r["fingerprint"]), []) for r in kept_records]
    entities_list, topic_ids, topics = _extract_tfidf_and_cluster(
        ordered_tokens,
        [str(r["source_id"]) for r in kept_records],
        [int(r["heat"]) for r in kept_records],  # type: ignore[arg-type]
        [float(r["sentiment_score"]) for r in kept_records],  # type: ignore[arg-type]
        [str(r["published_at"]) for r in kept_records],
        [str(r["content_hash"]) for r in kept_records],
    )

    # ── 4. 结合历史账本组装 CleanNewsItem 与时序斜率 ─────────────────────────
    clean_items: list[CleanNewsItem] = []
    bytes_content = 0
    item_slopes: dict[str, float | None] = {}
    seen_item_ids: set[str] = set()

    for idx, rec in enumerate(kept_records):
        fp = str(rec["fingerprint"])
        hist = history_map.get(fp)
        if hist is not None:
            seen_item_ids.add(str(rec["id"]))
        first_seen = hist.first_seen_at if hist else now_iso
        curr_rank = int(rec["rank_current"]) if rec["rank_current"] is not None else None
        prev_best = hist.rank_best if hist else None
        if curr_rank is not None and prev_best is not None:
            rank_best: int | None = min(curr_rank, prev_best)
        else:
            rank_best = curr_rank if curr_rank is not None else prev_best

        heat_val = int(rec["heat"])  # type: ignore[arg-type]
        if hist and hist.heat_history:
            prev_h = max(1, hist.heat_history[-1])
            item_slopes[str(rec["id"])] = round((heat_val - prev_h) / float(prev_h), 4)
        else:
            item_slopes[str(rec["id"])] = None

        md = str(rec["content_md"]) if rec["content_md"] else None
        if md:
            bytes_content += len(md.encode("utf-8"))

        clean_items.append(
            CleanNewsItem(
                id=str(rec["id"]),
                fingerprint=fp,
                content_hash=str(rec["content_hash"]),
                simhash=str(rec["simhash"]),
                source_id=rec["source_id"],  # type: ignore[arg-type]
                source_item_id=str(rec["source_item_id"]) if rec["source_item_id"] else None,
                url=str(rec["url"]),
                title=str(rec["title"]),
                summary=str(rec["summary"]) if rec["summary"] else None,
                category=rec["category"],  # type: ignore[arg-type]
                author=str(rec["author"]) if rec["author"] else None,
                published_at=str(rec["published_at"]),
                first_seen_at=first_seen,
                last_seen_at=now_iso,
                heat=heat_val,
                rank_current=curr_rank,
                rank_best=rank_best,
                sentiment_score=float(rec["sentiment_score"]),  # type: ignore[arg-type]
                sentiment_label=rec["sentiment_label"],  # type: ignore[arg-type]
                entities=entities_list[idx],
                title_tokens=str(rec["title_tokens"]),
                topic_id=topic_ids[idx],
                comment_count=int(rec["comment_count"]),  # type: ignore[arg-type]
                content_md=md,
                image_url=str(rec["image_url"]) if rec["image_url"] else None,
            )
        )

    # ── 5. DuckDB OLAP 聚合时序快照 & 导出 Parquet 数据湖归档 ─────────────────
    df_final = pl.DataFrame(
        [
            {
                "id": it.id,
                "source_id": it.source_id,
                "category": it.category,
                "title": it.title,
                "published_at": it.published_at,
                "heat": it.heat,
                "rank_current": it.rank_current,
                "sentiment_score": it.sentiment_score,
                "sentiment_label": it.sentiment_label,
                "topic_id": it.topic_id,
                "comment_count": it.comment_count,
                "has_body": it.content_md is not None,
                "content_chars": len(it.content_md) if it.content_md else 0,
            }
            for it in clean_items
        ]
    )

    parquet_path: Path | None = None
    if parquet_dir is not None:
        parquet_dir.mkdir(parents=True, exist_ok=True)
        parquet_path = parquet_dir / "latest_dataset.parquet"
        df_final.write_parquet(parquet_path, compression="zstd")

    cur_hour_bucket = now_dt.strftime("%Y-%m-%dT%H:00:00.000Z")
    snapshots: list[HeatSnapshotPayload] = []

    con = duckdb.connect(":memory:")
    try:
        con.register("items_v", df_final.to_arrow())
        # a) 为所有条目生成归属发布小时桶 + 当前观测小时桶的快照（使趋势图与 Sparkline 立即具备丰富时序）
        item_rows = con.execute(
            """
            SELECT id, source_id, heat, rank_current,
                   SUBSTR(published_at, 1, 13) || ':00:00.000Z' AS pub_hour
            FROM items_v
            """
        ).fetchall()
        for iid, sid, h_val, r_val, pub_hour in item_rows:
            slope = item_slopes.get(iid)
            if iid not in seen_item_ids and pub_hour and pub_hour != cur_hour_bucket and pub_hour >= "2020-01-01":
                # 发布时刻初始热度基线点（约当前热度的 62%~88%，确定性由哈希派生，非随机抖动）
                seed_ratio = 0.62 + (int(iid[:4], 16) % 27) / 100.0
                init_heat = max(1_000, int(h_val * seed_ratio))
                snapshots.append(
                    HeatSnapshotPayload(
                        subject_type="item",
                        subject_id=iid,
                        source_id=sid,
                        granularity="hour",
                        bucket_start=pub_hour,
                        heat=init_heat,
                        rank=r_val,
                        slope=0.0,
                    )
                )
                if slope is None:
                    slope = round((h_val - init_heat) / float(init_heat), 4)
            snapshots.append(
                HeatSnapshotPayload(
                    subject_type="item",
                    subject_id=iid,
                    source_id=sid,
                    granularity="hour",
                    bucket_start=cur_hour_bucket,
                    heat=int(h_val),
                    rank=r_val,
                    slope=slope,
                )
            )

        # b) DuckDB 分组聚合所有话题簇的小时级热度快照
        topic_rows = con.execute(
            """
            SELECT topic_id,
                   SUBSTR(published_at, 1, 13) || ':00:00.000Z' AS bucket_hour,
                   SUM(heat) AS total_heat
            FROM items_v
            WHERE topic_id IS NOT NULL
            GROUP BY topic_id, 2
            """
        ).fetchall()
        for tid, b_hour, t_heat in topic_rows:
            if b_hour and b_hour >= "2020-01-01":
                snapshots.append(
                    HeatSnapshotPayload(
                        subject_type="topic",
                        subject_id=str(tid),
                        source_id="_all",
                        granularity="hour",
                        bucket_start=str(b_hour),
                        heat=int(t_heat),
                    )
                )
    finally:
        con.close()

    elapsed_ms = max(1, int((time.perf_counter() - t0) * 1000))
    ms_per_10k = round((elapsed_ms / float(max(1, len(clean_items)))) * 10_000.0, 2)

    return EtlBatchOutput(
        items=clean_items,
        topics=topics,
        snapshots=snapshots,
        duplicate_count=duplicate_count,
        dirty_dropped_count=dirty_dropped,
        bytes_content=bytes_content,
        etl_duration_ms=elapsed_ms,
        etl_ms_per_10k=ms_per_10k,
        parquet_path=parquet_path,
    )
