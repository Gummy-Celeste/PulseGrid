# PulseGrid · `services/crawler-etl`

容器化多源异步新闻爬虫、Polars + DuckDB + jieba 大数据清洗管线与四维异常告警引擎。

## 1. 数据源矩阵（9 大公开稳定源）

| Source ID | 平台名称 | 类型 | 采集通道 |
|---|---|---|---|
| `thepaper` | 澎湃新闻 | `ranking` + 频道分页 | 首页右侧热榜 + 8 大频道 `startTime` 游标分页 + 移动站全文抽取 |
| `chinanews` | 中国新闻网 | `feed` + 频道分页 | 滚动新闻 RSS + 7 大频道 JSONP 历史分页 + 详情页正文抽取 |
| `kr36` | 36氪 | `ranking` + 快讯分页 | 实时热榜 + 7×24 快讯流 `pageCallback` 深度游标分页 |
| `ithome` | IT之家 | `feed` + 时间分页 | 官方全文 RSS + 移动站毫秒时间戳 `ot` 分页 + 正文补抓 |
| `hackernews` | Hacker News | `ranking` + Algolia | Firebase 实时 Top 100 位次 + Algolia 分页 + 高赞评论抽样 |
| `baidu` | 百度热搜 | `ranking` | 实时 / 财经 / 汽车 / 影视 / 小说 / 游戏 6 大热榜 |
| `zhihu` | 知乎热榜 | `ranking` | 总榜 + 科学 / 数码 / 焦点 / 体育 / 影视 6 大热榜 |
| `bbc` | BBC News | `feed` | BBC 中文简体 + World / Asia / Business / Tech / Science / Health 7 路 RSS |
| `weibo` | 微博热搜 | `ranking` | 置顶政务热点 + 实时热搜 50 强 |

## 2. CLI 与容器运行

```bash
# 本地虚拟环境单次采集 ≥5,200 条真实混合数据并推送至本地 Edge API
pulsegrid-etl run --target-items 5200 --trigger backfill

# 仅本地抓取与生成 Parquet 数据湖快照（不推送 API）
pulsegrid-etl run --target-items 500 --dry-run

# Docker Compose 守护模式启动（首次自动拉齐 5,200+ 条，随后每 10 分钟增量巡检）
docker compose up --build -d
```
