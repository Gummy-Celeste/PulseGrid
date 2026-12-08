# PulseGrid（舆枢）· 系统架构设计

> 本文档是 Phase 0 的架构基线，后续各阶段以此为契约。任何偏离须先更新本文档。

## 1. Monorepo 目录树

```text
pulsegrid/
├── README.md                         # 项目总览 · 快速开始 · 架构图
├── DEPLOYMENT.md                     # Cloudflare 初始化 · 本地联调 · 打包提交规范
├── package.json                      # pnpm workspace 根脚本
├── pnpm-workspace.yaml
├── tsconfig.base.json                # TS 严格模式基线
├── .env.example · .editorconfig · .gitignore · .nvmrc
│
├── docs/
│   ├── ARCHITECTURE.md               # ← 本文件
│   └── DESIGN_SYSTEM.md              # 设计系统规范（令牌 / 排印 / 动效 / 交互法则）
│
├── packages/
│   └── shared-types/                 # 领域枚举 · D1 行类型 · SSE 契约（前端 + 边缘共用）
│       └── src/index.ts
│
├── apps/
│   ├── web/                          # Svelte 5 (Runes) + SvelteKit + TS · 零第三方样式库
│   │   ├── src/
│   │   │   ├── styles/               # 纯手写 CSS 设计系统（@layer reset,tokens,base,components,utilities）
│   │   │   │   ├── index.css         #   入口：层叠顺序声明
│   │   │   │   ├── reset.css · tokens.css · base.css
│   │   │   │   ├── motion.css · layout.css
│   │   │   │   └── components.css · utilities.css
│   │   │   ├── lib/
│   │   │   │   ├── theme/            #   主题 store（View Transitions）
│   │   │   │   ├── motion/           #   Spring / FLIP / WAAPI 参数中心
│   │   │   │   ├── ui/               #   Button · Badge · SegmentedControl · CommandPalette ·
│   │   │   │   │                     #   SlideOverDrawer · DataTable · MetricCard · FilterBar ·
│   │   │   │   │                     #   LiveUpdateBanner · Skeleton            (Phase 3)
│   │   │   │   ├── charts/           #   Canvas+SVG 混合引擎：Sparkline · TrendChart · 热力矩阵 · 力导向
│   │   │   │   ├── inspector/        #   右侧 Inspector 精查抽屉（全局单例）
│   │   │   │   ├── command-palette/  #   Cmd/Ctrl+K 全局命令面板
│   │   │   │   └── api/              #   Edge API client · SSE client · 客户端内存索引
│   │   │   ├── modules/              # ★ 按功能域彻底解耦，每个模块自带 components/stores/api/styles
│   │   │   │   ├── live-monitor/     #   实时热点监测脉冲流
│   │   │   │   ├── trend-analytics/  #   热点趋势演化 · 跨平台共振分析
│   │   │   │   ├── anomaly-alerts/   #   多维异常告警中心 · 规则引擎配置
│   │   │   │   ├── corpus-explorer/  #   结构化 + 非结构化数据湖检索 · 原文溯源
│   │   │   │   └── system-ops/       #   节点健康 · 爬虫调度 · 压测与导出
│   │   │   └── routes/               #   SvelteKit 路由（薄层，仅组装 modules）
│   │   └── static/
│   │
│   └── edge-api/                     # Cloudflare Workers + Hono + Zod
│       ├── wrangler.toml             #   Free Tier 默认 + 付费增强开关（DO / Queues / Containers / AI）
│       ├── migrations/               #   D1 SQL migrations（0001_init … ）
│       ├── src/
│       │   ├── index.ts              #   Hono 应用入口 · 路由挂载 · 全局错误处理
│       │   ├── routes/               #   news · topics · alerts · stats · ingest · stream(SSE) · media · export · admin
│       │   ├── middleware/           #   hmac-auth · admin-token · cors · cache(KV) · error
│       │   ├── storage/              #   d1.ts · r2.ts · kv.ts —— 三类存储的薄封装
│       │   ├── services/             #   anomaly-rules · ai-summary(Workers AI + 规则降级) · sim-injector
│       │   └── schemas/              #   Zod 契约（请求 / 响应 / Ingestion 批次）
│       └── test/                     #   vitest-pool-workers（Miniflare）接口单测
│
├── services/
│   └── crawler-etl/                  # Python 3.12 · Docker 容器化
│       ├── Dockerfile · docker-compose.yml · pyproject.toml
│       ├── src/pulsegrid_etl/
│       │   ├── sources/              #   每源一个 Adapter：thepaper · baidu · weibo · zhihu · kr36 · ithome · chinanews · bbc · hackernews
│       │   ├── core/                 #   token-bucket · tenacity 重试 · UA 池 · circuit-breaker · 断点状态
│       │   ├── pipeline/             #   清洗 · 分词 · TF-IDF · 情感 · SimHash/SHA-256 去重 · 聚类（Polars+DuckDB）
│       │   ├── anomaly/              #   四维异常引擎：burst · rank_velocity · cross_platform · sentiment_shock
│       │   ├── sink/                 #   HMAC 签名客户端 · 分片批量推送 · R2 直传
│       │   └── cli.py                #   `pulsegrid-etl crawl|etl|push|backfill|simulate`
│       ├── tests/
│       └── data/                     #   本地状态 / Parquet 缓存（gitignore）
│
└── scripts/
    ├── cloudflare/bootstrap.ps1      # 一键创建 D1 / R2 / KV 并回填 wrangler.toml
    ├── benchmark/load_test.py        # QPS · P50/P95/P99 · 错误率 · 缓存命中率 · 万条 ETL 耗时 → MD + JSON
    └── export/                       # export_samples.py（Top100 CSV/JSON/MD）· dataset_report.py（全量统计说明）
```

