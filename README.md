# PulseGrid（舆枢）—— 社会热点新闻数据爬取与公有云实时监测系统

> **工业级云原生舆情遥测与大数据可观测性平台**
> 完整覆盖：**9 源大规模异步合规采集（5,875+ 条真实结构化与非结构化混合语料） → Docker 容器化 Polars / DuckDB / jieba 大数据 ETL 与四维异常检测 → Cloudflare Serverless 边缘计算与 D1 / R2 / KV 混合云存储 → 零第三方 UI 库的 Svelte 5 瑞士新扁平化（Swiss Neo-Flat）可视化大盘 → 自动化全栈压测与课程报告一键导出工具链**。

---

## 1. 系统混合云架构与实时数据流

```mermaid
flowchart LR
  subgraph SRC["9 大公开新闻与热榜源（多源异构采集）"]
    S1["澎湃新闻 · 中国新闻网"]
    S2["百度热搜 · 微博热搜 · 知乎热榜"]
    S3["36氪 · IT之家"]
    S4["BBC News · Hacker News"]
  end

  subgraph ETL["Docker 容器计算节点 · services/crawler-etl"]
    direction TB
    C["高并发异步爬虫 (asyncio + httpx HTTP/2)<br/>按域名令牌桶限流 · 指数退避 · UA 池 · 单源熔断 · 断点续爬"]
    P["大数据清洗与 NLP 管线 (Polars + DuckDB + jieba)<br/>去 HTML · NFKC 归一 · SimHash/SHA-256 去重<br/>双模分词 · 否定修正情感极性 · TF-IDF 余弦聚类"]
    A["四维统计异常引擎 (Anomaly Engine)<br/>Burst (MAD Modified-Z + EWMA) · Rank Velocity<br/>Cross-Platform Resonance · Sentiment Shock"]
    K["安全入库通道 (HMAC-SHA256 + Gzip 分片 ≤30 条)"]
    C --> P --> A --> K
  end

  subgraph CF["Cloudflare 公有云边缘架构 · apps/edge-api"]
    direction TB
    GW["Cloudflare Workers (Hono + TypeScript + Zod)<br/>RESTful API · SSE 实时信号流 · 媒体不可变缓存代理"]
    D1[("Cloudflare D1 (SQLite)<br/>6 核心表 + FTS5 中文全文索引<br/>+ Nonce 防重放表")]
    R2[("Cloudflare R2 对象数据湖<br/>raw/*.json.gz · articles/*.md<br/>media/*.webp · exports/*")]
    KV[("Cloudflare KV + L1 内存<br/>epoch 版本戳秒级失效<br/>SSE 50 帧断线补发环")]
    AI["Workers AI（可选开关）<br/>边缘 LLM 研判摘要 · 自动降级规则引擎"]
    GW <--> D1
    GW <--> R2
    GW <--> KV
    GW -.-> AI
  end

  subgraph WEB["Svelte 5 (Runes) 前端 · apps/web"]
    UI["Swiss Neo-Flat 双主题 (oklch)<br/>5 大解耦模块 · 右侧 Inspector 精查抽屉<br/>Cmd/Ctrl+K 全局面板 · Canvas+SVG 混合图表"]
  end

  S1 & S2 & S3 & S4 --> C
  K == "PUT /api/ingest/objects & POST /api/ingest/batches" ==> GW
  GW == "GET /api/stream (SSE 轻量信号)" ==> UI
  UI -- "REST + SWR 内存缓存 (KV 命中 13ms)" --> GW
```

---

## 2. 核心工程特性与红线兑现矩阵

