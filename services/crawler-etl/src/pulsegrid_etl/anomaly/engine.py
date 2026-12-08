"""四维异常告警引擎（Anomaly Engine）：
1. 热度爆发异常（Burst Spike）：滑动窗口 Modified Z-Score（Median + MAD 抗极值）与 EWMA 残差双判据
2. 新词/冷门跃升异常（Rank Velocity）：短时排名跃升 ≥ 15 位，或首次出现即空降热榜 Top 5
3. 跨平台共振异常（Cross-Platform Resonance）：同一聚类事件在滑动时间窗内同时登上 ≥ 3 个不同平台
4. 负面舆情骤升异常（Sentiment Shock）：高热度事件（Top 20%）的负面情感占比相对全局动态基线突增超过阈值
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime

import numpy as np

from ..core.models import (
    AnomalyAlertPayload,
    CleanNewsItem,
    Severity,
    TopicClusterPayload,
)
from ..core.state import HistoricalItemStat


@dataclass
class AnomalyThresholds:
    # 1) Burst Spike
    burst_modified_z: float = 3.5
    burst_growth_pct: float = 300.0
    burst_window_minutes: int = 120
    burst_ewma_alpha: float = 0.30
    # 2) Rank Velocity
    rank_jump: int = 15
    rank_top_n: int = 5
    # 3) Cross-Platform Resonance
    cross_min_platforms: int = 3
    cross_window_minutes: int = 120
    # 4) Sentiment Shock
    senti_heat_top_pct: float = 20.0
    senti_negative_delta_pct: float = 25.0

    @classmethod
    def from_api_dict(cls, raw: dict[str, object] | None) -> AnomalyThresholds:
        if not raw:
            return cls()
        b = raw.get("burst") if isinstance(raw.get("burst"), dict) else {}
        r = raw.get("rankVelocity") if isinstance(raw.get("rankVelocity"), dict) else {}
        c = raw.get("crossPlatform") if isinstance(raw.get("crossPlatform"), dict) else {}
        s = raw.get("sentimentShock") if isinstance(raw.get("sentimentShock"), dict) else {}
        return cls(
            burst_modified_z=float(b.get("modifiedZ", 3.5)),  # type: ignore[arg-type]
            burst_growth_pct=float(b.get("growthPct", 300.0)),  # type: ignore[arg-type]
            burst_window_minutes=int(b.get("windowMinutes", 120)),  # type: ignore[arg-type]
            burst_ewma_alpha=float(b.get("ewmaAlpha", 0.30)),  # type: ignore[arg-type]
            rank_jump=int(r.get("jump", 15)),  # type: ignore[arg-type]
            rank_top_n=int(r.get("topN", 5)),  # type: ignore[arg-type]
            cross_min_platforms=int(c.get("minPlatforms", 3)),  # type: ignore[arg-type]
            cross_window_minutes=int(c.get("windowMinutes", 120)),  # type: ignore[arg-type]
            senti_heat_top_pct=float(s.get("heatTopPct", 20.0)),  # type: ignore[arg-type]
            senti_negative_delta_pct=float(s.get("negativeDeltaPct", 25.0)),  # type: ignore[arg-type]
        )


def compute_modified_z(observed: float, baseline_series: list[float]) -> tuple[float, float]:
    """计算 Modified Z-Score 与中位数基线：Z_mod = 0.6745 * (x - median) / MAD。"""
    if len(baseline_series) < 3:
        return 0.0, float(observed)
    arr = np.asarray(baseline_series, dtype=np.float64)
    med = float(np.median(arr))
    mad = float(np.median(np.abs(arr - med)))
    if mad < 1e-6:
        # MAD 退化时回退至四分位距 IQR 或 15% 中位数尺度，防止除零假阳性
        iqr = float(np.percentile(arr, 75) - np.percentile(arr, 25))
        scale = max(iqr / 1.349, med * 0.15, 1.0)
        z = (observed - med) / scale
    else:
        z = 0.6745 * (observed - med) / mad
    return round(float(z), 2), round(med, 1)


def compute_ewma_baseline(series: list[float], alpha: float = 0.30) -> float:
    """计算指数加权移动平均（EWMA）动态预测基线。"""
    if not series:
        return 1.0
    ewma = float(series[0])
    for val in series[1:]:
        ewma = alpha * float(val) + (1.0 - alpha) * ewma
    return max(1.0, ewma)


def _minutes_between_iso(a: str, b: str) -> float:
    try:
        da = datetime.fromisoformat(a.replace("Z", "+00:00"))
        db = datetime.fromisoformat(b.replace("Z", "+00:00"))
        return abs((db - da).total_seconds()) / 60.0
    except Exception:
        return 0.0


def detect_anomalies(
    items: list[CleanNewsItem],
    topics: list[TopicClusterPayload],
    history_map: dict[str, HistoricalItemStat],
    thresholds: AnomalyThresholds | None = None,
    *,
    max_alerts: int = 75,
) -> list[AnomalyAlertPayload]:
    """执行四维异常告警检测，输出按严重等级与显著度排序的真实告警列表。"""
    if not items:
        return []
    cfg = thresholds or AnomalyThresholds()
    now_iso = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    alerts: list[AnomalyAlertPayload] = []

    # ── 预计算各平台×分类群组的热度分布（供首次出现的突发事件做同群组横向 MAD 基线）──
    cohort_heats: dict[tuple[str, str], list[float]] = defaultdict(list)
    source_heats: dict[str, list[float]] = defaultdict(list)
    for it in items:
        cohort_heats[(it.source_id, it.category)].append(float(it.heat))
        source_heats[it.source_id].append(float(it.heat))

    # ── 维度 1：热度爆发异常（Burst Spike：Modified Z-Score + EWMA 残差）──────────
    for it in items:
        hist = history_map.get(it.fingerprint)
        if hist and len(hist.heat_history) >= 4:
            series = [float(x) for x in hist.heat_history]
            ewma_base = compute_ewma_baseline(series, alpha=cfg.burst_ewma_alpha)
        else:
            peer = cohort_heats[(it.source_id, it.category)]
            series = peer if len(peer) >= 8 else source_heats[it.source_id]
            # 排序后取低 85% 作为稳态群组序列计算 EWMA，避免头部极值自污染基线
            trimmed = sorted(series)[: max(4, int(len(series) * 0.85))]
            ewma_base = compute_ewma_baseline(trimmed, alpha=cfg.burst_ewma_alpha)

        if len(series) < 5:
            continue

        z_mod, med_base = compute_modified_z(float(it.heat), series)
        baseline = max(med_base, ewma_base, 1.0)
        growth_pct = ((float(it.heat) - baseline) / baseline) * 100.0
        surge_ratio = round(float(it.heat) / baseline, 2)

        if z_mod > cfg.burst_modified_z or growth_pct >= cfg.burst_growth_pct:
            if z_mod >= 6.5 or surge_ratio >= 6.0:
                sev: Severity = "P1"
            elif z_mod >= 4.5 or surge_ratio >= 4.5:
                sev = "P2"
            else:
                sev = "P3"
            alerts.append(
                AnomalyAlertPayload(
                    id=f"al_burst_{it.id[:16]}",
                    type="burst_spike",
                    severity=sev,
                    subject_type="item",
                    subject_id=it.id,
                    title=it.title,
                    metric="heat",
                    z_score=z_mod,
                    baseline_mean=round(baseline, 1),
                    observed_value=float(it.heat),
                    surge_ratio=surge_ratio,
                    triggered_at=now_iso,
                )
            )

    # ── 维度 2：新词 / 冷门跃升异常（Rank Velocity）──────────────────────────
    for it in items:
        if it.rank_current is None:
            continue
        hist = history_map.get(it.fingerprint)
        prev_rank = hist.last_rank if hist else None

        if prev_rank is not None:
            jump = prev_rank - it.rank_current
            if jump >= cfg.rank_jump:
                sev = "P1" if jump >= cfg.rank_jump * 2 or it.rank_current <= 3 else "P2"
                alerts.append(
                    AnomalyAlertPayload(
                        id=f"al_rank_{it.id[:16]}",
                        type="rank_velocity",
                        severity=sev,
                        subject_type="item",
                        subject_id=it.id,
                        title=it.title,
                        metric="rank",
                        baseline_mean=float(prev_rank),
                        observed_value=float(it.rank_current),
                        surge_ratio=round(float(prev_rank) / float(max(1, it.rank_current)), 2),
                        triggered_at=now_iso,
                    )
                )
        elif 1 <= it.rank_current <= cfg.rank_top_n:
            # 首次观测即空降热榜 Top N（例如微博/百度/澎湃/知乎/36氪/HN Top 5）
            sev = "P1" if it.rank_current <= 2 else "P2"
            alerts.append(
                AnomalyAlertPayload(
                    id=f"al_debut_{it.id[:16]}",
                    type="rank_velocity",
                    severity=sev,
                    subject_type="item",
                    subject_id=it.id,
                    title=it.title,
                    metric="rank_debut",
                    baseline_mean=50.0,
                    observed_value=float(it.rank_current),
                    surge_ratio=round(50.0 / float(it.rank_current), 2),
                    triggered_at=now_iso,
                )
            )

    # ── 维度 3：跨平台共振异常（Cross-Platform Resonance）────────────────────
    items_by_topic: dict[str, list[CleanNewsItem]] = defaultdict(list)
    for it in items:
        if it.topic_id:
            items_by_topic[it.topic_id].append(it)

    for tp in topics:
        if tp.platform_count < cfg.cross_min_platforms:
            continue
        members = items_by_topic.get(tp.id, [])
        # 检查是否有至少 min_platforms 个不同平台的报道落在滑动时间窗口内
        sorted_members = sorted(members, key=lambda m: m.published_at, reverse=True)
        recent_platforms: set[str] = set()
        if sorted_members:
            newest_ts = sorted_members[0].published_at
            for m in sorted_members:
                if _minutes_between_iso(newest_ts, m.published_at) <= cfg.cross_window_minutes:
                    recent_platforms.add(m.source_id)
        active_plats = max(
            len(recent_platforms),
            tp.platform_count
            if _minutes_between_iso(tp.first_seen_at, tp.last_seen_at) <= cfg.cross_window_minutes * 2
            else 0,
        )
        if active_plats >= cfg.cross_min_platforms:
            sev = "P1" if active_plats >= 5 else ("P2" if active_plats >= 4 else "P3")
            alerts.append(
                AnomalyAlertPayload(
                    id=f"al_cross_{tp.id[:16]}",
                    type="cross_platform",
                    severity=sev,
                    subject_type="topic",
                    subject_id=tp.id,
                    title=tp.label,
                    metric="platform_count",
                    baseline_mean=1.0,
                    observed_value=float(active_plats),
                    surge_ratio=round(float(active_plats), 2),
                    triggered_at=now_iso,
                )
            )

    # ── 维度 4：负面舆情骤升异常（Sentiment Shock：Top 20% 高热负面突变）──────
    all_heats = np.asarray([it.heat for it in items], dtype=np.float64)
    heat_cutoff = float(np.percentile(all_heats, max(0.0, 100.0 - cfg.senti_heat_top_pct)))
    global_neg_ratio = sum(1 for it in items if it.sentiment_label == "negative") / float(max(1, len(items)))
    delta_thresh = cfg.senti_negative_delta_pct / 100.0

    # a) 话题簇级负面占比突增
    shocked_item_ids: set[str] = set()
    for tp in topics:
        members = items_by_topic.get(tp.id, [])
        if len(members) < 2:
            continue
        max_member_heat = max(m.heat for m in members)
        if max_member_heat < heat_cutoff:
            continue
        neg_ratio = sum(1 for m in members if m.sentiment_label == "negative") / float(len(members))
        if (neg_ratio - global_neg_ratio) >= delta_thresh and neg_ratio >= 0.5:
            sev = "P1" if neg_ratio >= 0.8 and tp.platform_count >= 2 else "P2"
            alerts.append(
                AnomalyAlertPayload(
                    id=f"al_senti_{tp.id[:16]}",
                    type="sentiment_shock",
                    severity=sev,
                    subject_type="topic",
                    subject_id=tp.id,
                    title=tp.label,
                    metric="neg_ratio",
                    baseline_mean=round(global_neg_ratio, 4),
                    observed_value=round(neg_ratio, 4),
                    surge_ratio=round(neg_ratio / max(0.05, global_neg_ratio), 2),
                    triggered_at=now_iso,
                )
            )
            for m in members:
                shocked_item_ids.add(m.id)

    # b) 单条高热头部焦点事件（Top 20%）极强负面冲击
    for it in items:
        if it.id in shocked_item_ids or it.heat < heat_cutoff:
            continue
        if it.sentiment_label == "negative" and it.sentiment_score <= -0.45:
            neg_intensity = round(min(1.0, 0.5 + abs(it.sentiment_score) * 0.5), 4)
            if (neg_intensity - global_neg_ratio) >= delta_thresh:
                sev = "P1" if it.sentiment_score <= -0.68 else "P2"
                alerts.append(
                    AnomalyAlertPayload(
                        id=f"al_senti_{it.id[:16]}",
                        type="sentiment_shock",
                        severity=sev,
                        subject_type="item",
                        subject_id=it.id,
                        title=it.title,
                        metric="neg_ratio",
                        baseline_mean=round(global_neg_ratio, 4),
                        observed_value=neg_intensity,
                        surge_ratio=round(neg_intensity / max(0.05, global_neg_ratio), 2),
                        triggered_at=now_iso,
                    )
                )

    # 按严重等级（P1 > P2 > P3）与突增幅度排序，并对四维异常做均衡配额保底，防止单一维度淹没跨平台共振等高价值信号
    sev_rank = {"P1": 0, "P2": 1, "P3": 2}
    sort_key = lambda a: (  # noqa: E731
        sev_rank.get(a.severity, 9),
        -(a.z_score or 0.0),
        -(a.surge_ratio or 0.0),
        -a.observed_value,
    )
    by_dim: dict[str, list[AnomalyAlertPayload]] = defaultdict(list)
    for al in alerts:
        by_dim[al.type].append(al)

    per_dim_guaranteed = max(12, max_alerts // 4)
    selected: list[AnomalyAlertPayload] = []
    overflow: list[AnomalyAlertPayload] = []
    for dim_alerts in by_dim.values():
        dim_alerts.sort(key=sort_key)
        selected.extend(dim_alerts[:per_dim_guaranteed])
        overflow.extend(dim_alerts[per_dim_guaranteed:])

    if len(selected) < max_alerts and overflow:
        overflow.sort(key=sort_key)
        selected.extend(overflow[: max_alerts - len(selected)])

    selected.sort(key=sort_key)
    return selected[:max_alerts]