## 2. 混合云数据流架构

```mermaid
flowchart LR
  subgraph SRC["公开数据源（合规 · 低频）"]
    S1["澎湃 / 百度热搜"]
    S2["微博 / 知乎 热榜"]
    S3["36氪 / IT之家 / 中新网 RSS"]
    S4["BBC RSS / HackerNews API"]
  end

  subgraph DOCKER["Docker · services/crawler-etl（可部署于本机 / 云主机 / CF Containers）"]
    direction TB
    C["Async Crawler<br/>asyncio + httpx<br/>限流 · 退避 · UA 池 · 熔断 · 断点续爬"]
    P["Polars + DuckDB 清洗管线<br/>去 HTML · 编码归一 · UTC 时间<br/>jieba · TF-IDF · 情感 · SimHash 去重"]
    K["聚类 + 四维异常引擎<br/>Burst · Rank Velocity<br/>Cross-Platform · Sentiment Shock"]
    PUSH["Sink：HMAC-SHA256 签名<br/>分片批量 Ingestion"]
    C --> P --> K --> PUSH
  end

  subgraph CF["Cloudflare 公有云 · Free Tier 即可运行"]
    direction TB
    API["Workers · Hono + Zod<br/>REST + SSE"]
    D1[("D1 · 结构化<br/>sources · news_items<br/>heat_snapshots · topic_clusters<br/>anomaly_alerts · crawl_runs")]
    R2[("R2 · 非结构化数据湖<br/>raw/ · articles/ · media/ · exports/")]
    KV[("KV · 热榜 / KPI 缓存<br/>去重指纹集合")]
    AI["Workers AI（可选）<br/>研判摘要 · 自动降级"]
    API <--> D1
    API <--> R2
    API <--> KV
    API -.-> AI
  end

  subgraph UI["Svelte 5 前端 · Cloudflare Pages"]
    WEB["5 大模块 + Inspector 抽屉<br/>Cmd/K 命令面板<br/>Canvas+SVG 图表"]
  end

  S1 & S2 & S3 & S4 --> C
  PUSH == "POST /api/ingest/batches<br/>(HMAC · gzip · 分片)" ==> API
  PUSH -. "PUT raw/articles/media（经 Worker 写入）" .-> R2
  API == "SSE /api/stream" ==> WEB
  WEB -- "REST（KV 命中 &lt;50ms）" --> API

  subgraph TOOLS["课程交付工具链"]
    BM["scripts/benchmark<br/>load_test.py"]
    EX["scripts/export<br/>样本 + 统计报告"]
  end
  BM -. "压测" .-> API
  EX -. "读取" .-> API
```

