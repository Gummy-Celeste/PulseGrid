"""断点续爬与历史热度基线状态库（SQLite 本地持久化）。

职责：
1. 断点续爬（source_cursors）：保存各源最近抓取到的游标 / 已采集 URL 集合，重启容器可增量续爬。
2. 熔断器持久化（source_circuits）：保留各源健康状态与连续失败计数。
3. 历史观测账本（item_history）：保存每条指纹的历史热度序列与前序排名，为四维异常检测提供滑窗基线。
"""

from __future__ import annotations

import json
import sqlite3
from dataclasses import dataclass
from pathlib import Path

from .models import SourceId
from .resilience import SourceCircuitBreaker


@dataclass
class HistoricalItemStat:
    fingerprint: str
    first_seen_at: str
    last_rank: int | None
    rank_best: int | None
    heat_history: list[int]


class CheckpointStore:
    def __init__(self, state_dir: Path) -> None:
        state_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = state_dir / "checkpoint.sqlite3"
        self._conn = sqlite3.connect(self.db_path)
        self._conn.execute("PRAGMA journal_mode=WAL;")
        self._init_schema()

    def _init_schema(self) -> None:
        self._conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS source_cursors (
                source_id   TEXT PRIMARY KEY,
                cursor_json TEXT NOT NULL,
                updated_at  TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS item_history (
                fingerprint       TEXT PRIMARY KEY,
                source_id         TEXT NOT NULL,
                first_seen_at     TEXT NOT NULL,
                last_seen_at      TEXT NOT NULL,
                last_rank         INTEGER,
                rank_best         INTEGER,
                heat_history_json TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_hist_source ON item_history (source_id);
            """
        )
        self._conn.commit()

    def get_cursor(self, source_id: str) -> dict[str, object]:
        cur = self._conn.execute(
            "SELECT cursor_json FROM source_cursors WHERE source_id = ?", (source_id,)
        ).fetchone()
        if not cur:
            return {}
        try:
            return json.loads(cur[0])
        except Exception:
            return {}

    def save_cursor(self, source_id: str, cursor: dict[str, object], updated_at: str) -> None:
        self._conn.execute(
            """
            INSERT INTO source_cursors (source_id, cursor_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(source_id) DO UPDATE SET
                cursor_json = excluded.cursor_json,
                updated_at = excluded.updated_at
            """,
            (source_id, json.dumps(cursor, ensure_ascii=False), updated_at),
        )
        self._conn.commit()

    def load_history_map(self, fingerprints: list[str]) -> dict[str, HistoricalItemStat]:
        if not fingerprints:
            return {}
        out: dict[str, HistoricalItemStat] = {}
        for i in range(0, len(fingerprints), 400):
            chunk = fingerprints[i : i + 400]
            ph = ",".join("?" for _ in chunk)
            rows = self._conn.execute(
                f"SELECT fingerprint, first_seen_at, last_rank, rank_best, heat_history_json FROM item_history WHERE fingerprint IN ({ph})",
                chunk,
            ).fetchall()
            for fp, first_seen, last_rank, rank_best, hh_json in rows:
                try:
                    hh = [int(x) for x in json.loads(hh_json)]
                except Exception:
                    hh = []
                out[fp] = HistoricalItemStat(
                    fingerprint=fp,
                    first_seen_at=first_seen,
                    last_rank=last_rank,
                    rank_best=rank_best,
                    heat_history=hh,
                )
        return out

    def upsert_history(
        self,
        records: list[tuple[str, SourceId, str, str, int | None, int | None, list[int]]],
    ) -> None:
        if not records:
            return
        payload = [
            (fp, sid, first_seen, last_seen, last_rank, rank_best, json.dumps(hh[-24:]))
            for fp, sid, first_seen, last_seen, last_rank, rank_best, hh in records
        ]
        self._conn.executemany(
            """
            INSERT INTO item_history (fingerprint, source_id, first_seen_at, last_seen_at, last_rank, rank_best, heat_history_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(fingerprint) DO UPDATE SET
                last_seen_at = excluded.last_seen_at,
                last_rank = excluded.last_rank,
                rank_best = excluded.rank_best,
                heat_history_json = excluded.heat_history_json
            """,
            payload,
        )
        self._conn.commit()

    def build_breakers(
        self,
        source_ids: list[SourceId],
        failure_threshold: int = 5,
        recovery_seconds: float = 90.0,
    ) -> dict[SourceId, SourceCircuitBreaker]:
        return {
            sid: SourceCircuitBreaker(
                source_id=sid,
                failure_threshold=failure_threshold,
                recovery_seconds=recovery_seconds,
            )
            for sid in source_ids
        }

    def close(self) -> None:
        self._conn.close()
