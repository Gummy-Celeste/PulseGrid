"""单元测试：覆盖 NLP 清洗、SimHash 去重、Polars/DuckDB 聚类、四维异常引擎、熔断器与 HMAC 签名。"""

from __future__ import annotations

from pathlib import Path

from pulsegrid_etl.anomaly import AnomalyThresholds, compute_modified_z, detect_anomalies
from pulsegrid_etl.core.models import RawCrawledItem
from pulsegrid_etl.core.resilience import SourceCircuitBreaker
from pulsegrid_etl.core.state import CheckpointStore, HistoricalItemStat
from pulsegrid_etl.pipeline import (
    compute_sentiment,
    compute_simhash_hex,
    hamming_distance_hex,
    parse_utc_iso,
    run_etl_pipeline,
    strip_html,
    tokenize,
)
from pulsegrid_etl.sink import build_hmac_headers


def test_nlp_cleaning_simhash_and_sentiment() -> None:
    assert (
        strip_html("<p>量子计算&nbsp;<b>重大突破</b>！</p><script>alert(1)</script>") == "量子计算 重大突破!"
    )
    iso = parse_utc_iso("2026-12-07 14:00:00")
    assert iso == "2026-12-07T06:00:00.000Z"

    s_pos, lbl_pos = compute_sentiment("国产超导量子计算原型机实现重大突破", "科研团队成功攻克核心算力瓶颈")
    assert s_pos > 0.2
    assert lbl_pos == "positive"

    s_neg, lbl_neg = compute_sentiment(
        "某化工厂发生严重爆炸事故致多人伤亡", "违规作业引发火灾，涉事负责人被查"
    )
    assert s_neg < -0.2
    assert lbl_neg == "negative"

    # 否定词反转验证
    s_negated, _ = compute_sentiment("官方辟谣：并未发生泄露事故", None)
    assert s_negated > s_neg

    h1 = compute_simhash_hex(
        tokenize(
            "人工智能大模型在医疗影像诊断领域取得突破进展，多家三甲医院联合发布临床多中心评估报告验证准确率提升"
        )
    )
    h2 = compute_simhash_hex(
        tokenize(
            "人工智能大模型在医疗影像诊断领域取得重大突破进展，多家三甲医院联合发布临床多中心评估报告验证准确率显著提升"
        )
    )
    h3 = compute_simhash_hex(
        tokenize("欧洲央行宣布维持基准利率不变引发欧元区主权债券市场剧烈波动与银行股回调")
    )
    assert hamming_distance_hex(h1, h2) <= 10
    assert hamming_distance_hex(h1, h3) >= 20