### 2.1 一次完整批次的时序

```mermaid
sequenceDiagram
  autonumber
  participant CR as Crawler (Docker)
  participant ET as ETL / Anomaly (Docker)
  participant EG as Edge API (Worker)
  participant D1 as D1
  participant R2 as R2
  participant KV as KV
  participant UI as Web UI (SSE)

  CR->>CR: 并发抓取 N 源（令牌桶 / 重试 / 熔断）
  CR->>ET: 原始响应 + 正文 + 图片 URL
  ET->>ET: 清洗 → 分词 → TF-IDF → 情感 → 去重 → 聚类
  ET->>ET: 滑窗 MAD-Z / EWMA / 排名跃升 / 共振 / 情感突变
  ET->>EG: POST /api/ingest/batches（HMAC 签名，分片 ≤ 200 条）
  EG->>EG: 验签 + 时间戳 + nonce 防重放 + Zod 校验
  EG->>R2: raw/{date}/{source}/{batch}.json.gz · articles/{id}.md · media/{id}.webp
  EG->>D1: batch() 事务 UPSERT news_items / heat_snapshots / topic_clusters / alerts / crawl_runs
  EG->>KV: 失效并预热 board:hot · kpi:summary
  EG-->>UI: SSE heat_update / alert（仅发信号，不推数据体）
  UI->>UI: 顶部胶囊「● 新增 18 条 · 点击合入」（不重置滚动 / 不关抽屉）
```

## 3. D1 结构化表 ⟷ R2 非结构化对象 映射设计

### 3.1 关系总览

```mermaid
erDiagram
  sources ||--o{ news_items : "source_id"
  sources ||--o{ crawl_runs : "source_id"
  topic_clusters ||--o{ news_items : "topic_id"
  news_items ||--o{ heat_snapshots : "subject_id (item)"
  topic_clusters ||--o{ heat_snapshots : "subject_id (topic)"
  news_items ||--o{ anomaly_alerts : "subject_id (item)"
  topic_clusters ||--o{ anomaly_alerts : "subject_id (topic)"

  sources {
    text id PK
    text kind "ranking|feed"
    text health_status
    text circuit_state
    int  total_items
  }
  news_items {
    text id PK "ULID = R2 key 主干"
    text fingerprint UK "SHA-256"
    text simhash
    text source_id FK
    text title
    int  heat
    real sentiment_score
    text entities_json
    text topic_id FK
    text r2_raw_key
    text r2_content_key
    text r2_image_key
  }
  heat_snapshots {
    int  id PK
    text subject_type "item|topic"
    text subject_id
    text granularity "minute|hour"
    text bucket_start
    int  heat
    int  rank
    real slope
  }
  topic_clusters {
    text id PK
    text label
    int  platform_count
    real resonance_index
    text summary
  }
  anomaly_alerts {
    text id PK
    text type "4 维"
    text severity "P1|P2|P3"
    real z_score
    real baseline_mean
    real surge_ratio
    text status "active|acknowledged|resolved"
    int  simulated
  }
  crawl_runs {
    text id PK "batch_id"
    int  duration_ms
    int  inserted_count
    int  duplicate_count
    real error_rate
  }
```

### 3.2 D1 表 · 关键字段 · 索引策略

