"""PulseGrid 课程报告样本与全量数据集统计导出工具（`scripts/export/export_deliverables.py`）。

一键产出并校验以下期末大作业交付文件：
1. `sample_top100.csv`：前 100 条结构化 + 非结构化关联样本（UTF-8 BOM，Excel 直接打开不乱码）
2. `sample_top100.json`：前 100 条完整关联元数据 + R2 对象键 + R2 真实正文摘录
3. `sample_top100.md`：含源站链接、R2 正文/原始快照/配图访问链接与全量正文摘录的 Markdown 表格
4. `dataset_report.json` & `dataset_report.md`（同步写入 `docs/DATASET_REPORT.md`）：全量数据集统计说明报告
5. `dataset.parquet`：经 Keyset 游标全量拉取并由 Polars ZSTD 压缩归档的全量结构化数据集
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import io
import json
import re
from pathlib import Path
from typing import Any

import httpx
import polars as pl

REPO_ROOT = Path(__file__).resolve().parents[2]


def _clean_md_excerpt(raw_md: str, max_len: int = 120) -> str:
    without_fm = re.sub(r"^---[\s\S]*?---\s*", "", raw_md)
    without_cmt = re.split(r"\n##\s*评论抽样", without_fm)[0]
    plain = re.sub(r"[#>*`~|_]+", " ", without_cmt)
    plain = " ".join(plain.split()).strip()
    return f"{plain[:max_len]}…" if len(plain) > max_len else plain


def _md_escape(val: object) -> str:
    if val is None or val == "":
        return "—"
    return str(val).replace("|", "\\|").replace("\r", " ").replace("\n", " ")


async def _fetch_all_payloads(
    api_base: str,
) -> tuple[dict[str, Any], list[dict[str, Any]], dict[str, Any], str, list[dict[str, Any]]]:
    base = api_base.rstrip("/")

    async with httpx.AsyncClient(
        timeout=httpx.Timeout(30.0, connect=10.0),
        limits=httpx.Limits(max_connections=24, max_keepalive_connections=12),
    ) as client:
        top_resp = await client.get(f"{base}/api/export/top100?format=json")
        top_resp.raise_for_status()
        top_doc = top_resp.json()["data"]
        samples: list[dict[str, Any]] = top_doc["items"]

        sem = asyncio.Semaphore(10)

        async def _fill_excerpt(item: dict[str, Any]) -> None:
            if not item.get("has_body") or not item.get("id"):
                return
            async with sem:
                r = await client.get(f"{base}/api/news/{item['id']}/content")
                if r.status_code == 200:
                    item["body_excerpt"] = _clean_md_excerpt(r.text, max_len=130)

        await asyncio.gather(*(_fill_excerpt(it) for it in samples))

        rep_json_resp, rep_md_resp = await asyncio.gather(
            client.get(f"{base}/api/export/report?format=json"),
            client.get(f"{base}/api/export/report?format=md"),
        )
        rep_json_resp.raise_for_status()
        rep_md_resp.raise_for_status()

        rep_data = rep_json_resp.json()["data"]
        rep_md_text = rep_md_resp.text

        all_rows: list[dict[str, Any]] = []
        cursor: str | None = None
        while True:
            url = f"{base}/api/news?sort=heat&limit=100" + (f"&cursor={cursor}" if cursor else "")
            r = await client.get(url)
            r.raise_for_status()
            doc = r.json()
            batch = (doc.get("data") or {}).get("items") or []
            for b in batch:
                all_rows.append(
                    {
                        "id": b["id"],
                        "source_id": b["source_id"],
                        "category": b["category"],
                        "title": b["title"],
                        "summary": b.get("summary"),
                        "author": b.get("author"),
                        "url": b["url"],
                        "published_at": b["published_at"],
                        "last_seen_at": b["last_seen_at"],
                        "heat": int(b["heat"]),
                        "rank_current": b.get("rank_current"),
                        "rank_best": b.get("rank_best"),
                        "sentiment_score": float(b["sentiment_score"]),
                        "sentiment_label": b["sentiment_label"],
                        "topic_id": b.get("topic_id"),
                        "comment_count": int(b.get("comment_count") or 0),
                        "has_body": bool(b["has_body"]),
                        "has_image": bool(b["has_image"]),
                        "content_chars": int(b.get("content_chars") or 0),
                        "alert_severity": b.get("alert_severity"),
                    }
                )
            cursor = (doc.get("meta") or {}).get("next_cursor")
            if not cursor:
                break

    return top_doc, samples, rep_data, rep_md_text, all_rows


def export_all_deliverables(api_base: str, out_dir: Path) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    top_doc, samples, rep_data, rep_md_text, all_rows = asyncio.run(_fetch_all_payloads(api_base))

    json_path = out_dir / "sample_top100.json"
    json_path.write_text(
        json.dumps(
            {
                "generated_at": top_doc["generated_at"],
                "count": len(samples),
                "items": samples,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )

    csv_cols = [
        "rank",
        "id",
        "source_id",
        "source_name",
        "category",
        "title",
        "published_at",
        "heat",
        "rank_best",
        "sentiment_score",
        "sentiment_label",
        "entities",
        "topic_label",
        "alert_severity",
        "content_chars",
        "r2_content_key",
        "r2_raw_key",
        "r2_image_key",
        "content_url",
        "source_url",
        "body_excerpt",
    ]
    sio = io.StringIO()
    writer = csv.writer(sio, lineterminator="\r\n")
    writer.writerow(csv_cols)
    for s in samples:
        row = [
            "|".join(s["entities"]) if col == "entities" else ("" if s.get(col) is None else s.get(col))
            for col in csv_cols
        ]
        writer.writerow(row)
    csv_path = out_dir / "sample_top100.csv"
    csv_path.write_text("\ufeff" + sio.getvalue(), encoding="utf-8")

    md_lines = [
        "# PulseGrid（舆枢）前 100 条结构化 + 非结构化关联数据样本",
        "",
        f"- **生成时间（UTC）**：`{top_doc['generated_at']}`",
        f"- **样本规模**：`{len(samples)}` 条（按全库归一化热度降序）",
        "- **存储映射说明**：结构化元数据存储于 **Cloudflare D1**（`news_items`），非结构化长文语料（`articles/{id}.md`）、原始抓取报文（`raw/{date}/{source}/{run}.json.gz`）与缩略配图（`media/{id}.webp`）存储于 **Cloudflare R2**。",
        "",
        "| 排名 | 平台 | 分类 | 标题（点击跳源站） | 热度 | 情感极性 | TF-IDF 核心实体 | R2 非结构化对象关联 | R2 正文 / 语料真实摘录 |",
        "|---:|---|---|---|---:|---|---|---|---|",
    ]
    for s in samples:
        r2_parts: list[str] = []
        if s.get("r2_content_key"):
            r2_parts.append(f"[`{s['r2_content_key']}` ({s['content_chars']}字)]({s['content_url']})")
        if s.get("r2_raw_key"):
            r2_parts.append(f"[原始快照]({s['raw_url']})")
        if s.get("r2_image_key"):
            r2_parts.append(f"[WebP配图]({s['image_url']})")
        r2_cell = " · ".join(r2_parts) if r2_parts else "—"
        ents = "、".join(s.get("entities", [])[:4])
        md_lines.append(
            f"| {s['rank']} | {_md_escape(s['source_name'])} | `{s['category']}` | [{_md_escape(s['title'])}]({s['source_url']}) | {s['heat']:,} | `{s['sentiment_label']}` ({s['sentiment_score']}) | {_md_escape(ents)} | {r2_cell} | {_md_escape(s.get('body_excerpt'))} |"
        )
    md_lines.append("")
    md_sample_path = out_dir / "sample_top100.md"
    md_sample_path.write_text("\n".join(md_lines), encoding="utf-8")

    (out_dir / "dataset_report.json").write_text(
        json.dumps(rep_data, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (out_dir / "dataset_report.md").write_text(rep_md_text, encoding="utf-8")
    (REPO_ROOT / "docs" / "DATASET_REPORT.md").write_text(rep_md_text, encoding="utf-8")

    parquet_path = out_dir / "dataset.parquet"
    df = pl.DataFrame(all_rows)
    df.write_parquet(parquet_path, compression="zstd")

    return {
        "out_dir": str(out_dir),
        "top100_count": len(samples),
        "top100_with_r2_body": sum(1 for s in samples if s.get("has_body")),
        "total_corpus_exported": df.height,
        "parquet_bytes": parquet_path.stat().st_size,
        "files": [
            str(csv_path.name),
            str(json_path.name),
            str(md_sample_path.name),
            "dataset_report.md",
            "dataset_report.json",
            str(parquet_path.name),
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="PulseGrid 课程报告样本与全量统计报告导出器")
    parser.add_argument("--api-base", default="http://127.0.0.1:8787", help="Edge API 根地址")
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=REPO_ROOT / "scripts" / "export" / "out",
        help="导出产物输出目录",
    )
    args = parser.parse_args()

    manifest = export_all_deliverables(args.api_base, args.out_dir)
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