| 维度 | 架构与设计实现 | 对应代码与文档 |
|---|---|---|
| **前端零第三方样式/UI 库** | **0 Tailwind / Bootstrap / AntD / MUI**；100% 纯手写现代原生 CSS（`@layer`、`oklch()` 双主题、`@property`、`subgrid`、`@container`、`:has()`、View Transitions、原生 `<dialog>`、`tabular-nums` 等宽数字） | [`apps/web/src/styles/`](apps/web/src/styles/index.css) · [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) |
| **前沿响应式与物理动效** | **Svelte 5 Runes**（`$state`, `$derived`, `$effect`, `$props`，零遗留语法）；榜单重排采用 `svelte/animate` **FLIP 位移动画**；数值滚动与分段指示器采用 `svelte/motion` **`Spring` 弹簧物理**；严格响应 `prefers-reduced-motion` | [`apps/web/src/lib/ui/`](apps/web/src/lib/ui/DataTable.svelte) · [`springs.ts`](apps/web/src/lib/motion/springs.ts) |
| **自定义 Canvas + SVG 图表** | 仅借用 `d3-scale` / `d3-shape` / `d3-force` 数学计算，手写高 DPI 迷你火花线（`Sparkline`）、9 平台趋势演化面积/折线图（含异常触发打点）、跨平台共振矩阵热力图与媒体—话题力导向聚类图 | [`apps/web/src/lib/charts/`](apps/web/src/lib/charts/TrendChart.svelte) |
| **Apple HIG & Google UX** | 浏览零登录阻断（右上角轻量 Token 解锁写操作）；SSE 新数据到达仅浮现顶部非侵入胶囊 `● 新增 N 条热点动态 · 点击合入视图`（绝不重置滚动条或关闭抽屉）；点击任意行右侧滑出 **Inspector 精查抽屉**；全局 **`Cmd/Ctrl + K`** 命令与 FTS5 毫秒检索面板 | [`InspectorDrawer.svelte`](apps/web/src/lib/inspector/InspectorDrawer.svelte) · [`CommandPalette.svelte`](apps/web/src/lib/command-palette/CommandPalette.svelte) |
| **混合云存储一致性** | **先写 R2 非结构化资产、后写 D1 事务作为可见性开关**；全链路 `ON CONFLICT DO UPDATE` 幂等；支持 HTTP `Range` 206 流式读正文与 `If-None-Match` 304 不可变图片代理；Free Tier 开箱即用并预留 Paid 增强开关 | [`apps/edge-api/src/`](apps/edge-api/src/services/ingest.ts) · [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| **多源爬虫与四维异常引擎** | 9 大真实公开源（澎湃、中新网、36氪、IT之家、百度、微博、知乎、BBC、HN）；Polars 列式清洗 + DuckDB Arrow OLAP + jieba 分词 + TF-IDF 余弦聚类；四维异常（Burst Spike / Rank Velocity / Cross-Platform Resonance / Sentiment Shock） | [`services/crawler-etl/`](services/crawler-etl/src/pulsegrid_etl/cli.py) |

---

## 3. 实测数据集规模与性能压测摘要

> 完整统计与压测原始报告已固化于仓库，可直接附入课程期末论文：
> - **全量数据集统计说明报告**：[docs/DATASET_REPORT.md](docs/DATASET_REPORT.md)
> - **全栈性能压测与万条 ETL 基准报告**：[docs/BENCHMARK_REPORT.md](docs/BENCHMARK_REPORT.md)

### 3.1 真实混合语料入库指标（9/9 源 `healthy`）
- **D1 结构化新闻实体**：**5,875 条**（核心结构化字段与 TF-IDF 实体完整率 **100%**，摘要完整率 **96.1%**，时序热度快照 **16,500+ 条**，跨报道聚类事件簇 **1,117 个**）。
- **R2 非结构化数据湖**：清洗后长文 Markdown 语料 `articles/{id}.md` **4,453 篇**（总字数 **91+ 万字**，单篇最长 14,005 字）、原始抓取报文 `raw/{date}/{source}/{run}.json.gz` **100% 关联溯源**、WebP 缩略配图 **385 张**。
- **四维真实异常检出**：共检出真实异常告警 **221 条**（覆盖 `P1 / P2 / P3` 全级别与 `burst_spike` / `sentiment_shock` / `cross_platform` / `rank_velocity` 全四维；`[模拟演练模式]` 数据通过 `simulated=1` 严格物理隔离）。

### 3.2 边缘 API 与大数据 ETL 压测关键数据
- **边缘热缓存单路读取（`c=1`）**：平均延迟 **13.33 ms**（P50 `12.97 ms`，P95 **17.29 ms**，缓存命中率 **100.0%**，显著低于 <50ms 目标）。
- **边缘热缓存高并发吞吐（`c=24`）**：**133.84 QPS**，错误率 **0.0%**。
- **边缘冷缓存 D1 穿透读取（`c=1`）**：平均延迟 **39.75 ms**（P95 **46.62 ms**，0.0% 错误率）。
- **SSE 20 路并发长连接广播扇出**：送达率 **100.0%**，端到端广播平均延迟 **74.03 ms**（P95 **85.82 ms**）。
- **Polars + DuckDB + jieba + 四维异常单万条吞吐**：10,000 条真实混合语料全流程总耗时 **27.33 秒**（处理吞吐 **366.0 条/秒**）。

---

## 4. Monorepo 工程结构

```text
pulsegrid/
├── apps/
│   ├── web/                    # Svelte 5 (Runes) + SvelteKit + TS 前端（零第三方 CSS/UI 库）
│   │   └── src/
│   │       ├── styles/         #   @layer reset, tokens(oklch), base, motion, layout(subgrid), components, utilities
│   │       ├── lib/            #   api/ · charts/(Canvas+SVG) · inspector/ · command-palette/ · shell/ · ui/
│   │       ├── modules/        #   5 大彻底解耦业务功能域：
│   │       │   ├── live-monitor/     # 01 实时热点监测脉冲流
│   │       │   ├── trend-analytics/  # 02 热点趋势演化与跨平台共振分析
│   │       │   ├── anomaly-alerts/   # 03 多维异常告警中心与规则引擎配置
│   │       │   ├── corpus-explorer/  # 04 结构化+非结构化混合数据湖检索
│   │       │   └── system-ops/       # 05 节点健康、ETL 审计与报告样本一键导出
│   │       └── routes/         #   / · /trends · /alerts · /corpus · /ops · /design
│   └── edge-api/               # Cloudflare Workers + Hono + Zod（D1 + R2 + KV + SSE + HMAC）
├── services/
│   └── crawler-etl/            # Python 3.12+ 容器化 9 源异步爬虫 + Polars/DuckDB/jieba + 四维异常引擎
├── packages/
│   └── shared-types/           # 跨端共享领域类型、D1 行契约与 SSE 协议
├── scripts/
│   ├── cloudflare/bootstrap.ps1          # Cloudflare D1 / R2 / KV 资源一键初始化脚本
│   ├── benchmark/load_test.py            # 全栈自动化压测与单万条 ETL 基准脚本
│   └── export/export_deliverables.py     # Top 100 关联样本 (CSV/JSON/MD) + 全量统计报告 + Parquet 导出器
├── docs/
│   ├── ARCHITECTURE.md         # 详细架构、时序图、D1 ER 图、R2/KV 映射与 ADR
│   ├── DESIGN_SYSTEM.md        # Swiss Neo-Flat 设计令牌、排印、物理动效与 HIG/UX 落地规范
│   ├── BENCHMARK_REPORT.md     # 实测性能压测报告
│   └── DATASET_REPORT.md       # 实测全量数据集统计说明报告
└── DEPLOYMENT.md               # 本地联调、Docker 部署、Cloudflare 上线与答辩演示手册
```

---

## 5. 五分钟快速启动（本地全栈开箱即用）

> 环境要求：Node.js ≥ 20.18（推荐 22）、pnpm ≥ 9（可通过 `corepack pnpm` 调用）、Python ≥ 3.12（或 Docker Desktop）。

```bash
# 1. 安装前端与边缘网关依赖
corepack pnpm install

# 2. 初始化本地模拟 D1 数据库并启动 Cloudflare Edge API (http://127.0.0.1:8787)
cp apps/edge-api/.dev.vars.example apps/edge-api/.dev.vars
corepack pnpm db:migrate:local
corepack pnpm dev:api

# 3. 运行多源爬虫与大数据 ETL 入库（Docker 一键启动，或使用本地 Python 虚拟环境）
docker compose -f services/crawler-etl/docker-compose.yml up --build -d
# （无 Docker 时本地直接运行：cd services/crawler-etl && python -m venv .venv && .venv/Scripts/pip install -e . && .venv/Scripts/pulsegrid-etl run --target-items 5500 --trigger backfill）

# 4. 启动 Svelte 5 前端大盘 (http://localhost:5173)
corepack pnpm dev:web
```

### 一键运行测试、压测与报告样本导出

```bash
corepack pnpm -r typecheck                         # 全工作区 TS + Svelte 5 Runes + A11y 零警告检查
corepack pnpm -r test                              # Workerd/Miniflare 边缘集成单测 + 前端工具单测
python scripts/benchmark/load_test.py              # 生成性能压测报告 (docs/BENCHMARK_REPORT.md)
python scripts/export/export_deliverables.py       # 导出 Top 100 样本 (CSV/JSON/MD) + 统计报告 + Parquet
```

完整公有云上线指南、答辩现场演示剧本与课程作业提交规范请查阅 **[DEPLOYMENT.md](DEPLOYMENT.md)**。