| 表 | 主键 / 唯一约束 | 联合索引（面向高频查询） | 服务的查询 |
|---|---|---|---|
| `sources` | `id` | `(enabled, health_status)` | 系统运维：节点健康面板 |
| `news_items` | `id`；`UNIQUE(fingerprint)` | `(published_at DESC)` · `(source_id, published_at DESC)` · `(category, heat DESC)` · `(topic_id, heat DESC)` · `(sentiment_label, published_at DESC)` · `(heat DESC)` | 实时榜单 / 分平台筛选 / 分类榜 / 簇内报道 / 情感筛选 |
| `news_fts`（FTS5 虚表） | rowid = news_items.rowid | `title_tokens`, `summary_tokens`（**jieba 预分词后写入**，规避 SQLite 默认分词器对中文无效的问题） | 语料检索：关键词全文检索 |
| `heat_snapshots` | `UNIQUE(subject_type, subject_id, source_id, granularity, bucket_start)` | `(subject_type, subject_id, granularity, bucket_start DESC)` · `(granularity, bucket_start)` | Sparkline / 趋势图 / Inspector 时序曲线；UPSERT 幂等 |
| `topic_clusters` | `id` | `(last_seen_at DESC)` · `(resonance_index DESC)` · `(platform_count DESC, last_seen_at DESC)` | 跨平台共振面板 / 聚类矩阵 |
| `anomaly_alerts` | `id` | `(status, severity, triggered_at DESC)` · `(subject_type, subject_id)` · `(type, triggered_at DESC)` | 告警中心默认视图（活跃 P1 优先）/ Inspector 关联告警 |
| `crawl_runs` | `id`（= batch_id） | `(started_at DESC)` · `(source_id, started_at DESC)` | 爬虫任务调度监控 / 报告审计 |

> **幂等性**：Ingestion 以 `fingerprint` 与 `heat_snapshots` 唯一键做 `INSERT … ON CONFLICT DO UPDATE`；爬虫重试 / 断点续爬重复推送不会产生脏数据。
> **D1 约束**：单 `batch()` 内语句数与单语句绑定参数数有限（≤ 100 个绑定参数）→ 分片 ≤ 200 条 / 分块写入，Phase 1 实测调优。

### 3.3 R2 对象 ⟷ D1 列映射

| R2 Key 模板 | 内容 | 谁写入 | 关联 D1 列 | 读取路径 |
|---|---|---|---|---|
| `raw/{yyyy-mm-dd}/{source}/{batch_id}.json.gz` | 原始抓取响应报文快照（gzip JSON：请求元数据 + 响应体 + 解析前字段） | Ingestion 路由（批次维度，一批一个对象） | `news_items.r2_raw_key`（同批次条目共享同一 key）· `crawl_runs.bytes_raw` | `GET /api/news/:id/raw`（Inspector「原始快照 JSON」页签，流式解压） |
| `articles/{item_id}.md` | 清洗后长文本正文 + 精选评论采样（Markdown：front-matter + 正文 + `## 评论抽样`） | Ingestion 路由 | `news_items.r2_content_key` · `content_chars` · `has_body` · `crawl_runs.bytes_content` | `GET /api/news/:id/content`（Inspector「原文」页签，Range 支持） |
| `media/{item_id}.webp` \| `.jpg` | 封面 / 配图缩略（≤ 640px，WebP 优先） | 爬虫容器下载+压缩 → Ingestion 路由 | `news_items.r2_image_key` | `GET /api/media/:id`（Worker 代理 + `Cache-Control: immutable` + CF Cache API） |
| `exports/{yyyymmddTHHmmssZ}/dataset.parquet` | 全量结构化数据集（Polars 导出，ZSTD 压缩） | 导出器 / `scripts/export` | 无（导出归档，清单记录在 KV `export:latest`） | `GET /api/export/:ts/dataset.parquet`（需管理 Token） |
| `exports/{ts}/sample_top100.csv` · `.json` · `.md` | 前 100 条结构化 + 非结构化关联样本（含 R2 链接与正文摘录） | 导出器 | 同上 | 前端「一键下载」 |
| `exports/{ts}/dataset_report.md` | 全量数据集统计说明（总量、完整率、体量分布、平台占比、情感 / 告警分布、时间跨度） | 导出器 | 同上 | 前端「一键下载」 |

**一致性策略**：先写 R2、后写 D1（D1 行是“可见性开关”）。若 D1 写失败，R2 中遗留的孤儿对象由每日清理任务按 `articles/*` 与 `news_items.r2_content_key` 对账回收；读路径永远以 D1 为准，不会出现“指向不存在对象”的坏链（Inspector 对缺失对象显示明确空状态而非报错）。