def test_polars_duckdb_etl_clustering_and_4d_anomalies(tmp_path: Path) -> None:
    now_str = "2026-12-07T06:00:00.000Z"
    # 构造 3 个平台对同一社会热点的联动报道 + 同源重复项 + 高热负面突发事件 + 常规背景报道
    raw_items: list[RawCrawledItem] = [
        RawCrawledItem(
            source_id="thepaper",
            source_item_id="tp1",
            url="https://www.thepaper.cn/newsDetail_forward_1",
            title="新一代商业航天可回收火箭首飞圆满成功",
            summary="国产液氧甲烷可回收运载火箭完成百公里级垂直起降回收试验。",
            body_html_or_text="<p>今日上午，新一代商业航天可回收运载火箭在发射场点火升空，一子级垂直回收圆满成功。</p>",
            published_raw=now_str,
            raw_heat=980_000,
            rank=1,
            comment_count=520,
        ),
        # 同源精确重复，应被 Polars 去重拦截
        RawCrawledItem(
            source_id="thepaper",
            source_item_id="tp1_dup",
            url="https://www.thepaper.cn/newsDetail_forward_1",
            title="新一代商业航天可回收火箭首飞圆满成功",
            published_raw=now_str,
            raw_heat=500_000,
        ),
        RawCrawledItem(
            source_id="baidu",
            source_item_id="bd1",
            url="https://top.baidu.com/board?word=rocket",
            title="新一代商业航天可回收火箭首飞成功登上热搜",
            summary="商业航天可回收运载火箭垂直回收试验成功。",
            published_raw=now_str,
            raw_heat=920_000,
            rank=2,
        ),
        RawCrawledItem(
            source_id="weibo",
            source_item_id="wb1",
            url="https://s.weibo.com/weibo?q=rocket",
            title="商业航天可回收火箭首飞圆满成功",
            summary="网友热议国产可回收火箭技术突破。",
            published_raw=now_str,
            raw_heat=1_100_000,
            rank=4,
        ),
        # 高热强负面且历史排名从 28 跃升至 3 的危机事件
        RawCrawledItem(
            source_id="zhihu",
            source_item_id="zh_crisis",
            url="https://www.zhihu.com/question/999",
            title="某大型跨国药企数据造假丑闻曝光引发股价暴跌与集体诉讼",
            summary="监管机构通报严重欺诈与违规造假问题，面临巨额罚款与退市危机。",
            published_raw=now_str,
            raw_heat=950_000,
            rank=3,
        ),
    ]
    # 补充 10 条不同主题的稳态普通报道构成基线序列
    bg_titles = [
        "城市社区便民图书馆冬季开放时间常规调整通知",
        "北方多地迎来今冬首场降雪高速公路开展除冰保障",
        "春季高校毕业生专场招聘会在多所大学陆续举办",
        "博物馆数字化展厅推出线上文物三维导览服务",
        "市政园林部门推进老旧街区口袋公园绿化改造",
        "农产品批发市场蔬菜水果供应充足价格总体平稳",
        "铁路部门优化周末城际动车组列车开行时刻表",
        "基层医疗卫生机构开展老年人慢性病健康体检服务",
        "非遗手工技艺进校园活动在多地中小学开展",
        "沿海港口集装箱吞吐量保持平稳物流通道畅通",
    ]
    for i, btitle in enumerate(bg_titles):
        raw_items.append(
            RawCrawledItem(
                source_id="thepaper",
                source_item_id=f"bg_{i}",
                url=f"https://www.thepaper.cn/newsDetail_forward_bg{i}",
                title=btitle,
                summary="日常公共民生服务报道。",
                published_raw=now_str,
                raw_heat=25_000 + i * 500,
            )
        )

    out = run_etl_pipeline(raw_items, {}, parquet_dir=tmp_path)
    assert out.duplicate_count >= 1
    assert len(out.items) == 14
    assert out.parquet_path is not None
    assert out.parquet_path.exists()
    # 跨 3 平台（澎湃 / 百度 / 微博）的商业航天报道必须被自动聚为同一 topic_cluster
    multi_topics = [t for t in out.topics if t.platform_count >= 3]
    assert len(multi_topics) >= 1
    assert multi_topics[0].resonance_index > 40.0

    # 为 zh_crisis 注入前序历史（上次排名 28，历史热度 40_000 x 5）验证 Burst + Rank Jump + Sentiment Shock
    crisis_item = next(it for it in out.items if it.source_item_id == "zh_crisis")
    history = {
        crisis_item.fingerprint: HistoricalItemStat(
            fingerprint=crisis_item.fingerprint,
            first_seen_at=now_str,
            last_rank=28,
            rank_best=28,
            heat_history=[38_000, 41_000, 39_500, 42_000, 40_200],
        )
    }

    z_val, _ = compute_modified_z(float(crisis_item.heat), [38_000, 41_000, 39_500, 42_000, 40_200])
    assert z_val > 10.0

    alerts = detect_anomalies(out.items, out.topics, history, AnomalyThresholds())
    alert_types = {a.type for a in alerts}
    assert "burst_spike" in alert_types
    assert "rank_velocity" in alert_types
    assert "cross_platform" in alert_types
    assert "sentiment_shock" in alert_types


def test_circuit_breaker_and_checkpoint_and_hmac(tmp_path: Path) -> None:
    cb = SourceCircuitBreaker(source_id="weibo", failure_threshold=2, recovery_seconds=0.01)
    assert cb.allow_request() is True
    cb.record_failure("HTTP 503")
    assert cb.state == "closed"
    assert cb.health_status == "degraded"
    cb.record_failure("HTTP 503")
    assert cb.state == "open"
    assert cb.health_status == "down"
    assert cb.allow_request() is False

    store = CheckpointStore(tmp_path)
    store.save_cursor("thepaper", {"page": 4}, "2026-12-07T06:00:00Z")
    assert store.get_cursor("thepaper") == {"page": 4}
    store.close()

    headers = build_hmac_headers("secret123", "POST", "/api/ingest/batches", b'{"ok":1}', batch_id="b1")
    assert len(headers["x-pg-signature"]) == 64
    assert headers["x-pg-batch-id"] == "b1"