### 3.4 KV 键空间

| Key | 值 | TTL | 失效 / 预热 |
|---|---|---|---|
| `board:hot:{scope}:{window}` | 热榜聚合 JSON（scope = all / 平台 / 分类） | 30 s | Ingestion 完成后主动失效并预热 |
| `kpi:summary` | 首页 KPI 摘要 | 60 s | 同上 |
| `dedup:fp:{yyyymmddHH}` | 短周期指纹集合（紧凑位图 / 排序数组，用作 D1 之前的 O(1) 预过滤） | 6 h | 按小时滚动 |
| `cfg:rules` | 告警规则配置（阈值覆盖） | 无 | 管理写操作时更新 |
| `export:latest` | 最近一次导出清单 | 无 | 导出完成后更新 |

### 3.5 API 面（Phase 1 实现，此处固化契约命名）

| 方法 | 路径 | 说明 | 缓存 |
|---|---|---|---|
| GET | `/api/health` | 健康检查 | — |
| GET | `/api/board` | 实时热榜（`scope`/`window`/`category`/`cursor`） | KV 30 s |
| GET | `/api/kpi` | 首页 KPI 摘要 | KV 60 s |
| GET | `/api/news` · `/api/news/:id` | 列表（游标分页）· 详情 | 列表 KV / 详情 Cache API |
| GET | `/api/news/:id/{content,raw,series}` | R2 正文 · R2 原始快照 · 时序曲线 | 强缓存 |
| GET | `/api/media/:id` | 封面图代理 | immutable |
| GET | `/api/topics` · `/api/topics/:id` | 聚类事件 · 跨平台报道 | KV |
| GET | `/api/alerts` · PATCH `/api/alerts/:id` | 告警列表 · 确认 / 处置（管理 Token） | — |
| GET | `/api/search` | FTS5 检索 | — |
| GET | `/api/ops/{sources,runs}` | 节点健康 · 批次审计 | KV 15 s |
| POST | `/api/ingest/batches` | **HMAC-SHA256** 批量入库 | — |
| GET | `/api/stream` | **SSE** 实时事件 | — |
| POST | `/api/admin/{cache/purge,alerts/simulate}` | 清缓存 · `[模拟演练模式]` 异常注入（管理 Token） | — |
| GET | `/api/export/*` | 样本 / 统计报告下载 | R2 |

## 4. 关键工程决策（ADR 摘要）

| # | 决策 | 理由 |
|---|---|---|
| 1 | **前端为纯 SPA（adapter-static）**，与 Edge API 分离部署 | 数据源唯一、SSE 直连 Worker；前端产物可由 Cloudflare Pages 零成本托管；避免 SSR 与 Worker 绑定冲突 |
| 2 | **SSE 只推“信号”，不推数据体** | 保证“不打断阅读”的交互红线：客户端收到信号后仅在顶部显示胶囊，用户确认后才合入视图 |
| 3 | **Free Tier 默认路径 + Feature Flag 升级路径** | 课程环境无需付费；演示时可展示付费增强（DO 扇出 / Queues / AI）的架构完备性 |
| 4 | **R2 先写、D1 后写（D1 为可见性开关）** | 无两阶段提交条件下的最简单、可对账的一致性模型 |
| 5 | **jieba 预分词写入 FTS5** | SQLite 默认分词器不支持中文；在容器侧完成分词，Worker 侧零 CPU 开销 |
| 6 | **Modified Z-Score（MAD）+ EWMA 残差双判据** | 热度分布重尾、含极端值；中位数/MAD 抗干扰，EWMA 捕捉趋势中的偏离 |
| 7 | **Ingestion 分片 ≤ 200 条 + 幂等 UPSERT** | 适配 D1 绑定参数 / 批语句限制；断点续爬重放安全 |
| 8 | **`[模拟演练模式]` 告警带 `simulated=1` 且 UI 强标注** | 满足答辩演示需求，同时杜绝与真实数据混淆（诚信红线） |
