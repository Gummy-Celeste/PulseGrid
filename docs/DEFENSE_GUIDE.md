# 《PulseGrid（舆枢）——社会热点新闻数据爬取与公有云实时监测系统》
## 《云计算与大数据技术》期末大作业答辩终极指导手册

> **文档定位**：本手册严格基于当前项目工作区（`PulseGrid` Monorepo）的 **100% 真实落盘源码、数据库迁移脚本、GitHub Actions 生产工作流与 Cloudflare 线上配置** 编写。文中出现的每一个文件名、函数名、SQL 字段、数学公式、阈值常数、API 路由与云端绑定名均可直接在代码库中逐行核验，同时将系统每一处设计与授课教师 **全部 12 份课堂课件（《1.1》至《7.2》）** 的核心考点做了精准对齐，可直接作为答辩演讲稿、源码走读地图与老师追问的应答词典。

---

## 答辩前 3 分钟上台速记卡（电梯演讲 & 口误防呆）

### 1. 一句话讲清你的系统是什么
> “老师好，我设计并上线运行的项目叫 **PulseGrid（舆枢）**，是一套采用 **‘云—边—端’协同 Serverless 架构** 的多源社会热点新闻定向采集、大数据预处理挖掘与实时异常监测公有云系统（线上生产域名：`https://gummy.dpdns.org`）。”

### 2. 30 秒讲清端到端闭环（紧扣大数据生命周期五阶段）
1. **数据采集（GitHub Actions / Docker 容器节点）**：Python 3.12 异步高并发采集器（`asyncio` + `httpx`），内置按域名令牌桶限流、指数退避重试与三态熔断器，覆盖 **9 大中外主流公开新闻与热榜源**（澎湃新闻、中国新闻网、36氪、IT之家、百度热搜、微博热搜、知乎热榜、BBC News、Hacker News）。
2. **数据预处理与挖掘（Polars + DuckDB + jieba + NumPy）**：在计算节点内完成 HTML 清洗、Unicode NFKC 归一化、UTC 时间对齐、双层指纹去重（SHA-256 + 64-bit SimHash）、`jieba` 分词、8 大领域多分类、带否定翻转与程度副词加权的情感计算、**向量化 TF-IDF 中心锚点余弦相似度事件聚类**、**跨平台共振指数构造** 以及 **四维统计学离群点异常检测（含 Modified Z-Score / MAD 与 EWMA）**。
3. **云端混合分层存储（Cloudflare D1 + R2 + KV）**：经 **HMAC-SHA256 签名 + Nonce 防重放** 的 Gzip 批量通道写入边缘网关 `pulsegrid-api`（Cloudflare Workers + Hono + Zod），实现 **D1 关系库（结构化元数据 + FTS5 全文索引）+ R2 对象存储（非结构化 Markdown 正文、`.json.gz` 原始报文、`.webp` 缩略配图）+ KV 键值缓存（热榜聚合与纪元失效环）** 的三层联动。
4. **边缘分发与可视化交互（Cloudflare Pages + Svelte 5）**：零第三方 UI/CSS 框架，纯手写现代 CSS `@layer` 设计系统与 Canvas + SVG 混合可视化引擎（火花线、多平台趋势图、话题×平台共振热力矩阵、`d3-force` 力导向拓扑图），支持 SSE 实时流推送、滑出式渐进披露溯源抽屉、`Cmd/Ctrl + K` 全局命令面板与隔离式异常演练沙盒。

### 3. ⚠️ 答辩防口误最高警示（上台前默念三遍）
- **千万别把 `KV` 念成 `RV`！** Cloudflare 的三剑客是 **D1**（边缘 SQLite 关系型数据库）、**R2**（兼容 S3 的零出口流量费对象存储）、**KV**（**Key-Value**，全球分布式边缘键值缓存存储，读作 **K-V**，代表 Key-Value 键值对，绝对不是 RV！）。
- **千万别说“点网页上的刷新按钮会去触发 GitHub 现场爬网页”！** 本系统采用工业界标准的 **“读写分离 / 采读解耦”** 架构：后台由外部 `cron-job.org` 每 30 分钟调用 GitHub REST API `/dispatches` 准点触发 GitHub Actions（或手动点击 `workflow_dispatch`）独立采集入库；网页上的「刷新视图」按钮是零副作用的高速边缘读取（从 Cloudflare Workers / KV / D1 拉取最新已入库快照），保证百万观众并发看榜也不会把源站打挂。

---

## 全书章节导航

- [模块零：全局架构全景、基础设施与技术栈总览](#模块零全局架构全景基础设施与技术栈总览)
- [模块一：实时热点监测模块（含定向采集与多源数据预处理）](#模块一实时热点监测模块含定向采集与多源数据预处理)
- [模块二：趋势演化与跨平台共振模块](#模块二趋势演化与跨平台共振模块)
- [模块三：异常告警中心模块](#模块三异常告警中心模块)
- [模块四：全局与多维筛选系统（跨模块通用端边协同机制）](#模块四全局与多维筛选系统跨模块通用端边协同机制)
- [模块五：系统韧性（熔断机制）与数据资产导出功能](#模块五系统韧性熔断机制与数据资产导出功能)
- [模块六：管理员模式（动态阈值配置、异常演练沙盒与实时推送测试）](#模块六管理员模式动态阈值配置异常演练沙盒与实时推送测试)
- [模块七：其余已实现模块全景补全（语料库、运维审计、Spotlight、纯 CSS 设计系统与自动化压测）](#模块七其余已实现模块全景补全)
- [模块八：答辩高频追问实战 Q&A（紧扣老师专业背景的 12 道硬核问答）](#模块八答辩高频追问实战-qa紧扣授课老师视角)
- [附录：老师全部 12 份课堂课件 → 本项目源码落地总映射速查表](#附录老师全部-12-份课堂课件--本项目源码落地总映射速查表)

---

# 模块零：全局架构全景、基础设施与技术栈总览

## 0.1 核心原理与概念拆解：云边协同 Serverless 分布式架构 vs 传统集中式架构

- **一句话大白话类比**：传统集中式架构就像“全校师生挤去唯一一间食堂窗口打饭，大厨一边炒菜（爬虫+算法）一边盛饭（网页查询），炒糊一锅全校饿肚子”；而本系统的 **云边协同分布式架构** 就像“中央净菜工厂（GitHub Actions / Docker 容器每半小时集中洗切炒好配餐）+ 遍布全球每栋宿舍楼下的智能保温自提柜（Cloudflare 全球 300+ 边缘节点 Workers + KV + D1 + R2）”，同学下楼开柜 **13 毫秒** 就能拿到热饭，就算净菜工厂停电检修，自提柜里的餐食依然秒开不宕机。
- **答辩级专业表述**：
  传统单机/集中式架构将爬虫进程、NLP 计算、MySQL 数据库与 Web 后端耦合在同一台中心虚拟机（单点 SPOF）中，面临三大致命缺陷：① **单点失效风险**（爬虫内存暴涨或被封禁拖垮 Web 服务）；② **计算与 I/O 资源争抢导致的性能瓶颈**（高频分词矩阵运算阻塞用户 HTTP 查询）；③ **远距离网络拥塞与高延迟**。
  PulseGrid 采用 **“重计算批流采集层（GitHub Actions / 容器） + 无服务器全球边缘服务层（Cloudflare Workers / Pages） + 多模态分层云存储层（KV + D1 + R2）”** 的三层解耦分布式架构：
  1. **计算与服务彻底物理隔离**：CPU 密集的网页解析、`jieba` 分词、$N \times V$ 矩阵余弦聚类在独立的 Ubuntu Runner / Docker 容器内完成，算完即释放（按需弹性伸缩，空闲零成本）。
  2. **边缘就近低延迟访问（Edge Computing）**：静态前端（Cloudflare Pages）与 API 网关（Cloudflare Workers V8 Isolate）部署在全球边缘节点，配合双层缓存（Isolate L1 内存 + KV L2 边缘键值），实测热缓存单路平均延迟仅 **13.33 ms**（P95 **17.29 ms**）。
  3. **多模态数据按温热与结构分层落盘**：结构化关系数据入 D1、非结构化长文与多媒体入 R2、高频聚合读快照入 KV，彻底消除单一数据库的存储膨胀与锁竞争。

### 全局端到端数据流架构图（100% 对应真实线上拓扑）

```mermaid
flowchart LR
  subgraph Sources["外部异构数据源层 (9 大公开源)"]
    S1["热榜型 (ranking x 5)<br/>澎湃 / 百度 / 微博 / 知乎 / HN"]
    S2["流媒体型 (feed x 4)<br/>中新网 / 36氪 / IT之家 / BBC"]
  end

  subgraph Compute["分布式采集与大数据 ETL 层 (GitHub Actions / Docker)"]
    C1["ResilientHttpClient<br/>按域名令牌桶(4 req/s) + UA 轮换<br/>Tenacity 指数退避 + 三态熔断器"]
    C2["Polars + jieba 预处理管线<br/>NFKC 清洗 / UTC 对齐 / 8 类分类<br/>SHA-256 精确去重 + SimHash 近重折叠"]
    C3["特征工程与无监督挖掘<br/>跨源对数分位热度归一化<br/>TF-IDF 锚点余弦聚类 (>=0.36)<br/>共振指数构造 + DuckDB 小时桶聚合"]
    C4["四维统计学异常引擎<br/>Modified Z-Score(MAD) + EWMA<br/>Rank Velocity / 共振 / 负面冲击"]
    S1 --> C1
    S2 --> C1
    C1 --> C2 --> C3 --> C4
  end

  subgraph Edge["Cloudflare 公有云边缘网关与分层存储层"]
    W["Cloudflare Workers (pulsegrid-api)<br/>Hono + Zod + HMAC-SHA256 验签<br/>D1 Nonce 防重放 + SSE 实时流"]
    D1[("Cloudflare D1 (SQLite)<br/>sources / news_items / news_fts<br/>topic_clusters / heat_snapshots<br/>anomaly_alerts / crawl_runs")]
    R2[("Cloudflare R2 对象数据湖<br/>raw/{date}/{src}/{run}.json.gz<br/>articles/{id}.md<br/>media/{id}.webp")]
    KV[("Cloudflare KV (CACHE)<br/>stream:state (纪元+50条事件环)<br/>c:board:* / c:kpi:* / cfg:rules")]
    C1 -- "POST /api/ingest/objects<br/>(.json.gz & .webp 直传)" --> W
    C4 -- "POST /api/ingest/batches<br/>(Gzip JSON <=35条/批)" --> W
    W <--> D1
    W <--> R2
    W <--> KV
  end

  subgraph Client["终端视图层 (Cloudflare Pages: gummy.dpdns.org)"]
    UI["Svelte 5 Runes SPA<br/>5 大业务模块 + 滑出式 Inspector<br/>Spotlight 命令面板 + Canvas/SVG 图表"]
    W -- "REST JSON + Edge Cache<br/>& GET /api/stream (SSE)" --> UI
    UI -- "GET /api/admin/rules (同步阈值)" --> W
  end
```

---

## 0.2 功能设计与工程机制详解

### 1. 容器技术（Docker）与 GitHub Actions 云端执行环境的衔接关系
- **一句话大白话**：`Dockerfile` 把 Python 3.12、分词词典、Polars/DuckDB 算子打包成一个“标准集装箱”，既可以在你自己的笔记本或阿里云/腾讯云 Linux 服务器上用 `docker compose up -d` 24 小时常驻运行（`daemon` 模式），也可以在 GitHub Actions 的云端一次性 Ubuntu 虚拟机里直接安装同一个 Python 包（`pulsegrid-etl`）执行单次抓取（`run` 模式）后秒级销毁，做到 **“一套核心包，两种托管态（容器常驻态 / Serverless CI 定时态）”**。
- **工程细节（`services/crawler-etl/Dockerfile` & `docker-compose.yml`）**：
  - **多阶段构建（Multi-stage Build）**：第一阶段 `FROM python:3.12-slim AS builder` 创建 `/opt/venv` 独立虚拟环境并编译安装依赖；第二阶段 `FROM python:3.12-slim AS runtime` 仅拷贝编译好的 `/opt/venv` 与 `src` 源码，剥离构建缓存以缩减镜像体积。
  - **最小权限安全加固**：在镜像内创建非特权用户 `pulsegrid`（`UID=10001`, `GID=10001`），通过 `USER pulsegrid` 拒绝以 `root` 身份运行网络爬虫，防止解析恶意网页时的容器逃逸风险。
  - **数据卷持久化（Docker Volume）**：挂载命名卷 `crawler_state:/data`（环境变量 `CRAWL_STATE_DIR=/data/state`），将断点游标与历史热度序列持久化在宿主机卷中，容器重启不丢失历史水位。
  - **双入口无缝切换（`cli.py`）**：
    - `Dockerfile` 默认 `ENTRYPOINT ["pulsegrid-etl"]` + `CMD ["daemon", "--interval", "600", "--initial-target", "5200", "--incremental-target", "900"]`：用于 Docker 常驻守护，首次冷启动自动回补 ≥5,200 条真实混合语料，之后每 600 秒（10 分钟）增量巡检 900 条。
    - GitHub Actions 调用 `pulsegrid-etl run --target-items 360 --trigger schedule`：执行完单轮“拉取云端动态规则 → 9 源并发采集 → ETL 与聚类 → 四维异常检测 → HMAC 签名分批推送至 Cloudflare（Worker 先读后写去重）”后立刻以退出码 `0` 干净退出，绝不阻塞或浪费 CI 分钟数。

### 2. GitHub Actions 工作流（`.github/workflows/pulsegrid-collector.yml`）与 `cron-job.org` 外部调度全解析
当前仓库中实际生效的生产工作流文件为 **`.github/workflows/pulsegrid-collector.yml`**（工作流显示名称 `name: PulseGrid crawler`）：
1. **外部准点调度 + 手动触发机制（`on: workflow_dispatch`）**：
   - 由于 GitHub 原生 `schedule` Cron 在公共资源池下常出现数十分钟延迟或漏触发，我们移除了原生 `schedule:`，统一保留带可选参数（`target_items` 默认 `360`、`trigger` 默认 `schedule`）的 **`workflow_dispatch`**。
   - 线上定时调度由外部 **`cron-job.org`** 每 30 分钟向 `POST https://api.github.com/repos/Gummy-Celeste/PulseGrid/actions/workflows/pulsegrid-collector.yml/dispatches` 发送携带 Fine-grained PAT 的 `{"ref":"main"}` 请求准点触发；同时仍支持在 GitHub 网页 Actions 标签页一键手动点击 `Run workflow`。
2. **权限最小化与并发互斥锁**：
   - `permissions: contents: read`：将 `GITHUB_TOKEN` 权限收敛为只读代码，遵循最小权限原则。
   - `concurrency: { group: pulsegrid-crawler, cancel-in-progress: false }`：防止上一轮爬虫若因网络波动尚未结束时，下一轮任务并发撞车造成重复推送，且 `cancel-in-progress: false` 保证正在入库的任务不会被腰斩。
3. **运行环境与密钥安全注入**：
   - 运行于 `ubuntu-latest`，设置 `timeout-minutes: 20` 安全熔断上限，默认工作目录 `services/crawler-etl`。
   - 从 **GitHub Repository Secrets** 安全注入 `PULSEGRID_API_BASE`（线上 Worker 根域名 `https://pulsegrid-api.testanigerardito599.workers.dev`）与 `PULSEGRID_HMAC_SECRET`（与 Worker 端 `INGEST_HMAC_SECRET` 对齐的 HMAC 密钥），源码与日志中零明文暴露；设置 `CRAWL_CONCURRENCY='8'`、`CRAWL_TARGET_ITEMS='360'`、`CRAWL_BODY_ENRICH_PER_SOURCE='25'`、`CRAWL_IMAGE_DOWNLOAD_LIMIT='40'`、`CRAWL_STATE_DIR=/tmp/pulsegrid-state`。
4. **5 步流水线步骤与日志核验位置**：
   - Step 1 `Check out repository`（`actions/checkout@v4`）→ Step 2 `Set up Python`（`actions/setup-python@v5`，Python `3.12`，开启基于 `services/crawler-etl/pyproject.toml` 哈希的 `pip` 依赖缓存加速）→ Step 3 `Install crawler`（`pip install .` 注册 `pulsegrid-etl` 命令）→ Step 4 `Validate required secrets`（校验两个 Secret 非空且 URL 必须以 `https://` 开头，否则输出 `::error::` 标红阻断）→ Step 5 `Run one crawl and ingest`（执行 `pulsegrid-etl run --target-items "$CRAWL_TARGET_ITEMS" --trigger "$trigger"`）。
   - **日志查看位置**：GitHub 仓库 `Gummy-Celeste/PulseGrid` → 顶部 `Actions` → 左侧 `PulseGrid crawler` → 点进最新一次运行 → 点开 `crawl` 作业 → 展开 `Run one crawl and ingest`，即可看到结构化 JSON 汇总日志（含 `run_id`、`raw_fetched`、`clean_items`、`topics_clustered`、`snapshots_generated`、`alerts_triggered`、`etl_ms_per_10k` 及 `push.batches/inserted/updated/skipped/d1_rows_written/r2_articles`）。同时在前端 `/ops`（「系统状态与数据中心」→「采集与处理调度批次记录」）也能直接看到该批次落入 D1 `crawl_runs` 表的审计行！

### 3. Cloudflare 全栈托管与 D1 / R2 / KV 三层混合云存储分工（高频必考！）

> **🔔 答辩再次提醒**：这三层分别是 **D1**、**R2**、**KV**（**K-V，Key-Value 键值存储**，千万别嘴瓢说成 RV！）。

| 云服务组件 | 全称与本质定位 | 在本项目中的绑定名与线上实例 | 具体存储了什么数据 | 为什么要专门拆出这一层？ |
|---|---|---|---|---|
| **Cloudflare Pages** | 全球边缘静态站点托管与 CDN 分发平台（JAMstack / SPA） | 项目名 `pulsegrid`，绑定自定义主域名 `https://gummy.dpdns.org`（及 `pulsegrid-bkn.pages.dev`） | `@sveltejs/adapter-static` 编译产出的 HTML 外壳、带哈希指纹的 `/_app/immutable/` JS/CSS 静态包 | 静态资产由全球边缘节点零冷启动直出，与动态 API 完全解耦 |
| **Cloudflare Workers** | 基于 V8 Isolate（微隔离引擎）的 Serverless 边缘计算网关 | Worker 名 `pulsegrid-api`（`https://pulsegrid-api.testanigerardito599.workers.dev`） | 运行 Hono + TypeScript + Zod 路由、CORS 白名单、HMAC 验签、Bearer 管理鉴权、R2 流式代理与 SSE 事件流 | 毫秒级冷启动（无传统虚拟机/容器数秒启动开销），就近处理 API 请求与聚合编排 |
| **Cloudflare D1** | 基于 **SQLite** 的无服务器边缘关系型数据库（Relational DB） | 绑定名 `DB`，库名 `pulsegrid`（`26d70d2b-5bc9-455f-bc3e-1f79ac39b448`） | **8 张表**：`sources`（数据源健康与熔断态）、`news_items`（标准化新闻实体）、`news_fts`（FTS5 中文倒排全文索引）、`topic_clusters`（跨平台话题簇）、`heat_snapshots`（小时级热度快照）、`anomaly_alerts`（四维异常告警）、`crawl_runs`（ETL 批次审计日志）、`ingest_nonces`（防重放一次性随机数） | 提供强模式约束（`CHECK`/`UNIQUE`/外键）、多条件 `WHERE` 动态过滤、聚合统计（`GROUP BY`）、键集游标分页与全文检索 |
| **Cloudflare R2** | 兼容 **Amazon S3 API** 的零出口流量费云对象存储（Object Storage） | 绑定名 `LAKE`，桶名 `pulsegrid-lake` | **4 类非结构化对象键前缀**：<br/>1. `raw/{yyyy-mm-dd}/{source}/{run_id}.json.gz`（Gzip 压缩原始抓取响应快照）<br/>2. `articles/{item_id}.md`（带 YAML 溯源头的清洗后长文正文 + 评论抽样）<br/>3. `media/{item_id}.webp`（≤640px WebP 新闻缩略配图）<br/>4. `exports/{ts}/{file}`（离线归档集） | 关系库不适合存大体积长文本、二进制图片和 Gzip 原始包（会撑爆 SQLite 页缓存并消耗高昂行读写额度）；放 R2 成本极低且支持 HTTP `Range` 分片流式读取与 CDN 强缓存 |
| **Cloudflare KV** | **Key-Value** 全球边缘最终一致性键值存储（读极快，边缘内存级缓存） | 绑定名 `CACHE`（`2eb231296eb84f66b8225effade2adeb`） | 1. `stream:state`（全局数据纪元版本号 `epoch` + 单调序号 `seq` + 最近 50 条 SSE 事件环形缓冲区）<br/>2. `c:board:*` / `c:kpi:summary` / `c:stats:*` / `c:search:*` / `c:topics:*` / `c:ops:sources`（高频读接口 JSON 缓存）<br/>3. `cfg:rules`（动态四维异常告警阈值配置） | 将高频热榜与大盘 KPI 查询直接挡在 KV 边缘层（配合 Isolate 内 2s L1 Map），实测把 D1 冷查 `39.75ms` 压低至热命中 **`13.33ms`**，同时承载跨边缘节点的 SSE 广播状态 |

#### 🔗 D1 与 R2 是如何精准联动的？（S3 + RDS 经典元数据索引模式）
1. **确定性主键对齐**：爬虫在 `nlp.py -> make_hashes()` 中计算 `fingerprint = SHA-256(source_id + ":" + 规范化标题)`，取前 24 位十六进制作为新闻唯一 `id`（例如 `a3f9c0...`）。
2. **先写 R2 对象、后写 D1 索引（两阶段可见性保障）**：在 `apps/edge-api/src/services/ingest.ts -> ingestBatch()` 中，爬虫先直传 `.json.gz` 与 `.webp` 到 R2，Worker 再将正文写入 R2 `articles/{id}.md`，**最后**才在一个 D1 事务批（`db.batch`）中把指针列写入 `news_items` 表的三个字段：
   - `news_items.r2_raw_key` $\longrightarrow$ 指向 R2 中的 `raw/2026-12-08/thepaper/run_20261208T062047Z.json.gz`
   - `news_items.r2_content_key` $\longrightarrow$ 指向 R2 中的 `articles/{24位id}.md`
   - `news_items.r2_image_key` $\longrightarrow$ 指向 R2 中的 `media/{24位id}.webp`
   这样前端浏览列表时**只查 D1 的轻量数字与标题**（毫秒级），只有当用户点开某条新闻切到「全文正文」或「采集快照」页签时，Worker 才按 D1 里的对象键去 R2 按需流式读取（甚至对 `.json.gz` 在 Worker 内存中实时 `DecompressionStream('gzip')` 解压抽取单条原始报文），完美实现 **“结构化高速索引 + 非结构化海量低成本湖仓联动”**！

---

## 0.3 全套技术栈清单与选型决策理由（“为什么选它而不选常见替代品”）

| 层级 | 核心技术与版本 | 常见替代方案 | 答辩必杀回答：为什么选它而不选替代品？ |
|---|---|---|---|
| **前端框架** | **Svelte 5** (`^5.19`, 严格使用 `$state`/`$derived`/`$effect`/`$props` Runes) + **SvelteKit** (`^2.16`) + **TypeScript** (`^5.7`) | React 18 / Vue 3 | Svelte 5 是**编译时无虚拟 DOM（Zero Virtual DOM）**框架，信号级细粒度响应式直接编译为原生 DOM 指令，打包体积比 React 小 60%+，在高频实时榜单刷新、FLIP 位移动画与 Canvas 重绘场景下无 VDOM Diff 开销、主线程零卡顿 |
| **样式与设计系统** | **100% 纯手写现代原生 CSS**（`@layer`, CSS Variables, Subgrid, `@container`, `:has()`, 原生 `<dialog>`） | Tailwind CSS / Ant Design / Element Plus | 零外部 UI 库能彻底杜绝“千篇一律的后台模板味”与冗余 CSS 体积，严格通过 `@layer reset, tokens, base, components, utilities;` 管控层叠优先级，对标 Apple HIG × Google Material Clarity 实现工业级极简遥测界面 |
| **数据可视化** | **自研 Canvas + SVG 混合渲染引擎** + `d3-scale` / `d3-shape` / `d3-force` 纯数学底层模块 | ECharts / Chart.js / Highcharts | ECharts 全量包近 1MB 且默认皮肤重度同质化；我们只引入几 KB 的 D3 纯数学比例尺与力模拟物理引擎，底层用 DPR 自适应高清 `<canvas>` 绘制高密度曲线/热力格/拓扑边，上层叠 `<svg>` 承载无障碍坐标轴与键盘可聚焦异常打点，兼顾 60fps 帧率与极致视觉统一 |
| **边缘 API 网关** | **Cloudflare Workers** + **Hono** (`^4.7`) + **Zod** (`^3.24`) | Express / NestJS / FastAPI (中心化云服务器) | Hono 基于 Web Fetch 标准构建，路由树体积仅 ~14KB，原生适配 Cloudflare V8 Isolate，无冷启动等待；配合 Zod 实现入库批次与全部 Query 参数的运行时强类型校验 |
| **云端存储矩阵** | **Cloudflare D1** (SQLite + FTS5) + **Cloudflare R2** + **Cloudflare KV** | 单一云 RDS MySQL + 本地磁盘 + Redis | 全 Serverless 免运维且 Free Tier 开箱即用；D1 负责关系查询与 FTS5 全文检索，R2 免流量费存储非结构化正文/快照/图片，KV 用单键纪元号 `epoch` 巧妙解决边缘缓存一致性与 SSE 事件缓冲 |
| **高并发采集器** | **Python 3.12+** + `asyncio` + `httpx` (HTTP/2) + `tenacity` + `BeautifulSoup4` + `feedparser` + `Pillow` | Scrapy / Selenium / Playwright | 9 大公开新闻与热榜源均为 JSON/JSONP/RSS/SSR HTML 接口，无需拉起笨重的无头浏览器；`asyncio` + `httpx` 单进程协程并发配合主机级令牌桶与熔断器，内存占用不到 150MB，2 分钟即可完成千条级采集与 WebP 缩略图转码 |
| **大数据 ETL 与挖掘** | **Polars** (`>=1.12`, Rust 多线程列式引擎) + **DuckDB** (`>=1.1`, 内存向量化 OLAP) + **NumPy** (FP32 矩阵乘) + **jieba** (`>=0.42.1`) | Pandas / 重量级 Hadoop + Spark 集群 | 新闻每批次千条至万条规模下，拉起 JVM 系的 Hadoop/Spark 光集群启动就要数分钟（高射炮打蚊子）；Polars（Rust Apache Arrow 列式内存）+ DuckDB 嵌入式向量化 OLAP 比单线程 Pandas 快 5～15 倍，实测 **10,000 条中英混合新闻全套清洗+分词+TF-IDF 矩阵余弦聚类+时序聚合+四维异常检测仅需 27.33 秒（吞吐 365.9 条/秒）**，且可零成本跑在 GitHub Actions Runner 中 |
| **工程与运维** | **pnpm Workspace Monorepo** + **Docker 多阶段构建** + **GitHub Actions Cron** | 多仓库零散脚本 + 手工跑脚本 | `@pulsegrid/shared-types` 单一事实源保证前后端与数据库字段契约零漂移；GitHub Actions 定时托管 + Docker Compose 服务器部署双轨并存 |

---

## 0.4 代码实现与云端部署双坐标总表

- **【本地源码位置】**：
  - Monorepo 工作区与类型契约：`pnpm-workspace.yaml`、`packages/shared-types/src/index.ts`
  - GitHub Actions 定时采集工作流：`.github/workflows/pulsegrid-collector.yml`
  - Docker 容器与编排文件：`services/crawler-etl/Dockerfile`、`services/crawler-etl/docker-compose.yml`
  - Cloudflare Workers 配置与入口：`apps/edge-api/wrangler.toml`、`apps/edge-api/src/index.ts`
  - D1 数据库 Schema 与种子源：`apps/edge-api/migrations/0001_init.sql`、`apps/edge-api/migrations/0002_seed_sources.sql`
  - Cloudflare 一键初始化脚本：`scripts/cloudflare/bootstrap.ps1`
- **【线上部署位置】**：
  - GitHub 仓库与 Actions：`Gummy-Celeste/PulseGrid`（`main` 分支）→ Actions 工作流 `PulseGrid crawler`（`ubuntu-latest`，Secrets：`PULSEGRID_API_BASE`、`PULSEGRID_HMAC_SECRET`）
  - Cloudflare Pages 前端生产站点：`pulsegrid` 项目 → 自定义域名 `https://gummy.dpdns.org`、`https://www.gummy.dpdns.org`（构建产物目录 `apps/web/build`）
  - Cloudflare Workers 边缘网关：`pulsegrid-api` → `https://pulsegrid-api.testanigerardito599.workers.dev`
  - Cloudflare 存储实例：D1 数据库 `pulsegrid`（绑定 `DB`）、R2 存储桶 `pulsegrid-lake`（绑定 `LAKE`）、KV 命名空间 `CACHE`

> 🎓 **【对应老师课堂知识点】**
> - **《1.1 云计算概览》**：完整体现了云计算 **五大基本特性**（虚拟化资源池、网络访问、弹性使用资源、用户自配置资源、效用计算按量计费）、**三种服务模型与公有云/混合架构**（GitHub Actions Runner 对应容器化计算运行环境，Cloudflare Workers/Pages/D1/R2 对应 Serverless **PaaS** 平台层，最终交付给终端用户的 `https://gummy.dpdns.org` 舆情监测大盘对应 **SaaS** 应用层），以及 **云计算四层体系架构** 中的管理中间件层（任务调度、故障检测恢复、安全鉴权）与 SOA 服务接口层。
> - **《1.2 云计算概览》**：深度落地 **“云计算与大数据相互支撑”** 及 **“云计算与边缘计算——云边聚合计算模型（云数据中心—边缘服务器—终端层）”**：后台重度大数据 ETL 在云端计算节点异步批处理，高频查询与 SSE 推送下沉到离用户最近的 Cloudflare 边缘服务器节点，兼顾计算深度与 `<20ms` 极低访问延时。
> - **《2.1 & 2.2 虚拟化与容器技术》**：运用 **操作系统级虚拟化（Docker 容器技术）**，共享宿主机内核、秒级启动；`Dockerfile` 多阶段构建镜像（Image）、`docker-compose.yml` 挂载命名数据卷（Volume）与环境变量编排容器（Container），并无缝衔接到 GitHub Actions **代码流水线 CI/CD 自动化调度**。
> - **《3 云存储》**：严格对标 **经典对象存储 S3 模型（Bucket `pulsegrid-lake` + Object `[数据+元数据]` + REST API）**，以及课件重点强调的 **“对象存储 S3 与关系数据库 RDS 结合以加快索引与搜索速度”**（D1 存元数据与 R2 对象键索引，R2 存非结构化正文、Gzip 原始包与 WebP 图片，控制节点与存储节点分离）。
> - **《5.1 & 5.2 大数据概览》**：完整闭环 **大数据生命周期五阶段**（采集→预处理→**热/温/冷分层存储 `[KV 热缓存 / D1 温关系表 / R2 冷数据湖与 Parquet 归档]`**→批流挖掘→可视化）与 **DIKW 转化体系**（原始网页 Data → 标准化结构表 Information → 聚类话题与共振规律 Knowledge → 四维异常预警与研判摘要 Wisdom），同时吸收了 **维基百科高并发架构思想**（边缘就近访问、KV 缓存加速、读写存储分离、沙盒无损演练）。
> - **《7.2 大数据处理》**：以端边分离的 **分布式处理架构** 取代传统 **集中式处理架构**，规避单点失效、性能瓶颈与网络拥塞。
> - 💬 **答辩点题金句**：“老师，我们在架构设计上专门把您在《1.2》讲的 **云边聚合计算模型** 和《3 云存储》讲的 **S3 对象存储与关系数据库结合索引模式** 落到了实处：重计算 ETL 放在 GitHub Actions / Docker 容器层，结构化索引放 D1、非结构化正文和原始压缩报文放 R2 对象湖、高频热榜放 KV（Key-Value）边缘缓存，既彻底消除了传统集中式架构的单点瓶颈，又把热查询延迟压到了 13 毫秒。”

---

# 模块一：实时热点监测模块（含定向采集与多源数据预处理）

## 1.1 核心原理与概念拆解

### 1. 定向数据采集（Targeted Crawling）与多源数据集成（Data Integration）
- **一句话大白话类比**：9 个新闻平台就像 9 个说不同方言、用不同度量衡的菜市场——微博热搜给的是上百万的“搜索热度词”，36氪给的是带毫秒时间戳的“创投快讯 JSON”，中新网给的是 `specialcnsdata = {...}` 的“老式 JSONP 脚本”和“RSS XML”，Hacker News 给的是几百点的英文“Points 点赞数”。**多源数据集成与清洗** 就是充当“国家标准局”，把这 9 种完全异构的数据剥掉广告和 HTML 杂质、统一成 UTC 标准时间、消除同源重复稿件，并把相差几千倍的原始热度公平地换算到同一个 `[5,000, 1,000,000]` 的标准温度计上。
- **答辩级专业表述（精准解决数据集成五大难题）**：
  1. **覆盖 9 大异构公开源（5 个 `ranking` 热榜型 + 4 个 `feed` 资讯流型）**：
     按 `sources/__init__.py -> SOURCE_WEIGHTS` 配额权重分配：`thepaper`（澎湃新闻, `0.25`, 实时热榜 + 8 大频道 `startTime` 游标深度分页 + 移动站 `__NEXT_DATA__` 正文抽取）、`chinanews`（中国新闻网, `0.25`, 滚动 RSS + 7 大频道 JSONP 原始解码分页 + 详情页正文抽取）、`kr36`（36氪, `0.19`, `hotRankList` 热榜 + 7×24 快讯流 `pageCallback` 游标分页）、`ithome`（IT之家, `0.16`, 全文 RSS + 移动站 `ot` 毫秒游标分页 + 高评正文补抓，过滤 `isad` 广告）、`hackernews`（Hacker News, `0.15`, Firebase Top 100 位次映射 + Algolia REST 深度分页 + 高赞评论抽样）、`bbc`（BBC News, `0.06`, BBC 中文简体 + 全球 6 大频道 RSS + 正文抽取）、`baidu`（百度热搜, `0.05`, 实时/财经/汽车/电视剧/小说/游戏 6 大榜单）、`zhihu`（知乎热榜, `0.05`, 总榜 + 科学/数码/焦点/体育/影视 6 大分榜）、`weibo`（微博热搜, `0.02`, 置顶政务要闻 + 实时热搜 50 强，自动剔除 `is_ad == 1` 商业买榜广告）。
  2. **逐一攻克《7.1》多源数据集成的五大经典问题**：
     - **① 字段结构问题**：各源有的是嵌套 JSON、有的是 RSS XML、有的是 JSONP 脚本。通过适配器模式（继承 `BaseSourceAdapter`）统一解析映射为强类型 `RawCrawledItem` 数据类，再经 ETL 产出与 `@pulsegrid/shared-types` 完全一致的 27 列 `CleanNewsItem`。
     - **② 字段意义与量纲冲突问题（跨平台热度规格化公式！）**：微博单条热度动辄 `1,200,000`，而 Hacker News 热门帖只有 `300 points`，直接混排会导致大流量娱乐榜霸屏。我们在 `etl.py`（第 312–337 行）用 Polars 窗口函数 `over("source_id")` 实施 **“源内对数最小-最大规格化 + 绝对热度截断融合”**：
       令单条原始数值热度为 $h_{\text{raw}}$，先做对数平滑 $L = \ln(1 + h_{\text{raw}})$，在所属平台 $s$ 内部计算相对分位比：
       $$r_{\text{norm}} = \begin{cases} \dfrac{L - L_{\min}^{(s)}}{L_{\max}^{(s)} - L_{\min}^{(s)}}, & L_{\max}^{(s)} - L_{\min}^{(s)} > 10^{-6} \\ 0.5, & \text{otherwise} \end{cases}$$
       再融合源内分位（占主权重 `680,000`）与截断后的绝对原始量级（占次权重 `0.21`）及基础底分 `18,000`：
       $$\text{Heat} = \text{clip}\Big(\text{round}\big(680000 \cdot r_{\text{norm}} + 0.21 \cdot \min(h_{\text{raw}}, 1500000) + 18000\big),\ 5000,\ 1000000\Big)$$
       **代入数值算例**：假设 Hacker News 榜首帖经过公式合成后 $r_{\text{norm}} = 1.0, h_{\text{raw}} = 850000$，则 $\text{Heat} = 680000 \times 1.0 + 850000 \times 0.21 + 18000 = 876,500$；微博榜首 $r_{\text{norm}} = 1.0, h_{\text{raw}} = 1350000$，则 $\text{Heat} = 680000 + 283500 + 18000 = 981,500$。既消除了百万倍的跨站量纲鸿沟，又保留了超级爆款的头部区分度！
     - **③ 数据清洗（HTML 剥离、编码与时间规范化、缺失值处理）**：
       - `strip_html()` 使用 BeautifulSoup 彻底销毁 `<script>/<style>/<noscript>` 脏节点，执行 `unicodedata.normalize("NFKC", text)` 将全角字母数字/怪异空白统一归并为标准半角字符；标题少于 2 个字符或 URL 非 `http(s)://` 开头的脏记录直接丢弃并计入 `dirty_dropped`。
       - **缺失值回填**：若源站未提供 `summary` 摘要但抓到了正文 `md_body`，自动截取清洗后正文前 `200` 字填充摘要（`etl.py` 第 259–260 行）。
       - `parse_utc_iso()` 将秒级/毫秒级时间戳、RSS 的 `RFC-2822` 日期、无时区的北京时间字符串统一转换为毫秒精度 **UTC ISO-8601**（如 `2026-12-08T06:20:47.123Z`，可直接按字典序做 SQL 时间范围比较），且若发现源站时钟漂移超过未来 `+10 分钟` 则自动钳制回当前时刻 `now`。
     - **④ 字段冗余与数据重复问题（三级哈希 + 同源去重 vs 跨源保留）**：
       - `make_hashes()` 同时生成三个指纹：
         1. `fingerprint = SHA-256(source_id + ":" + 规范化标题)`（64 位 hex）：**同源唯一键**；前 24 位作为全局幂等主键 `id`。在 Polars 中先按 `["raw_heat_num", "comment_count"]` 降序排序，再对 `fingerprint` 执行 `.unique(keep="first")`，同一平台多个分榜重复出现的同一热点只保留热度最高的一条。
         2. `simhash`（64-bit 局部敏感哈希，16 位 hex）：在 `compute_simhash_hex()` 中基于 `blake2b` 64 位摘要对前 120 个词元加权（词权重 `+2`，并对 $\ge 4$ 字中文复合词额外切分二元词根权重 `+1` 增强短文本鲁棒性）。对同一平台内词元数 $\ge 10$ 的稿件，若与最近 120 篇已保留稿件的 **海明距离（Hamming Distance）$\le 2$**（`(int(a, 16) ^ int(b, 16)).bit_count() <= 2`），判定为同源近似改写重复稿并自动折叠！**注意精妙设计**：不同平台之间的相似报道**刻意不在此处折叠删除**，而是保留下来交给下一步的跨平台共振聚类引擎！
         3. `content_hash = SHA-256(规范化标题 + ":" + 规范化正文前240字)`：供跨平台精确转载识别直接归入同一话题簇。
     - **⑤ 数据冲突问题（增量幂等 UPSERT 冲突消解策略）**：当同一条新闻在后续轮次再次被抓到时，D1 的 `ON CONFLICT(fingerprint) DO UPDATE`（`apps/edge-api/src/services/ingest.ts` 第 129–137 行）采用精准的业务合并规则：`heat` 与 `last_seen_at` 更新为最新观测值；历史最高排名 `rank_best` 取 `MIN(rank_best, excluded.rank_best)`（名次数字越小越高）；评论数与正文字数取 `MAX(...)`；`summary`、`topic_id` 与三个 `r2_*_key` 采用 `COALESCE(excluded.x, x)` 防止后续简版热榜把之前已抓到的全文正文指针冲掉！

### 2. 8 大热点领域划分机制（规则词典优先级匹配 + 源频道提示 + 兜底机制）
- **划分的 8 个标准领域枚举（`packages/shared-types/src/index.ts` & `nlp.py`）**：
  1. `society`（**社会**）
  2. `politics`（**时政**）
  3. `finance`（**财经**）
  4. `tech`（**科技**）
  5. `entertainment`（**娱乐**）
  6. `sports`（**体育**）
  7. `world`（**国际**）
  8. `other`（**其他**）
- **分类判定算法与兜底优先级（`nlp.py -> infer_category(title, summary, hint)`，第 280–395、555–564 行）**：
  - **第一步（最高优先级：中英双语领域关键词词典扫描）**：将 `title` 与 `summary` 前 160 字拼接并转为小写（`haystack`），严格按 `CATEGORY_RULES` 元组的**先后顺序**依次做子串匹配：
    1. `tech`（科技）：`"芯片", "人工智能", "大模型", "AI", "量子", "算法", "软件", "开源", "鸿蒙", "苹果", "华为", "英伟达", "机器人", "航天", "卫星", "5G", "6G", "算力", "科技", "手机", "open", "llm", "gpu", "linux", "rust", "python"`
    2. `finance`（财经）：`"股市", "A股", "港股", "美股", "基金", "银行", "央行", "利率", "通胀", "财报", "营收", "IPO", "融资", "市值", "房价", "关税", "经济", "债券", "汇率", "亿元", "market", "bank", "stock", "economy", "tariff"`
    3. `politics`（时政）：`"国务院", "中央", "总书记", "全国人大", "政协", "外交部", "国防部", "政策", "反腐", "被查", "双开", "违纪", "干部", "政府", "法案", "法规"`
    4. `world`（国际）：`"美国", "俄罗斯", "乌克兰", "中东", "以色列", "伊朗", "欧盟", "联合国", "北约", "日本", "韩国", "总统", "首相", "白宫", "外媒", "国际", "ukraine", "israel", "gaza", "trump", "eu", "nato"`
    5. `sports`（体育）：`"比赛", "联赛", "欧冠", "NBA", "世界杯", "奥运", "国足", "夺冠", "男篮", "女排", "运动员", "决赛"`
    6. `entertainment`（娱乐）：`"电影", "票房", "电视剧", "综艺", "演唱会", "明星", "导演", "热播", "动漫", "游戏"`
  - **如果同时命中多个领域怎么办？** 按上述专业特异性从高到低的短路顺序（`tech → finance → politics → world → sports → entertainment`）返回首个命中的领域。例如*“美国英伟达发布新一代 AI 芯片”*同时含“英伟达/芯片/AI”（`tech`）和“美国”（`world`），因为 `tech` 排在第一顺位，会被精准归入更具业务指向性的 **科技（`tech`）** 而非笼统的国际新闻。
  - **第二步（次优先级：采集器源频道先验提示 `category_hint`）**：如果标题和摘要未命中上述任何关键词，则检查爬虫抓取该条目时携带的源站频道标签 `hint`（例如澎湃 `25951` 财经频道自带 `hint="finance"`、知乎体育分榜自带 `hint="sports"`、BBC `world` 频道自带 `hint="world"`）。只要 `hint` 属于合法枚举且不为 `"other"`，直接采信源站频道分类。
  - **第三步（终极兜底）**：若既未命中词典、源站也无具体频道提示，则统一兜底归入 **`"society"`（社会民生）**，保证 `news_items.category` 字段 100% 非空有效。

### 3. 关键词提取算法（`jieba` 双语分词 + 停用词过滤 + 标题加权亚线性 TF-IDF）
- **一句话大白话**：如果只数一篇文章里哪个词出现最多，抽出来的全是“的、了、记者、今日、表示”这种废话；**TF-IDF** 的智慧在于寻找 **“在这篇新闻里反复强调（TF 高，尤其是标题里出现的词），但在今天其他几千篇新闻里很少见（IDF 高）”** 的词，那才是一篇新闻真正的灵魂实体词。
- **代码级精确流程（`nlp.py -> tokenize()` + `etl.py -> _extract_tfidf_and_cluster()`）**：
  1. **标题双倍加权输入**：在 `etl.py` 第 263 行构造分词输入文本时，采用 `f"{clean_title} {clean_title} {(md_body or clean_summary or '')[:500]}"`——把标题重复拼接两次，赋予标题词天然 $2\times$ 词频提升，避免正文长段落冲淡标题核心主语。
  2. **分词与噪声清洗（`tokenize`）**：NFKC 归一化并转小写后，调用 `jieba.lcut(lowered, cut_all=False)` 精确模式切词；剔除长度 $< 2$ 的单字、剔除 **113 个中英双语舆情停用词**（`STOPWORDS`，不仅包含“的/了/the/and”，还专门剔除了“记者/报道/消息/新闻/今日/近日/回应/表示/看待/评价/says/said”等新闻套话！），并用正则 `_WORD_RE` 仅保留纯中文双字以上词或合法英文/技术词（如 `5g`、`c++`、`gpt-4`）。
  3. **受控词表与平滑逆文档频率（IDF）计算**：统计全批次 $N$ 篇文档的文档频率 $\text{df}(t)$，设定下界 $\text{min\_df} = 2$（当 $N \ge 40$，但对 $\text{df}=1$ 且字长 $\ge 3$ 的专有名词破格保留）与上界 $\text{max\_df} = \max(3, \lfloor 0.45 N \rfloor)$（过滤超过 45% 新闻都出现的泛化词），截取最多 `max_vocab = 4500` 个核心词，计算平滑 IDF：
     $$\text{IDF}(t) = \ln\left(\frac{1 + N}{1 + \text{df}(t)}\right) + 1.0$$
  4. **亚线性词频加权（Sublinear TF Scaling）与 Top-6 抽取**：对文档 $d$ 中出现次数为 $\text{cnt}$ 的词 $t$，为防止长文同一个词重复 20 次权重线性失控，采用对数阻尼 TF（词表外罕见专名赋予固定高 IDF `2.2`）：
     $$w(d, t) = \big(1 + \ln(\text{cnt})\big) \times \text{IDF}(t)$$
     按 $w(d, t)$ 降序排列，取前 **`top_k_entities = 6`** 个词存入 D1 `news_items.entities_json`（JSON 数组），同时以空格拼接同步写入 `news_fts.entity_tokens` 全文检索引擎！

### 4. 多维词典情感极性计算（含滑动窗口否定翻转与程度副词增益）
- 在 `nlp.py -> compute_sentiment()`（第 566–595 行）中，内置正负向舆情极性词典（`POS_WORDS` 如 `"突破": +1.4, "夺冠": +1.4, "救出": +1.3`；`NEG_WORDS` 如 `"遇难": -1.8, "坍塌": -1.7, "造假": -1.6, "暴跌": -1.4`）。
- **语法上下文修正**：扫描每个命中情感词前 **2 个词元窗口** `seq[max(0, i-2) : i]`：
  - 若遇到否定词（`NEGATIONS`：`"不", "没", "没有", "未", "并非", "not", "never"` 等），乘子翻转为 $\times (-0.85)$（如“未发生伤亡”由负转微正/中性）；
  - 若遇到程度副词（`INTENSIFIERS`：`"极其": 1.5, "惨重": 1.5, "严重": 1.45, "暴": 1.4` 等），乘以对应放大系数；
  - 标题序列赋予 **$1.8\times$** 权重，正文前 600 字赋予 **$0.7\times$** 权重，合成原始得分 `raw` 后经有界平滑压缩函数映射到 $[-1, 1]$：
    $$\text{score} = \frac{\text{raw}}{|\text{raw}| + 2.4} \in [-1, 1]$$
  - **离散化三分类阈值**：$\text{score} \le -0.14 \Rightarrow \text{negative}$（负面）；$\text{score} \ge +0.14 \Rightarrow \text{positive}$（正面）；其余 $(-0.14, +0.14) \Rightarrow \text{neutral}$（中性）。

---

## 1.2 功能设计与交互逻辑

### 1. 时间段划分与五维筛选控制（`LiveMonitorView.svelte` & `live.svelte.ts`）
1. **5 档观测时间窗口（`BoardWindow`）**：
   - **`1H`**（近 1 小时，`3,600,000 ms`）
   - **`6H`**（近 6 小时，`21,600,000 ms`）
   - **`24H`**（默认档，近 24 小时，`86,400,000 ms`）
   - **`7D`**（近 7 天，`604,800,000 ms`）
   - **`全部`**（`all`，不限发布时间起点）
2. **模块内提供的 5 类筛选与重排控件**：
   - **① 数据源平台胶囊芯片组（Google Filter Chips）**：`全部平台` + 9 大带专属色彩圆点的平台胶囊（澎湃/百度/微博/知乎/36氪/IT之家/中新网/BBC/HN），切换触发边缘 API 参数 `scope`。
   - **② 时间窗口分段滑块（Apple `<SegmentedControl />`）**：`1H / 6H / 24H / 7D / 全部`，切换触发边缘 API 参数 `window`。
   - **③ 领域分类下拉选择器**：`全部领域` + 8 大领域（社会/时政/财经/科技/娱乐/体育/国际/其他），切换触发边缘 API 参数 `category`。
   - **④ 客户端 0ms 即时重排分段滑块**：**`按热度`（`heat`） / `按增幅`（`delta`） / `负面优先`（`sentiment_neg`） / `最新`（`time`）**。直接在浏览器内存态通过 Svelte 5 `$derived.by` 对当前榜单做毫秒级重排，并触发 `DataTable.svelte` 的 **Svelte FLIP（First-Last-Invert-Play）平滑物理位移动画**，让用户直观看到哪些热点名次蹿升！
   - **⑤ 当前列表关键词即时过滤框**：输入字符瞬间在客户端内存中匹配 `title` 与 `summary`，零网络等待。
3. **反反人类设计：实时流锁定与非侵入式胶囊提示条（`<LiveUpdateBanner />`）**：
   - 右上角配有 iOS 原生绿轨 `<Switch />`（默认 `followLive = false` 显示 **`视图已锁定`**，开启后为 **`实时自动同步`**）。
   - 当后台 GitHub Actions 新一轮入库或演练注入触发 SSE `heat_update` / `alert` 事件时，如果用户正在锁定阅读或输入了搜索词，系统**绝不会强行刷新重置用户的滚动条或关掉抽屉**，而是在表格顶部优雅浮现胶囊条（如 `● 新增 X 条热点动态 · Y 条热度刷新 · 点击合入视图`），由用户自主决定何时合入。

### 2. 「事件溯源详情」滑出式抽屉（Inspector Drawer）全拆解
- **人机交互设计考量（Apple HIG 渐进式披露 Progressive Disclosure + 宏观上切到微观下切）**：
  - 列表层每一行严控在 **8 个高信噪比视觉锚点**（排名、环比增幅 `<DeltaTag />`、标题与微元数据、来源徽章、24H `<Sparkline />` 微型脉冲线、双极 `<SentimentBar />`、预警徽标、等宽实时热度），避免信息过载；且右侧抽屉**默认收起**，把 100% 画布宽度还给主榜单。
  - 当用户点击任意热点行时，从右侧以毛玻璃悬浮层（`backdrop-filter: saturate(180%) blur(20px)`，且 `top: var(--topbar-h); left: var(--sidebar-w)` 绝不遮挡左侧主导航与顶栏！）滑出 **「事件溯源详情」抽屉**。
  - **0ms 乐观秒开技术（`seedToDetail`）**：点击瞬间，`InspectorDrawer.svelte` 先用列表行已有的 `seed` 数据在 **0 毫秒** 内立即渲染出标题、热度、情感条与 Sparkline 转换的初始时序图，同时后台通过 `Promise.allSettled` 并行请求 `/api/news/:id` 与 `/api/news/:id/series`，彻底消灭打开抽屉时的白屏闪烁！此外内置 `inspector.history` 历史栈，在抽屉内从“单条新闻 → 所属话题 → 关联告警 → 另一平台报道”连续下钻后可点左上角 `←` 逐层回退，始终不离开当前页面上下文。
- **抽屉内部四大页签板块与底层数据源映射**：

| 页签名称 | 包含的具体子板块 | 解决什么分析问题（上切 / 下切逻辑） | 数据从哪里拉取？ |
|---|---|---|---|
| **① 态势概览** (`overview`) | 源站徽章+分类+当前排名+精确时间戳+「查看源站报道」外链+「所属话题」跳转按钮；配图封面；2×2 核心指标卡（综合热度、历史最高位次 `#rank_best`、互动讨论量、情感得分与极性条）；核心摘要；**热度演化轨迹面积折线图**；**核心实体关键词芯片**（点击直跳 `/corpus?q=` 全文检索）；**关联异常告警卡片** | 承接列表点击，在一屏内给出该新闻的生命周期峰值、热度爬升斜率、核心实体要素与风险研判 | 结构化元数据、实体与关联告警来自 **D1**（`GET /api/news/:id` + `GET /api/news/:id/series` 查 `heat_snapshots`）；配图来自 **R2** `media/{id}.webp`（经 `GET /api/media/:id` Edge Cache 强缓存代理） |
| **② 跨平台报道** (`cross`) | 所属共振议题概览卡（共振指数、联动平台数、报道篇数、聚合摘要、「查看完整话题共振分布 →」上切按钮）；其他平台关于同一事件的关联报道列表（带平台色标、热度、时间，点击可在抽屉内无缝切换） | 实现从“微观单篇报道”向“中观跨媒体联动事件簇”的**上切（Roll-up）与横向印证**，打破单一平台信息茧房 | 来自 **D1**（`GET /api/news/:id` 联查 `topic_clusters` 与同 `topic_id` 下的其他 `news_items` Top 20） |
| **③ 全文正文** (`body`) | 归档状态与字数统计徽章；清洗排版后的多段落长文正文；**精选观点与评论抽样列表**（如 Hacker News 热门帖下的 `@author` 真实高赞评论） | 下切（Drill-down）到非结构化自然语言原文语料，即使源站热榜词条已下榜或原网页失效，仍可阅读云端永久归档正文 | **惰性按需加载**（只有切到该页签才发请求节省带宽）：Worker 查 D1 拿到 `r2_content_key`，从 **R2** 读取 `articles/{id}.md`（支持 HTTP `Range` 206 分片流式返回），前端 `parsedBody` 自动剥离 YAML 头并切分正文与 `## 评论抽样` |
| **④ 采集快照** (`raw`) | 原始采集报文快照徽章 + 一键「复制 JSON」按钮；格式化展示 R2 对象键名、采集批次环境元数据（`run_id`、`captured_at`）以及爬虫抓回来的**未经清洗原始 JSON 记录（`raw_payload`）** | 满足大数据工程的 **可审计性与真实性溯源（Veracity）**——向评委证明每一条数据都是从真实接口抓回来的原始报文，绝非伪造假数据 | **惰性按需加载**：`GET /api/news/:id/raw` 根据 D1 的 `r2_raw_key` 从 **R2** 拉取 `raw/{date}/{source}/{run_id}.json.gz`，在 Worker 边缘内存中用 Web Streams `DecompressionStream('gzip')` 在线解压并按 `source_item_id` / `url` 精准定位抽出该条原始记录返回 |

### 3. 单条热点新闻与异常告警的关联机制
- **数据库关联设计**：在 D1 `anomaly_alerts` 表中设计了多态关联列 `subject_type`（取值 `'item'` 或 `'topic'`）+ `subject_id`（对应 `news_items.id` 或 `topic_clusters.id`），并建立了联合索引 `CREATE INDEX idx_alerts_subject ON anomaly_alerts (subject_type, subject_id);`。
- **后端零 N+1 标量子查询关联**：在 `apps/edge-api/src/routes/_shared.ts` 的 `NEWS_COLS`（第 8 行）中，列表查询直接在 SQL 投影列内嵌了走联合索引的标量子查询：
  ```sql
  (SELECT MIN(a.severity) FROM anomaly_alerts a
   WHERE a.subject_type = 'item' AND a.subject_id = n.id AND a.status = 'active') AS alert_severity
  ```
  **隐藏巧思**：为什么用 `MIN(a.severity)`？因为严重等级命名采用 `'P1'`、`'P2'`、`'P3'`，在 ASCII 字典序中恰好满足 `'P1' < 'P2' < 'P3'`！因此一条新闻如果同时触发了 `P2` 排名跃升和 `P1` 热度爆发，`MIN(a.severity)` 会天然选中最高危级别 `'P1'`，无需复杂的 `CASE WHEN` 映射！
- **前端高亮联动渲染**：当某行数据的 `row.alert_severity` 非空时：① 列表「预警」列渲染高对比语义色 `<SeverityBadge />`（`P1` 苹果红 `#FF3B30`、`P2` 琥珀橙 `#FF9500`、`P3` 系统蓝 `#0071E3`）；② 列表「24H 走势」列的 `<Sparkline anomaly={row.alert_severity !== null} />` 自动将迷你曲线及末端脉冲圆点切换为告警红色高亮；③ 点开详情抽屉后，`GET /api/news/:id` 查出该条目的全部历史与活跃告警卡片，点击卡片即可一键穿透到异常告警详情并执行值班确认处置。

---

## 1.3 代码实现与云端部署双坐标定位

- **【本地源码位置】**：
  - 9 大数据源适配器与正文提取器：`services/crawler-etl/src/pulsegrid_etl/sources/{__init__.py, base.py, thepaper.py, chinanews.py, kr36.py, ithome.py, rankings.py, global_feeds.py}`
  - 清洗、分词、8 类分类、情感极性与 SimHash：`services/crawler-etl/src/pulsegrid_etl/pipeline/nlp.py`（`strip_html`, `normalize_markdown_body`, `parse_utc_iso`, `tokenize`, `make_hashes`, `compute_simhash_hex`, `infer_category`, `compute_sentiment`）
  - Polars 跨平台热度归一化、去重与 TF-IDF 提取：`services/crawler-etl/src/pulsegrid_etl/pipeline/etl.py`（`run_etl_pipeline`, `_extract_tfidf_and_cluster`）
  - 边缘热榜、KPI 与详情溯源 API：`apps/edge-api/src/routes/{board.ts, kpi.ts, news.ts, media.ts, _shared.ts}`
  - 前端实时监测模块与溯源抽屉：`apps/web/src/modules/live-monitor/{components/LiveMonitorView.svelte, stores/live.svelte.ts, api/board.api.ts, styles/live.css}`、`apps/web/src/lib/inspector/{InspectorDrawer.svelte, inspector.svelte.ts}`
- **【线上部署位置】**：
  - 采集与预处理运行位置：GitHub Actions `PulseGrid crawler` 工作流（`.github/workflows/pulsegrid-collector.yml`）每 30 分钟在 `ubuntu-latest` 执行 `pulsegrid-etl run`
  - 边缘 API 路由：`GET /api/board`、`GET /api/kpi`、`GET /api/news/:id`、`GET /api/news/:id/series`、`GET /api/news/:id/content`、`GET /api/news/:id/raw`、`GET /api/media/:id`
  - 云存储落盘位置：D1 表 `news_items`、`news_fts`、`heat_snapshots`、`anomaly_alerts`；R2 前缀 `articles/{id}.md`、`raw/{date}/{source}/{run_id}.json.gz`、`media/{id}.webp`；KV 缓存键 `c:board:{scope}:{cat}:{win}:{limit}`（TTL `30s` + `epoch` 实时失效）、`c:kpi:summary`（TTL `60s`）
  - 前端线上访问路径：`https://gummy.dpdns.org/`（首页「实时热点脉冲」）

> 🎓 **【对应老师课堂知识点】**
> - **《6.1 & 6.2 大数据采集》**：
>   1. 同时涵盖 **三类数据对象**：**结构化数据**（D1 二维表中的热度、排名、情感分、时间）、**半结构化数据**（各平台原始 JSON/JSONP/RSS XML 报文快照）、**非结构化数据**（R2 中的长篇自然语言新闻正文、用户评论文本与 WebP 配图）。
>   2. 严格遵循 **网络爬虫与定向数据采集算法架构**：三大核心采集模块分工明确——**链接调度模块**（`SOURCE_WEIGHTS` 配额均衡调度 + 本地 `CrawlStateStore` 游标缓存与 URL/ID 去重）、**页面下载模块**（`ResilientHttpClient` HTTP/2 多协程并发 + 令牌桶限流 + UA 轮换）、**页面解析模块**（`extract_article_paragraphs` 剥离 `<script>/<iframe>/<nav>` 广告冗余 + `is_ad` 商业推广剔除）；并按 **定向采集算法** 完成“提取标题正文 → `jieba` 分词算 TF-IDF 关键词权重 → 文本聚类 → 8 大领域归类与情感评价”。
>   3. 对应 **分布式采集 Combiner 局部去重合并思想**：在爬虫计算节点本地先用 Polars `.unique(subset=["fingerprint"])` 与 SimHash 海明距离 $\le 2$ 完成局部去重压缩，再通过网络传输推送给云端 D1，大幅削减跨公网带宽与 D1 写入行数。
> - **《7.1 大数据处理》**：
>   1. 完整覆盖 **大数据预处理四阶段**：**① 数据清洗**（HTML 剥离、NFKC 编码归一、脏 URL 剔除、缺失摘要由正文前 200 字回填）；**② 数据集成**（解决 9 源合并的字段意义、字段结构、字段冗余、数据重复、数据冲突五大难题）；**③ 数据转换**（`log1p` 平滑去噪 + 源内 Min-Max **规格化处理** 构造跨平台统一热度、情感得分双曲压缩与 **数据离散化** 映射为负/中/正三档）；**④ 数据规约**（词表 `min_df/max_df` 过滤与 Top-6 TF-IDF 特征子集规约、列表层 `NEWS_COLS` 属性投影规约）。
>   2. 对应 **数据处理三大任务之“多分类任务”**：构建 8 大热点领域多分类器与 3 极情感分类器。
> - **《5.2 大数据概览》**：首页 KPI + 实时热榜体现 **上切思维**（宏观全局态势总览），点击行滑出 Inspector 穿透至时序曲线、R2 原文与 `.json.gz` 原始抓取报文体现 **下切思维**（微观细分拆解溯源）。
> - 💬 **答辩点题金句**：“老师，在实时热点采集与预处理阶段，我们重点解决了您在《7.1》强调的 **多源数据集成五大难题**：针对微博百万级热度和 Hacker News 百位数点赞之间的量纲冲突，我们在 Polars 里设计了 **源内对数最小-最大规格化融合公式**；同时用 **SHA-256 精确指纹 + 64 位 SimHash 海明距离 $\le 2$** 做同源近似去重，而刻意保留跨平台相似报道交给下游做共振聚类。”

---

# 模块二：趋势演化与跨平台共振模块

## 2.1 核心原理与概念拆解

### 1. “聚类（Clustering）”概念深度辨析（答辩必考核心！）

#### （1）通俗类比：到底什么是本模块里的“聚类”？
- **一句话大白话类比**：假如今天发生了某起重大科技发布，澎湃新闻发了一篇《国产新一代量子芯片正式发布》、36氪发了一篇《快讯：我国科研团队推出新型量子计算芯片》、百度热搜上了一个词条《国产量子芯片突破》、知乎上了一个问题《如何看待最新发布的国产量子芯片？》。在没有聚类之前，它们在数据库里只是 **4 条孤零零的新闻记录**；**“文本聚类”就是不靠人工打标签，让计算机自动读懂这 4 篇文字讲的是同一件事，用一根无形的绳子把它们捆成一个“事件包裹（话题簇）”**。

#### （2）正面回答核心追问：“聚类（话题簇）”和“热点（单条新闻）”是同义词吗？
- **绝对不是同义词！它们是“聚合容器（1）”与“原子个体（N）”的一对多包含与衍生关系**：
  - **热点 / 单条新闻（`news_items` 表）**：是**原子级观测个体**，代表**某一个具体平台上的某一篇具体报道或某一个热搜词条**（例如微博上的某一条热搜，拥有唯一的 `id`、`source_id`、`url` 和单平台 `heat`）。
  - **聚类 / 话题簇（`topic_clusters` 表）**：是由 **$\ge 2$ 条语义高度相似的单条新闻聚合衍生出的高阶事件实体**（拥有 `t_` 开头的簇主键、由簇质心 Top-3 关键词拼接出的议题名 `label`、参与联动的不同平台数 `platform_count`、包含的新闻总篇数 `item_count`、所有成员热度总和 `heat_total` 以及跨平台共振指数 `resonance_index`）。
  - **数据库外键映射关系**：在 D1 中，`news_items.topic_id` 是指向 `topic_clusters.id` 的外键。如果某条热点新闻全网只有一家媒体孤立报道、没有任何其他报道与它余弦相似度达标（簇成员数 `< 2`），它依然是一条合法的**单条热点（`news_items`）**，但其 `topic_id = NULL`，**不会**生成 `topic_clusters` 记录；只有当至少 2 篇报道聚焦同一事件时，才会凝聚衍生出一个 **话题簇（`topic_clusters`）**。

#### （3）本项目的具体聚类算法：L2 归一化 TF-IDF 矩阵 + 中心锚点贪心余弦凝聚（Greedy Anchor Cosine Clustering）
在 `services/crawler-etl/src/pulsegrid_etl/pipeline/etl.py -> _extract_tfidf_and_cluster()`（第 63–231 行）中，我们通过 4 步向量化矩阵算法实现高速无监督事件聚类：
1. **构建 L2 单位归一化 TF-IDF 特征矩阵**：将当前批次 $N$ 篇新闻映射为 $N \times V$（$V \le 4500$）的 `float32` 矩阵 $M$，并对每一行向量做 L2 范数归一化 $\hat{\mathbf{v}}_i = \mathbf{v}_i / \|\mathbf{v}_i\|_2$（5,500×4,500 仅占约 95MB 内存）。
2. **分块矩阵乘法计算全量余弦相似度**：由于行向量已单位归一化，任意两篇新闻 $i, j$ 的余弦相似度就等于它们的向量点积 $\cos(\theta_{ij}) = \hat{\mathbf{v}}_i \cdot \hat{\mathbf{v}}_j$。代码按 `block = 512` 分块执行 `sims = mat[start:end] @ mat.T`（NumPy 底层 BLAS 加速，数千篇仅需 `< 60ms`），筛选出所有相似度 **$\ge \text{sim\_threshold} = 0.36$** 的语义近邻对，同时叠加跨平台 `content_hash` 精确一致的转载对。
3. **热度优先中心锚点贪心凝聚（彻底解决“单链传递串题漂移”！）**：
   - 传统层次聚类或连通分量（Single-Linkage）有一个致命缺陷：A 和 B 相似（都提到了“苹果手机”），B 和 C 相似（都提到了“手机电池起火”），C 和 D 相似（都提到了“电动车电池起火”），结果把“苹果发布会”和“电动车火灾”串成了一个巨型脏簇（Chaining Effect）。
   - 我们的解法：先将全部未分配文档按归一化热度 `heat` **降序排列**作为候选**簇锚点（Anchor Seed）**；每次取出当前热度最高的核心报道 `seed` 建立新簇，仅吸纳**与该核心锚点 `seed` 直接满足 $\hat{\mathbf{v}}_{\text{seed}} \cdot \hat{\mathbf{v}}_{\text{cand}} \ge 0.36$**（或 `content_hash` 相同）的未分配报道入簇，且限制单簇最多 `45` 篇成员。这样既保证了每簇围绕高热中心事件紧密收敛、绝不链式串题，又消除了对输入先后顺序的敏感性！
4. **质心标签提取与跨批次确定性 ID**：对成员数 $\ge 2$ 的有效簇，计算簇内所有文档向量的均值质心向量 $\bar{\mathbf{c}} = \frac{1}{|C|}\sum_{m \in C} \hat{\mathbf{v}}_m$，取权重最高的前 8 个词作为话题关键词云 `keywords_json`，前 3 个词用 ` · ` 拼接为可读簇标题 `label`（如 `量子 · 芯片 · 算力`），并用排序后的前 3 词生成确定性哈希主键 `tid = "t_" + sha256("|".join(sorted(label_terms)))[:16]`——使得每半小时增量抓取时，同一持续发酵事件能够稳定落入同一个 `topic_id`！

#### （4）主动结合老师课件升华：为什么实时新闻热点聚类绝对不用 K-Means，而采用动态阈值/类密度凝聚思想？
在老师《7.2 大数据处理》课件的无监督学习章节中，重点对比了划分式聚类 **K-Means** 与基于密度的聚类 **DBSCAN**：
- **为什么 K-Means 在实时舆情监测中彻底失效？**
  1. **无法预知簇数 $K$**：现实世界中今天全网究竟爆发了 85 个还是 210 个热点事件是完全动态未知的，根本不可能事先拍脑袋填一个固定的 $K$。
  2. **强行归簇导致严重噪声污染**：互联网热榜上有大量互不相关的孤立奇闻（噪声点）。K-Means 会强迫把每一条孤立新闻都硬塞进离它最近的某个质心簇里，导致簇标签被大量无关新闻稀释污染。
  3. **高维稀疏文本空间退化**：4500 维稀疏 TF-IDF 向量在欧氏距离球形均值假设下会出现“维度灾难（Curse of Dimensionality）”，余弦夹角度量远优于欧氏距离。
- **我们的算法与 DBSCAN 密度聚类哲学的深度契合**：
  我们的算法本质上是在**余弦距离空间 $d_{\cos}(i,j) = 1 - \cos(\theta_{ij})$** 上实现了与 **DBSCAN（`Eps` 邻域半径 + `MinPts` 最小点数）** 同构的密度凝聚准则：余弦相似度 $\ge 0.36$ 等价于邻域距离半径 $\text{Eps} = 0.64$；仅物化 `len(members) >= 2` 的簇等价于设定最小密度阈值 $\text{MinPts} = 2$——既**无需预设簇数 $K$**，又能**自动将所有成员数 $< 2$ 的孤立新闻作为噪声点自然剥离**，完全满足《7.1》课件提出的聚类算法“可扩展、抗孤立噪声、自动定参、对输入顺序不敏感、支持高维数据”核心要求！

---

### 2. 跨平台共振指数（Resonance Index）算法与算例拆解

- **一句话大白话类比**：判断一件事是不是真正的“全社会大热点”，不能只看它在某一个App上有多火（那可能是平台算法自嗨或粉丝刷榜），而要看 **“有几家完全不同的主流媒体同时在报（广度，最重要占 60 分）+ 总共发了多少篇跟踪报道（密度，占 20 分）+ 累计汇聚了多大的总热度（声量，占 20 分）”**——把这三个维度浓缩成一个 **0 到 100 分** 的综合打分，就是我们构造的 **跨平台共振指数**。
- **精确数学公式（`etl.py` 第 199–203 行）**：
  设某一话题簇 $C$ 覆盖的不同数据源平台数为 $P = \text{platform\_count} \in [1, 9]$，簇内关联报道总篇数为 $M = \text{item\_count} \ge 2$，簇内所有报道归一化热度总和为 $H = \text{heat\_total}$：
  1. **平台广度分 $S_{\text{plat}}$（满分 60 分，线性饱和门槛为 6 个平台）**：
     $$S_{\text{plat}} = \min\left(60.0,\ \frac{P}{6.0} \times 60.0\right) = \min(60.0,\ 10.0 \times P)$$
  2. **报道密度分 $S_{\text{density}}$（满分 20 分，自然对数饱和门槛为 25 篇）**：
     $$S_{\text{density}} = \min\left(20.0,\ \frac{\ln(1 + M)}{\ln(1 + 25)} \times 20.0\right) = \min\left(20.0,\ \frac{\ln(1 + M)}{3.2581} \times 20.0\right)$$
  3. **热度量级分 $S_{\text{heat}}$（满分 20 分，以 10 为底对数饱和门槛为 $10^{7.2} \approx 1.585 \times 10^7$）**：
     $$S_{\text{heat}} = \min\left(20.0,\ \frac{\log_{10}(\max(10, H))}{7.2} \times 20.0\right)$$
  4. **总共振指数合成（保留两位小数，值域 $[0, 100]$）**：
     $$\text{ResonanceIndex} = \text{round}\Big(\min\big(100.0,\ S_{\text{plat}} + S_{\text{density}} + S_{\text{heat}}\big),\ 2\Big)$$
- **权重设定背后的大数据工程考量（对应《7.1》“属性构造/特征构造”与“对数规格化”）**：
  - **为什么平台广度 $S_{\text{plat}}$ 独占 60% 权重？** 假设单一平台自己连发 25 篇快讯（$P=1, M=25, H=2,500,000$），它的广度分只有 $10$ 分，总分最高不超过 $10 + 20 + 17.77 = 47.77$ 分，绝对冲不上高共振榜首；反之，只要有 **4 个不同平台** 同步报道（$P=4$），仅广度分就达 $40$ 分！这从数学机制上根除了“单平台刷屏伪造全网热点”的失真。
  - **为什么密度和热度必须取对数（$\ln(1+M)$ 与 $\log_{10} H$）？** 新闻篇数与热度服从典型的长尾幂律分布（Power-Law Distribution），对数变换能有效压缩长尾极值，实现平滑的 $[0, 20]$ 区间规格化。
- **🔢 一秒看懂的具体数值代入算例**：
  假设某一焦点话题簇「人工智能 · 芯片 · 算力」被 **澎湃、36氪、IT之家、知乎、Hacker News** 共 **$P = 5$ 个平台** 同时报道，共聚拢了 **$M = 11$ 篇** 新闻，累计总热度 **$H = 3,162,278$**（恰好 $\log_{10}(3,162,278) \approx 6.50$）：
  1. 平台广度分：$S_{\text{plat}} = \min(60,\ \frac{5}{6} \times 60) = \mathbf{50.00}$ 分
  2. 报道密度分：$S_{\text{density}} = \min(20,\ \frac{\ln(1 + 11)}{\ln(26)} \times 20) = \frac{2.4849}{3.2581} \times 20 = \mathbf{15.25}$ 分
  3. 热度量级分：$S_{\text{heat}} = \min(20,\ \frac{6.50}{7.20} \times 20) = \mathbf{18.06}$ 分
  4. 最终共振指数：$\text{ResonanceIndex} = 50.00 + 15.25 + 18.06 = \mathbf{83.31}$ 分（满分 100 分，属于极高跨平台共振议题！）。

---

## 2.2 功能设计与交互逻辑

### 1. 「话题共振详情」滑出抽屉解剖（`InspectorDrawer.svelte` `kind === 'topic'`）
当用户在趋势页点击任意话题行、热力矩阵格子、力导向图中的话题节点或右侧 Top 25 排行榜时，滑出 **「话题共振详情」抽屉**（请求 `GET /api/topics/:id`），由上至下分为 4 个递进洞察层：
1. **议题共振总览头**：横向并列三枚核心量化徽章——`共振指数 XX.X / 100`、`N 平台联动`、`M 篇报道`，下方展示簇质心标签标题与自动生成的态势汇总句。
2. **话题综合热度走势图**：紧凑型 `<TrendChart compact height={170} />`，查询 D1 `heat_snapshots` 表中 `subject_type = 'topic'` 的最近 72 个小时桶峰值热度轨迹，直观回答“这个话题是在加速升温还是已经见顶回落”。
3. **各平台报道覆盖分布（`per_platform`）**：由 SQL `SELECT source_id, COUNT(*) AS items, SUM(heat) AS heat ... GROUP BY source_id ORDER BY heat DESC` 驱动，逐行列出是哪几家平台参与了报道、每家各发了几篇、各贡献了多少热度，一眼看清谁是首发主力媒体。
4. **关联报道明细列表（`items` Top 60）**：按热度降序排列簇内全部跨平台单篇报道卡片，点击任意一篇即可在抽屉内压栈下钻（`push: true`）至该篇报道的「事件溯源详情」阅读 R2 原文，点左上角 `←` 即可退回话题详情。

### 2. 多平台热度聚合与报道篇数曲线（时间桶合计处理 + Canvas/SVG 混合绘制）
- **底层多粒度时间桶聚合逻辑（两级保障）**：
  1. **ETL 侧 DuckDB 内存 OLAP 预聚合（`etl.py` 第 457–510 行）**：每轮 ETL 将 `Polars` DataFrame 零拷贝转为 Arrow 表注册进内存 `duckdb.connect(":memory:")`，按 UTC 小时桶（`SUBSTR(published_at, 1, 13) || ':00:00.000Z'` 与当前观测小时桶 `cur_hour_bucket`）执行 SQL 分组汇总，同时产出单条级（`subject_type='item'`）与话题级（`subject_type='topic'`, `SUM(heat)`, `MIN(rank_current)`）快照，经 D1 `ON CONFLICT(...) DO UPDATE SET sample_count = sample_count + 1` 幂等累积。
  2. **边缘侧双序列智能融合与考古长尾防护（`stats.ts` & `trends.svelte.ts`）**：`GET /api/stats/trends` 并行查询 `heat_snapshots` 快照聚合序列与 `news_items` 按 `strftime('%Y-%m-%dT%H:00:00.000Z', published_at)` 分组汇总的 `published_series`（含 `SUM(heat)` 与 `COUNT(*) AS items`）。前端 `TrendAnalyticsStore.chartSeries` 自动择优采用时间跨度更完整的序列；当用户在顶部分段器切换 **`热度聚合`（`heat`） ⇄ `报道篇数`（`items`）** 时，零网络请求瞬间切换纵轴度量！同时在 `window === 'all'`（界面显示「近 14D」）模式下自动过滤超过 14 天的极端历史长尾帖（如 Hacker News 回溯到 2011 年的经典帖），防止坐标轴被拉成 15 年导致近期曲线缩成一根竖线。
- **前端 `TrendChart.svelte` 是如何一笔一笔画出来的？**
  1. **数学比例尺（`d3-scale`）**：横轴 `scaleTime()` 将毫秒时间戳映射至画布像素区间，并根据时间跨度自适应刻度格式（$\le 36\text{h}$ 显示 `%H:%M`，$\le 10\text{d}$ 显示 `%m/%d %H:00`，更长显示 `%m/%d`）；纵轴 `scaleLinear()` 配合 `niceMax()` 计算规整上限。
  2. **底层高清 `<canvas>` 绘制曲线与面积（`d3-shape`）**：`setupCanvas()` 读取 `window.devicePixelRatio`（最高 $2\times$ Retina 超采样防模糊），先用 `[2, 4]` 虚线画水平参考网格，再用 `line().curve(curveMonotoneX).context(ctx)`（三次单调插值样条，保证穿过所有真实数据点且绝不产生虚假过冲震荡！）逐平台绘制 `1.5px` 折线；当可见序列 $\le 2$ 条或鼠标悬停在顶部某个平台图例上时，自动将该序列置顶加粗至 `2px`、填充 `10%` 透明度渐变面积，并将其余非关注平台曲线压暗至 `0.18` 透明度（Focus + Context 交互）。
  3. **顶层 `<svg>` 叠加交互层**：承载锐利的等宽数字坐标轴文本、跟随指针吸附最近采样时刻的竖向虚线准星（`x.invert(px)` 二分/最近邻吸附），以及顶部的 **异常告警打点组 `markerGroups`**（按 `14px` 像素桶自动聚类防重叠，取组内最高危等级着色，演练告警用 `stroke-dasharray="2 2"` 虚线描边区分，点击圆点直接呼出对应告警详情抽屉！）。

### 3. 跨平台事件共振图谱：矩阵热力图 vs 力导向物理拓扑（Force-Directed Topology）

#### （1）为什么要设计双模式“共振图谱”以及底部的“跨媒体共现强度”？
普通折线图只能看“某个平台随时间的总热度涨跌”，普通表格只能看“单条新闻列表”，它们都无法直观回答大数据关联分析的核心问题：**“到底是哪几个话题同时引爆了哪几家媒体？哪些媒体之间存在高度同步的议题共现耦合（例如 36氪 和 IT之家 经常同步跟进科技热点，澎湃 和 中新网 经常同步跟进社会时政）？”**
因此我们在 `/trends` 页面设计了三位一体的关联洞察视图：
1. **`矩阵热力图`（`ResonanceMatrix.svelte`）**：以 Top 14 高共振话题簇为行、9 大平台为列构建二维稠密矩阵。有报道的单元格以该平台主题色按 `scaleSqrt` 热度透明度（`[0.14, 0.95]`）着色，格内用高对比度等宽字体直接印出报道篇数（背景透明度 `> 0.52` 时自动反转为纯白字 `#ffffff`，保证 WCAG 对比度），适合精确比对“谁报了、谁没报、报了几篇”。
2. **`力导向拓扑`（`ForceGraph.svelte`）**：将“话题簇 $\leftrightarrow$ 媒体平台”渲染为一张具有真实弹簧与静电斥力的 **二分网络拓扑图（Bipartite Graph）**，被越多平台共同报道的高共振话题会被多方弹簧同时拉向画布正中央，单平台话题则被拉向对应外圈平台一侧，空间位置本身就编码了传播中心度！
3. **`跨媒体平台议题共现强度`（`stats.ts` 第 112–120 行自连接 SQL）**：后端通过 `FROM news_items a JOIN news_items b ON a.topic_id = b.topic_id AND a.source_id < b.source_id GROUP BY a.source_id, b.source_id` 直接挖掘出两两平台之间的频繁共现议题数 `shared_topics` 与聚合热度 `shared_heat`！

#### （2）力导向拓扑图的视觉编码词典（答辩指着屏幕逐一介绍！）
| 视觉元素 | 在图谱中代表什么实体？ | 大小 / 粗细由什么数学函数决定？ | 颜色代表什么物理含义？ |
|---|---|---|---|
| **外圈大圆节点** (`kind: 'platform'`) | 参与共振报道的 **媒体平台节点**（`p:{source_id}`），均匀锚定在画布外圆周（半径 `ringR`）上 | 半径由 `scaleSqrt().range([10, 24])` 按该平台参与聚类报道的总篇数平方根缩放（面积正比于数值） | 9 大平台专属高辨识色板（`--plat-1` 至 `--plat-9`），圆内居中印白色平台简称 |
| **内圈自由圆环节点** (`kind: 'topic'`) | Top 32 **跨平台共振话题簇节点**（`t:{topic_id}`），受物理力场驱动自由平衡 | 半径由 `scaleSqrt().range([4, 16])` 按该话题簇的累计总热度 `heat_total` 平方根缩放 | 圆心填充画布底色，**圆环描边色代表话题平均情感倾向 `sentiment_avg`**：$\le -0.14$ 为警示红（负面）、$\ge +0.14$ 为生机绿（正面）、其余为中性灰；当前抽屉选中的话题额外叠加苹果蓝 `#0071E3` 双层外环 |
| **节点间连线** (`GLink`) | **二分归属边**：表示某个媒体平台对该话题簇发布了关联报道 | 线宽由 `scaleLinear().range([0.8, 3.4])` 按该平台在该话题下的**报道篇数 `item_count`** 线性加粗 | 继承对应媒体平台的主题色；默认透明度 `0.38`，当鼠标悬停在任一平台或话题节点上时，相连的边与邻居节点高亮至 `0.90`，无关节点与边自动退隐至 `0.25 / 0.08`！ |

#### （3）力导向拓扑（`d3-force`）物理模拟与渲染代码级实现（`ForceGraph.svelte` 第 41–197 行）
1. **外圈锚定 + 内圈自由的混合约束建模**：9 个平台节点按极角 $\theta_i = \frac{2\pi i}{K} - \frac{\pi}{2}$ 计算圆周坐标并同时设置固定锚点 `fx = x, fy = y`（平台位置稳定不动，方便人眼记忆方位）；话题节点初始撒在画布中心附近自由受力。
2. **五大物理力场合成（`forceSimulation`）**：
   - **弹簧连线引力 `forceLink`**：距离 `ringR * 0.55`、刚度系数 `strength(0.25)`——哪个平台报道了该话题，就用一根弹簧把该话题往自己方向拉；若 5 个方向的平台同时报道了它，多方拉力矢量抵消，该全网焦点话题就会稳稳悬停在圆心正中央！
   - **多体静电斥力 `forceManyBody`**：对话题节点施加 `strength(-42)` 的库仑排斥力（平台节点已固定设为 `0`），使不同话题彼此推开不挤成一团。
   - **刚体碰撞体积力 `forceCollide`**：碰撞半径设为 `n.r + 3`（节点自身半径外加 `3px` 呼吸间隙），从物理上保证任意两个圆圈绝不重叠压字。
   - **弱向心恢复力 `forceX(cx).strength(0.045)` & `forceY(cy).strength(0.045)`**：防止孤立弱连接节点被斥力推飞出画布边界。
3. **模拟退火循环与无障碍降级**：设定能量衰减率 `alphaDecay(0.045)`；正常模式下通过 `requestAnimationFrame` 每帧执行一次 `sim.tick()` 并重绘 `<canvas>`，直到系统动能 `sim.alpha() <= 0.02` 自然静止停止消耗 CPU；若检测到系统开启了 `prefers-reduced-motion`（减少动态效果无障碍设置），则在内存中同步循环 `260` 次 `sim.tick()` 直接一次性画出收敛后的静态图！鼠标移动时通过欧氏距离 `Math.hypot(n.x - px, n.y - py) <= n.r + 6` 实时拾取节点弹出悬浮指标卡，点击话题节点直接呼出右侧「话题共振详情」抽屉。

---

## 2.3 代码实现与云端部署双坐标定位

- **【本地源码位置】**：
  - TF-IDF 矩阵构建、锚点余弦聚类与共振指数公式：`services/crawler-etl/src/pulsegrid_etl/pipeline/etl.py -> _extract_tfidf_and_cluster()`（第 63–231 行）
  - DuckDB 小时桶时序聚合：`services/crawler-etl/src/pulsegrid_etl/pipeline/etl.py -> run_etl_pipeline()`（第 457–525 行）
  - 边缘趋势、共振矩阵、共现边与话题详情 API：`apps/edge-api/src/routes/stats.ts`（`GET /api/stats/trends`、`GET /api/stats/resonance`）、`apps/edge-api/src/routes/topics.ts`（`GET /api/topics`、`GET /api/topics/:id`）
  - 前端趋势分析模块与三大自研可视化组件：`apps/web/src/modules/trend-analytics/{components/TrendAnalyticsView.svelte, stores/trends.svelte.ts, api/trends.api.ts, styles/trends.css}`、`apps/web/src/lib/charts/{TrendChart.svelte, ResonanceMatrix.svelte, ForceGraph.svelte, utils.ts}`
- **【线上部署位置】**：
  - 聚类与共振指数计算节点：GitHub Actions `PulseGrid crawler` 工作流（每次运行全量重算活跃批次的 TF-IDF 余弦聚类与共振指数）
  - 云存储落盘位置：D1 表 `topic_clusters`、`heat_snapshots`、`news_items.topic_id`；KV 缓存键 `c:stats:trends:{win}:{gran}`（TTL `45s`）、`c:stats:resonance`（TTL `60s`）、`c:topics:*`（TTL `60s`）
  - 前端线上访问路径：`https://gummy.dpdns.org/trends`（左侧导航第二项「趋势共振」）

> 🎓 **【对应老师课堂知识点】**
> - **《7.1 大数据处理》**：
>   1. **数据处理三大任务之“聚类任务”**：严格执行“数据准备→TF-IDF 特征选择→余弦锚点凝聚聚类→话题分组评价”，满足聚类算法“抗孤立噪声、无需人工预设簇数、对输入顺序不敏感（按热度排锚点）、支持高维稀疏文本向量”的核心要求。
>   2. **数据处理三大任务之“关联分析任务”**：`GET /api/stats/resonance` 中的 `platform_links` 自连接共现统计，本质就是把每个话题簇看作一条事务（Transaction）、把报道该话题的媒体平台看作项（Item），挖掘两两媒体平台组成的 **2-频繁项集共现频次（Support 支持度计数 `shared_topics`）** 与强关联传播耦合模式！
>   3. **数据转换之“合计处理、属性构造与规格化”**：DuckDB 小时桶汇总对应多粒度 **合计处理（Aggregation）**；从原始篇数、平台数、总热度合成 `[0, 100]` 的 `resonance_index` 对应典型的 **属性构造（Feature Construction）** 与对数 **规格化处理**。
> - **《7.2 大数据处理》**：
>   1. **无监督学习 K-Means vs DBSCAN 深度对比**：明确规避了需预先指定簇数 $K$ 且易受噪声干扰的 K-Means，在余弦距离空间采用了与 **DBSCAN**（邻域阈值 $\text{Eps} \leftrightarrow 1 - 0.36$、最小密度 $\text{MinPts} = 2$）同构的动态阈值凝聚思想，并引入 **特征选择**（停用词 + `min_df/max_df` 过滤）缓解高维文本的维度灾难。
> - 💬 **答辩点题金句**：“老师，在趋势与共振模块，‘单条热点新闻’和‘聚类话题簇’是一对多的衍生关系。我们之所以没用《7.2》里的 K-Means，是因为突发社会事件的数量 $K$ 无法预知且热榜存在大量孤立噪声；我们借鉴了 DBSCAN 的邻域密度思想，在 4500 维 L2 归一化 TF-IDF 空间采用 **热度中心锚点 + 余弦相似度 $\ge 0.36$ + 最小簇规模 $\ge 2$** 的凝聚算法，既自动过滤了孤立噪声、又防止了链式串题，再通过属性构造合成为 0 到 100 的跨平台共振指数。”

---

# 模块三：异常告警中心模块

## 3.1 核心原理与概念拆解

### 1. 告警级别划分（数据离散化：`P1` / `P2` / `P3` 三级响应体系）
- **一句话大白话类比**：就像气象台把连续变化的降雨量与风速划成“红色预警（P1 立刻响应）、橙色预警（P2 重点跟进）、蓝色预警（P3 持续观察）”一样，我们把连续变化的异常偏离度 Z 值、排名跳升位数、联动平台数和负面情绪占比，按明确的工程阈值切分成 **P1 危急、P2 重要、P3 关注** 三个离散等级，方便值班人员一眼按优先级处置。
- **代码中的精确分级阈值表（`services/crawler-etl/src/pulsegrid_etl/anomaly/engine.py` 第 143–312 行）**：

| 异常检测维度 (`type`) | 监测主体 (`subject_type`) | 默认触发门槛 (`ANOMALY_DEFAULTS`) | **P3 关注** (`#0071E3`) | **P2 重要** (`#FF9500`) | **P1 危急** (`#FF3B30`) |
|---|---|---|---|---|---|
| **① 热度爆发异常**<br/>`burst_spike` | 单条新闻 (`item`) | $Z_{\text{mod}} > 3.5$ **或** 相对动态基线增幅 $\ge 300\%$（即突增倍率 $\ge 4.0\times$） | 已达触发门槛，但 $Z_{\text{mod}} < 4.5$ 且倍率 $< 4.5\times$ | $4.5 \le Z_{\text{mod}} < 6.5$ **或** $4.5\times \le \text{倍率} < 6.0\times$ | $Z_{\text{mod}} \ge 6.5$ **或** 突增倍率 $\ge 6.0\times$ |
| **② 排名跃升异常**<br/>`rank_velocity` | 单条热榜新闻 (`item`) | 较前序排名跃升 $\Delta r \ge 15$ 位，**或**首次观测即空降热榜 $\text{Top } 5$ | —（跃升信号直接从 P2 起评） | $15 \le \Delta r < 30$（且当前名次 $>3$），或首次空降第 `3 ~ 5` 名 | 单周期暴涨 $\Delta r \ge 30$ 位（$2 \times \text{jump}$）、冲入前 `3` 名，或首次空降第 `1 ~ 2` 名 |
| **③ 跨平台共振异常**<br/>`cross_platform` | 聚合话题簇 (`topic`) | `120 分钟` 滑动时间窗内同步登上 $\ge 3$ 个不同媒体平台 | 窗口内同步登上 **`3` 个** 平台 | 窗口内同步登上 **`4` 个** 平台 | 窗口内同步登上 **$\ge 5$ 个** 平台（全网级刷屏事件） |
| **④ 负面舆情骤升异常**<br/>`sentiment_shock` | 话题簇 (`topic`) 或高热单条 (`item`) | 热度处于全站 **Top 20%**（80 分位以上），且负面占比超全网动态负面基线 $\ge +25\%$ | —（高热强负面直接从 P2 起评） | 话题簇负面占比 $\in [50\%, 80\%)$（或单平台），或单条高热新闻得分 $\in (-0.68, -0.45]$ | 跨 $\ge 2$ 平台话题簇负面占比 $\ge 80\%$，或单条高热新闻极强负面得分 $\le -0.68$ |

> **概念定性**：将连续的统计偏离分值（如 $Z_{\text{mod}} = 7.12$、倍率 $6.4\times$）映射为有序离散标签 `P1 / P2 / P3`，在老师《7.1 大数据处理》课件中正是标准的 **“数据转换——数据离散化（Data Discretization）”**！

---

### 2. 为什么要划分这四个维度，而不是简单设一个“热度 > 某个固定值”？（紧扣统计学离群点检测！）

- **一句话大白话类比**：如果只设一条死规矩“热度超过 60 万就报警”，那娱乐明星日常发张自拍天天上 70 万天天误报（狼来了），而某地深夜刚曝出食品安全隐患、10 分钟内排名从第 48 名窜到第 6 名、或者 4 家严肃媒体突然同时发快讯时热度才 25 万却被漏报了！真正的舆情预警抓的不是“绝对体量大”，而是 **“相对于自身历史基线或同群组常态的剧烈反常偏离（Outlier）”**。
- **深度联系老师《7.1》“基于统计学的离群点检测”原理与我们的工业级抗极值升级**：
  1. **课堂经典理论起点（正态分布 $3\sigma$ 尾部检测）**：
     老师在《7.1 大数据处理》“数据清洗——离群点检测”中讲到，基于统计学的方法假设正常数据服从正态分布 $N(\mu, \sigma^2)$，计算标准分数 $Z = \frac{x - \mu}{\sigma}$，当 $|Z| > 3$ 时（落入分布尾部 $<0.27\%$ 小概率区间）判定为离群点。
  2. **真实新闻热度场景下的“均值-标准差自污染陷阱（Masking Effect）”**：
     新闻热度分布具有强烈的右偏厚尾特征。假设某话题前 5 次采样热度是 `[5万, 5.2万, 4.9万, 5.1万, 5.0万]`，第 6 次突然爆发冲到 `100万`！如果直接套用算术均值 $\mu$ 和样本标准差 $\sigma$：那一个 `100万` 的极值会瞬间把均值 $\mu$ 拉高到 `20.87万`、把标准差 $\sigma$ 撑大到 `38.76万`，算出来的普通 Z-Score 只有 $Z = \frac{100 - 20.87}{38.76} = \mathbf{2.04} < 3$——**越是惊天大爆发，反而把分母 $\sigma$ 撑爆导致自己漏报！**
  3. **我们的硬核改进：Modified Z-Score（中位数 Median + 绝对中位差 MAD）+ EWMA 指数平滑双基线（`engine.py` 第 64–89、122–165 行）**：
     - 用耐受 50% 极端异常值而不漂移的 **样本中位数 $\tilde{x} = \text{median}(X)$** 替代均值 $\mu$，用 **绝对中位差 $\text{MAD} = \text{median}(|X - \tilde{x}|)$** 替代标准差 $\sigma$。
     - 因为在标准正态分布 $N(0, 1)$ 下，$\text{MAD} \approx 0.6745\,\sigma$（即四分位点 $\Phi^{-1}(0.75) = 0.6745$），所以乘上无偏一致性修正系数 **$0.6745$** 得到 **修正 Z 分数（Iglewicz & Hoaglin 准则）**：
       $$Z_{\text{mod}} = \frac{0.6745 \times (x_{\text{obs}} - \tilde{x})}{\text{MAD}}$$
       （代码还专门做了边界防护：若序列平稳导致 $\text{MAD} < 10^{-6}$，自动回退至四分位距 $\text{scale} = \max(\text{IQR}/1.349,\ 0.15\tilde{x},\ 1.0)$，彻底杜绝除零假阳性！）
     - **🔢 同组数字代入对比算例**：仍用刚才的序列 `[5.0, 5.2, 4.9, 5.1, 5.0]`（单位：万）面对突发观测值 $x_{\text{obs}} = 100$ 万：
       - 中位数 $\tilde{x} = 5.0$ 万；各点与中位数绝对偏差为 `[0, 0.2, 0.1, 0.1, 0]`，其中位数 $\text{MAD} = 0.1$ 万。
       - 代入公式：$Z_{\text{mod}} = \frac{0.6745 \times (100 - 5.0)}{0.1} = \mathbf{640.78} \gg 3.5$（而普通 $Z$ 仅 $2.04$）！瞬间精准定级为 **P1 危急**！
     - **冷启动同群组横向基线 + EWMA 时序动态基线**：若某条热点已有 $\ge 4$ 个历史采样点（存于 `CrawlStateStore`），使用其纵向历史序列并以 $\alpha = 0.30$ 计算 **指数加权移动平均（EWMA）** $\hat{x}_t = \alpha x_t + (1-\alpha)\hat{x}_{t-1}$ 捕捉近期趋势；若是刚刚首次冒头的新闻，则自动抽取**同平台×同领域群组（`(source_id, category)` Cohort）排序后剔除顶部 15% 极值的低 85% 稳态样本**作为横向对照基线（`engine.py` 第 129–134 行），做到“老新闻看纵向突变，新新闻看横向鹤立鸡群”！
  4. **四维正交互补设计**：
     - **维度 1 `burst_spike`（量级突变）**：抓热度体量相对基线的统计暴涨；
     - **维度 2 `rank_velocity`（一阶导数/位次加速度）**：抓还在潜伏期但窜升斜率极陡的黑马词条；
     - **维度 3 `cross_platform`（空间传播广度）**：抓多源交叉印证的公共议程扩散；
     - **维度 4 `sentiment_shock`（情绪极性风险）**：抓高关注度下的公关危机与负面舆情反扑（以当轮全站真实负面率 `global_neg_ratio` 为动态浮动基线，而非死阈值）。四个维度正交覆盖了“量、速、面、质”全部风险切面！

---

## 3.2 检测、均衡配额、入库研判与前端处置的完整代码路径

沿着一条真实告警从诞生到被管理员确认归档的全生命周期走读源码：

1. **Step 1 — 拉取云端动态规则（`cli.py` 第 77 行 & `edge_client.py -> fetch_active_rules()`）**：
   每轮爬虫启动时，先调用 `GET /api/admin/rules` 从 Cloudflare KV 的 `cfg:rules` 键读取管理员最新保存的四维阈值（若未自定义或离线则使用 `AnomalyThresholds()` 默认值），实现“网页改阈值，下轮爬虫自动生效”。
2. **Step 2 — 四维扫描与防淹没均衡配额保底（`anomaly/engine.py -> detect_anomalies()` 第 314–339 行）**：
   依次跑完四个维度的检测逻辑后，按 `(严重等级 P1>P2>P3, -z_score, -surge_ratio, -observed_value)` 排序。**关键工程细节**：为了防止某天大量单条热度突增（`burst_spike`）把配额占满、淹没掉数量较少但价值极高的跨平台共振（`cross_platform`）告警，代码设计了 **分维度保底配额机制** `per_dim_guaranteed = max(12, max_alerts // 4)`（默认总上限 `max_alerts = 75` 条，每个维度优先保底入选前 18 条，剩余名额再由溢出池按全局严重度择优补齐）。
3. **Step 3 — 幂等入库与人工处置状态保护（`apps/edge-api/src/services/ingest.ts` 第 168–192 行）**：
   每条告警拥有确定性主键（如 `al_burst_{item_id前16位}`、`al_cross_{topic_id前16位}`）。当后续采集轮次再次推送同一事件的更新指标时，D1 执行：
   ```sql
   INSERT INTO anomaly_alerts (...) VALUES (..., 0, ?)
   ON CONFLICT(id) DO UPDATE SET
     severity=excluded.severity, z_score=excluded.z_score, baseline_mean=excluded.baseline_mean,
     observed_value=excluded.observed_value, surge_ratio=excluded.surge_ratio, title=excluded.title
   ```
   **注意 `DO UPDATE` 刻意没有覆盖 `status`、`note`、`acknowledged_at`、`resolved_at`！** 这意味着如果值班员已经在网页上把某条告警点为「已确认」并写了研判备注，下一轮爬虫刷新它的最新 Z-Score 时，**绝不会把值班员的工作状态重置回未处理**，也绝不会重复触发 SSE 新告警弹窗骚扰（仅 `!existingAlerts.has(a.id)` 的全新告警才推入 `newAlerts` 广播队列）！
4. **Step 4 — 边缘 AI 研判摘要与零崩溃规则降级（`apps/edge-api/src/services/ai-summary.ts`）**：
   入库时先同步调用 `ruleSummary(a)` 生成零延迟确定性中文研判句（`ai_summary_source = 'rule'`）；若 `FEATURE_WORKERS_AI === 'true'` 且绑定了 Workers AI，则通过 `ctx.waitUntil(...)` 在后台异步调用 `@cf/meta/llama-3.1-8b-instruct`（带 `Promise.race` 4000ms 硬超时保护）升级为一句话大模型舆情研判，超时或免费额度耗尽时静默保留规则摘要，入库主链路 0 阻塞、0 报错。
5. **Step 5 — 前端四重分段队列与闭环状态机流转（`AnomalyAlertsView.svelte` & `InspectorDrawer.svelte`）**：
   - 在 `/alerts` 页面顶部可在 **`告警处置队列`** 与 **`预警阈值与演练沙盒`** 两个子视图间切换；队列视图提供 **严重级别（全部/P1/P2/P3）× 异常维度（全部/热度爆发/排名跃升/跨平台共振/负面骤升）× 处置状态（全部/活跃/已确认/已解决）× 记录来源（全部/正式监测/演练）** 四组 `<SegmentedControl />` 组合筛选，并支持 Keyset 游标加载更多历史告警。
   - 点击任意告警滑出「异常告警详情」抽屉，解锁「管理模式」后可填写处置备注并点击按钮调用 `PATCH /api/alerts/:id`（`apps/edge-api/src/routes/alerts.ts` 第 67–89 行），驱动状态在 `active`（活跃）$\longrightarrow$ `acknowledged`（已确认，自动打上 `acknowledged_at` UTC 时间戳）$\longrightarrow$ `resolved`（已解决，自动打上 `resolved_at` 时间戳，且支持重新激活）之间闭环流转，并调用 `bumpEpoch()` 即时刷新全站 KPI 活跃告警计数。

---

## 3.3 代码实现与云端部署双坐标定位

- **【本地源码位置】**：
  - 四维异常检测算法与 Modified Z-Score / EWMA 实现：`services/crawler-etl/src/pulsegrid_etl/anomaly/engine.py`（`AnomalyThresholds`, `compute_modified_z`, `compute_ewma_baseline`, `detect_anomalies`）
  - 纵向历史热度与排名状态账本：`services/crawler-etl/src/pulsegrid_etl/core/state.py`（`CrawlStateStore`, `HistoricalItemStat`）
  - 共享默认阈值契约：`packages/shared-types/src/index.ts`（`ANOMALY_DEFAULTS`）
  - 边缘告警查询/处置路由、规则存储与智能摘要：`apps/edge-api/src/routes/alerts.ts`、`apps/edge-api/src/services/rules.ts`、`apps/edge-api/src/services/ai-summary.ts`
  - 前端异常告警中心模块：`apps/web/src/modules/anomaly-alerts/{components/AnomalyAlertsView.svelte, stores/alerts.svelte.ts, api/alerts.api.ts, styles/alerts.css}`
- **【线上部署位置】**：
  - 检测执行位置：GitHub Actions `PulseGrid crawler` 工作流每次 ETL 完成后在内存中对全批数据运行 `detect_anomalies()`
  - 云存储落盘位置：D1 表 `anomaly_alerts`（含联合索引 `idx_alerts_status_sev`、`idx_alerts_subject`、`idx_alerts_type`）；KV 键 `cfg:rules`（持久化动态四维阈值）与 `stream:state`（推送 `type: 'alert'` 实时 SSE 事件）
  - 前端线上访问路径：`https://gummy.dpdns.org/alerts`（左侧导航第三项「异常告警」）

> 🎓 **【对应老师课堂知识点】**
> - **《7.1 大数据处理》**：
>   1. **数据清洗之“离群点检测（Outlier Detection）”**：直接落地课件讲授的 **基于统计学的离群点检测（正态分布尾部小概率判据）**，并针对真实互联网舆情数据的厚尾极值特性，将易受极值自污染的算术均值 $\mu$/标准差 $\sigma$ 升级为稳健统计量 **中位数（Median）+ 绝对中位差（MAD）修正 Z-Score**，同时结合全局离群点、同群组上下文局部离群点（Cohort Baseline）与多属性联合检测（热度、位次速度、跨源平台数、负面占比四维正交）。
>   2. **数据转换之“平滑处理”与“数据离散化”**：EWMA（$\alpha = 0.30$ 指数加权移动平均）对应时序噪声的 **平滑处理（Smoothing）**；将连续异常度量映射为 `P1 / P2 / P3` 对应 **数据离散化**。
> - **《5.1 大数据概览》**：完成了 **DIKW 知识金字塔最高层（Knowledge $\rightarrow$ Wisdom）** 的跃升——不仅告诉你“现在什么热”，还通过四维统计异常引擎与自动研判摘要直接给出“哪条事件存在突发风险、需要立即核查扩散路径或关注负面评论倾向”的决策支持（Wisdom）。
> - **《6.2 大数据采集》**：完整对应课件中“典型应急监测系统界面设计”的核心要素（阈值参数动态配置、多维预警列表管理、多文本自动研判摘要）。
> - 💬 **答辩点题金句**：“老师，我们的异常告警中心正是基于您在《7.1》讲的 **基于统计学的正态分布尾部离群点检测** 设计的，而且做了一步关键的工程改进：因为新闻爆款会把传统均值 $\mu$ 和标准差 $\sigma$ 严重拉偏造成漏报，我们采用了稳健统计学中的 **中位数与绝对中位差（MAD）计算 Modified Z-Score**，再配合 EWMA 动态平滑基线以及排名跃升、跨平台共振、负面骤升共四个正交维度，将连续偏离度离散化为 P1、P2、P3 三级预警。”

---

# 模块四：全局与多维筛选系统（跨模块通用端边协同机制）

## 4.1 核心原理与概念拆解：端—边—库四级协同过滤与“KV 纪元（Epoch）缓存失效模型”

- **一句话大白话类比**：本系统的筛选就像“桌面上摆着刚取回来的 80 张卡片（前端内存态），你想换个顺序或挑出带‘芯片’字样的卡片，手一拨 **0 毫秒** 就排好了；但如果你想换一箱‘过去 7 天财经类’的新卡片，就按一下门铃向楼下智能柜（Cloudflare 边缘 KV 缓存）要，有现成的 **13 毫秒** 给你，没有现成的才去地下档案库（D1 SQLite + FTS5 倒排索引）按精确条件调取并顺手放一份进智能柜”。
- **答辩级专业表述（全站筛选分层边界矩阵）**：

| 所属模块与筛选控件 | 执行层级 | 具体实现方式与缓存/索引策略 | 用户感知延迟 |
|---|---|---|---|
| **实时热点榜** `/`：`按热度 / 按增幅 / 负面优先 / 最新` 排序 + `筛选当前列表关键词…` | **第 1 层：浏览器前端内存态** (`live.svelte.ts -> visibleItems`) | Svelte 5 `$derived.by` 对内存中已加载的 80 条热榜做纯数组 `.filter()` 与 `.sort()`，驱动 `DataTable` FLIP 位移动画 | **0 ms**（零网络请求） |
| **趋势演化页** `/trends`：`热度聚合 ⇄ 报道篇数`、`矩阵热力图 ⇄ 力导向拓扑` | **第 1 层：浏览器前端内存态** (`trends.svelte.ts -> chartSeries`) | 直接对内存中已拉取的 `TrendsData` / `ResonanceData` 切换取值列（`row.heat` vs `row.items`）或切换画布组件 | **0 ms**（零网络请求） |
| **所有模块页面切换 / 二次点选已看过的筛选组合** | **第 2 层：客户端双层 SWR 缓存** (`client.ts -> memory` + `sessionStorage`) | 内存 `Map` + `sessionStorage`（键前缀 `pg.swr.v1:`）命中有效期内快照直接返回；配合 `peekCache(..., Infinity)` 首屏秒开水合 + `inflight` 并发请求合并 | **< 2 ms**（零骨架屏闪烁） |
| **实时热点榜** `/`：切换 `平台 scope` / `时间窗 window` / `领域 category`；**趋势页**切换 `6H/24H/7D/14D`；**命令面板**高频搜索词 | **第 3 层：Cloudflare 边缘双层缓存** (`kv.ts -> l1 Map` + `KV CACHE`) | 同 Isolate 2 秒内命中 **L1 内存 Map**（0 次 KV 读）；跨节点命中 **L2 KV** `c:board:...` / `c:stats:...` / `c:search:...`，通过 `stream:state.epoch` 校验一致性 | **13 ms ~ 25 ms** |
| **语料检索页** `/corpus`：全文搜索词 `q` + `平台` + `分类` + `情感极性` + `仅含全文正文` + `游标翻页`；**告警队列** `/alerts` 四维组合筛选 | **第 4 层：Cloudflare D1 参数化动态 SQL + FTS5 倒排全文索引** (`news.ts` / `alerts.ts`) | Zod 白名单校验 → 动态拼接参数化 `WHERE` 子句（`?` 绑定）+ `news_fts MATCH`（无命中自动回退 `LIKE`）+ **Keyset 键集游标分页** | **35 ms ~ 120 ms** |

---

## 4.2 四大核心工程防线详解（老师极易追问的底层功底！）

### 1. 如何彻底根绝 SQL 注入（SQL Injection）？
我们在 `apps/edge-api/src/routes/{news.ts, board.ts, alerts.ts}` 中建立了 **三重纵深防御**：
1. **第一重：Zod 强枚举与正则白名单校验（`schemas/query.ts` & `lib/validate.ts`）**：所有输入查询串先过 `parseQuery(c, schema)`。例如 `source` 只允许 9 个枚举常量、`category` 只允许 8 个枚举常量、`sort` 只允许 `'heat' | 'time'`、路径参数 `:id` 强制过 `/^[a-f0-9]{24}$/` 正则，任何非法字符串直接抛出 `400 VALIDATION_ERROR` 拒绝进入业务逻辑。
2. **第二重：100% 预编译参数化绑定（Prepared Statement `?` Placeholders）**：动态拼接 SQL 时，`where` 数组里**只允许推入静态常量列名表达式**（如 `where.push('n.source_id = ?')`），用户输入的值一律推入独立的 `params` 数组并通过 D1 `db.prepare(sql).bind(...params)` 在 SQLite 字节码层绑定，用户输入永远不可能逃逸为 SQL 语法树的一部分！（唯一动态拼接的 `ORDER BY ${col} DESC` 中的 `col` 来自三元表达式 `q.sort === 'heat' ? 'n.heat' : 'n.published_at'` 硬编码字面量，绝不拼接原始参数）。
3. **第三重：FTS5 运算符与 LIKE 通配符专门转义（`apps/edge-api/src/lib/tokenize.ts`）**：
   - 在 FTS5 全文搜索中，先用 V8 引擎内置的 ICU 中文分词器 `new Intl.Segmenter('zh-CN', { granularity: 'word' })` 切出最多 8 个词元，再把每个词元内部的双引号加倍并用双引号包裹 `'"' + t.replace(/"/g, '""') + '"*'`，彻底屏蔽用户输入的 `NEAR / OR / NOT / *` 等 FTS5 语法注入报错；
   - 在 `LIKE` 兜底查询中，`toLikePattern()` 将 `%`、`_`、`\` 统一转义为 `\%`、`\_`、`\\` 并配合 `LIKE ? ESCAPE '\'`，防止恶意 `%` 通配符触发全表扫描拒绝服务。

### 2. 为什么翻页不用传统的 `LIMIT 45 OFFSET 900`，而用 Keyset 键集游标分页？
- 在 `/corpus` 与 `/alerts` 中，如果用传统 `OFFSET N`，翻到第 100 页（第 4,500 条）时 D1 SQLite 必须先扫描并丢弃前 4,500 行，不仅延迟随页码线性恶化，而且在 D1 按“扫描行数”计费的模型下会迅速耗尽额度，更会在新热点插入榜首时导致下一页出现重复行。
- 我们在 `apps/edge-api/src/lib/cursor.ts` 与 `news.ts`（第 42–50 行）采用 **Base64URL 编码的复合键集游标 `{ v: last.heat | last.published_at, id: last.id }`**，生成 SQL 条件：
  ```sql
  WHERE (n.heat < ? OR (n.heat = ? AND n.id < ?))
  ORDER BY n.heat DESC, n.id DESC LIMIT ?
  ```
  直接命中 `idx_news_heat` 或 `idx_news_published` B-Tree 索引定位起点，无论翻到第 1 页还是第 100 页，扫描行数恒定为 `limit + 1`（复杂度 $O(\log N)$），且新增数据绝不造成错位重复！

### 3. 如何防止高频输入卡顿与过期请求乱序覆盖（防抖 + 请求取消 + 序号门禁）？
1. **Spotlight 全局搜索框 `140ms` 防抖 + `AbortController`（`CommandPalette.svelte` 第 154–179 行）**：用户连续打字时，在 Svelte 5 `$effect` 清理函数中同步执行 `clearTimeout(timer)` 与 `ctrl.abort()`——不仅未满 `140ms` 不发请求，连已经发出去但尚未返回的旧词 HTTP 请求也会在浏览器网络层直接中止！
2. **语料库检索框显式提交 + 状态筛选单调序号门禁 `#seq`（`CorpusExplorerView.svelte` & `live.svelte.ts`）**：`/corpus` 大检索框采用输入后按回车或点击蓝色「搜索」胶囊触发，避免每敲一个拼音字母都穿透查询 D1 FTS5；所有模块的 Store 内部均维护单调递增私有计数器 `const seq = ++this.#seq;`，响应返回时校验 `if (seq !== this.#seq) return;`，确保快速连续切换多个筛选标签时，慢返回的旧响应绝不会覆盖新筛选结果（彻底消除竞态 Bug）。

### 4. 独创亮点：基于单键纪元号 `epoch` 的 O(1) 全局 KV 缓存秒级失效机制
- Cloudflare KV 不支持按前缀批量删除（没有 Redis 的 `DEL c:board:*` 原子指令），且免费套餐每天只有 1,000 次 KV 写入额度。
- 我们在 `apps/edge-api/src/storage/kv.ts` 中设计了 **纪元版本戳（Epoch Versioning）**：每次写入缓存 `c:{key}` 时，把当前全局状态键 `stream:state` 中的版本号 `epoch` 一并封入缓存 JSON `{ v, at, epoch }`。当新一轮爬虫入库、管理员改告警状态或注入演练告警时，只需调用一次 `bumpEpoch()`（**仅消耗 1 次 KV 写入**，把 `stream:state.epoch` 递增并顺带写入最新 SSE 事件）——全站成百上千个不同筛选组合的历史 KV 缓存因为 `entry.epoch !== currentEpoch` 在**同一毫秒全部自动逻辑失效**，完全不需要逐个枚举删除！

---

## 4.3 代码实现与云端部署双坐标定位

- **【本地源码位置】**：
  - 边缘参数校验与分词转义：`apps/edge-api/src/schemas/query.ts`、`apps/edge-api/src/lib/{validate.ts, tokenize.ts, cursor.ts}`
  - 边缘 L1 + L2 KV 纪元缓存层：`apps/edge-api/src/storage/kv.ts`（`cached`, `bumpEpoch`, `purgeCache`）
  - 动态 SQL 构建路由：`apps/edge-api/src/routes/{board.ts, news.ts, alerts.ts, topics.ts}`
  - 前端双层 SWR 客户端与各模块响应式筛选 Store：`apps/web/src/lib/api/client.ts`、`apps/web/src/modules/*/stores/*.svelte.ts`、`apps/web/src/lib/command-palette/CommandPalette.svelte`
- **【线上部署位置】**：
  - 客户端浏览器内存与 `sessionStorage`（`https://gummy.dpdns.org`）
  - Cloudflare Workers 边缘 Isolate 内存（`l1 Map`）+ Cloudflare KV `CACHE`（`stream:state` 与 `c:*` 缓存键）+ Cloudflare D1 `pulsegrid`（B-Tree 联合索引与 `news_fts` FTS5 虚拟表）

> 🎓 **【对应老师课堂知识点】**
> - **《6.2 大数据采集》**：精准落地 **网络数据采集系统三层架构** 中的 **控制层（检索 API / 检索逻辑 / `news_fts` 倒排检索引擎）** 与 **视图层（多维分面筛选与秒级交互）**。
> - **《5.2 大数据概览》**：借鉴 **维基百科高并发架构思想** 中的多级缓存层加速与读写分离（客户端 SWR → Worker L1 内存 → 边缘 KV → D1 索引），把海量并发筛选挡在数据库之前。
> - **《4.1 & 4.2 云计算安全》**：针对公有云 API 暴露面扩大的挑战，通过 Zod 强模式校验、SQLite 预编译参数绑定与 FTS5/LIKE 专用转义，构建严密的应用层防注入安全边界。
> - 💬 **答辩点题金句**：“老师，我们的筛选系统采用了 **端—边—库四级协同架构**：当前榜单重排与关键词过滤在前端内存 0 毫秒完成并带 FLIP 动画；跨时间窗和全库检索则先过边缘 Isolate L1 内存和 KV 缓存，未命中再走 D1 预编译参数化 SQL 与 V8 `Intl.Segmenter` 驱动的 FTS5 中文全文索引，并且用单键纪元号 `epoch` 实现了 O(1) 成本的全局缓存即时失效。”

---

# 模块五：系统韧性（熔断机制）与数据资产导出功能

## 5.1 核心原理与概念拆解

### 1. 单源故障隔离熔断器（Circuit Breaker）：为什么分布式爬虫必须做熔断？
- **一句话大白话类比**：熔断器就像家里的“分路空气开关”——9 个房间（9 个目标新闻网站）各自接独立的保险丝；如果微博今天接口维护或触发反爬连续报错 5 次，微博这一路的保险丝立刻“啪”地跳闸断开（`open`），不再傻傻地发几百次请求去死等超时，从而保护另外 8 个网站照常在 2 分钟内顺利抓完入库；等冷却 90 秒后，保险丝再试探性地半合上放 1 个请求过去测测通不通（`half_open`），通了就恢复闭合（`closed`），不通就继续跳闸。
- **如果不做熔断会发生什么灾难？**
  1. **超时雪崩拖死整个 GitHub Actions 工作流**：某一个源如果每个详情页请求都卡 15 秒超时再重试 3 次，200 个请求就会卡死数十分钟，直接撞上 GitHub Actions `timeout-minutes: 25` 上限导致**整批 9 个源的数据全部作废无法入库**！
  2. **恶意锤击触发源站永久封禁 IP**：目标站已经返回 `403 / 429 / 503` 时若继续高并发轰炸，不仅违背合规爬虫伦理，还会导致云端出口 IP 被源站 WAF 永久拉黑。
- **代码中的三态有限状态机（FSM）精确实现（`services/crawler-etl/src/pulsegrid_etl/core/resilience.py -> SourceCircuitBreaker` 第 77–141 行）**：

```mermaid
stateDiagram-v2
  [*] --> closed : 初始化默认状态
  closed --> closed : 请求成功 record_success()<br/>consecutive_failures 归零
  closed --> open : 连续失败 >= failure_threshold (5 次)<br/>记录 opened_at 单调时钟
  open --> open : 冷却期 < recovery_seconds (90s)<br/>allow_request() 返回 False<br/>立即抛 CircuitOpenError 跳过该源
  open --> half_open : 冷却期 >= 90s<br/>_probe_in_flight = True<br/>仅放行单路探测请求
  half_open --> closed : 探测成功 record_success()<br/>重置计数，恢复正常采集
  half_open --> open : 探测再次失败 record_failure()<br/>立即重新熔断并刷新 opened_at
```

  - **与限流、重试的三层协同（`core/http.py -> ResilientHttpClient`）**：
    1. **内层（单次瞬时抖动保护）**：按主机域名隔离的异步令牌桶 `TokenBucketRateLimiter`（默认每域名 **`4.0 req/s`**，突发容量 `6.0`）+ 5 组主流桌面浏览器 `UserAgentPool` 轮询 + `tenacity` 带随机抖动的指数退避重试（仅对 `429 / 5xx / 网络超时` 最多重试 3 次，等待区间 `0.5s ~ 6.0s`；对 `403/404` 硬错误绝不盲目重试）。
    2. **外层（源级熔断保护）**：重试耗尽仍失败时调用 `breaker.record_failure(exc)`；连续失败达 **`5` 次**（`failure_threshold = 5`）状态跃迁为 `"open"`（健康度映射为 `"down"`），若有零星失败但未达 5 次则映射为 `"degraded"`，0 失败映射为 `"healthy"`。
    3. **云端可观测闭环**：每轮采集结束时，9 个熔断器实例调用 `.to_payload()` 将各自的 `health_status`、`circuit_state`、`consecutive_failures`、`last_success_at`、`last_error_message` 随批次写回 D1 `sources` 表，实时呈现在前端 `/ops` 页面的 9 宫格节点健康矩阵上！

---

### 2. 多格式数据资产与统计报告导出体系（Web 边缘实时拼装流式直出 + CLI 全量 Parquet 归档双引擎）

- **一句话大白话类比**：我们同时准备了“前台自助打印机”（普通用户在网页点一下按钮，Cloudflare Workers 当场从 D1 和 R2 里捞出最新前 100 条样本或全库统计表，加好防 Excel 乱码的 BOM 头直接让浏览器下载文件）和“后台数据仓库打包机”（本地 Python CLI 脚本一键顺着游标把全库几千条数据拉下来，压成工业大数据标准的 ZSTD 列式压缩 `Parquet` 文件和全套报告）。
- **支持的全部导出内容、格式与生成机制明细**：

| 导出资产名称 | 支持的文件格式 | 生成端（前端 Blob 还是后端 Workers / CLI？） | 核心工程细节与解决的痛点 |
|---|---|---|---|
| **① 热门样本快照（TOP 100）** | **`.csv`** / **`.md`** / **`.json`** 三种格式 | **后端 Cloudflare Workers 实时从 D1 + R2 动态拼装流式返回**（`GET /api/export/top100?format=csv\|md\|json`），前端通过原生 `<a download>` 直链触发浏览器下载（**非前端内存拼 Blob**，无需跨域预检且永远反映云端最新一刻数据！） | 1. 联表查询 `news_items` + `sources` + `topic_clusters` + 活跃真实告警级别；<br/>2. **严守 Free Tier 50 子请求预算的 R2 真实语料抽样**：对前 24 篇含正文的条目以 8 并发分块直接从 R2 `articles/{id}.md` 读取并剥离 YAML 头生成 `120` 字干净正文摘录 `body_excerpt`；<br/>3. **Excel 中文零乱码保障**：CSV 响应体头部显式写入 UTF-8 BOM 字节 `\uFEFF` + 标准 `\r\n` 换行与双引号转义，Windows Excel 双击直接完美对齐显示中文！ |
| **② 全量数据态势统计报告** | **`.md`**（可直接附入报告的 5 节完整统计表） / **`.json`** | **后端 Cloudflare Workers 并行聚合 8 条 D1 SQL 实时生成**（`GET /api/export/report?format=md\|json`） | `Promise.all` 一次性并发统计：① 数据规模与最早/最新发布时间跨度；② 8 项结构化字段完整率与 R2 非结构化正文/原始报文/配图覆盖率及总字节体积；③ 9 大数据源占比与字数明细；④ 3 极情感分布与均分；⑤ 真实异常告警（自动过滤 `simulated = 0`）的级别与四维分布 |
| **③ 离线全量列式数据湖归档** | **`dataset.parquet`** (ZSTD 列式压缩) + 同源全套 Top 100 & Report 文件 | **Python ETL 引擎本地落盘**（`etl.py` 第 451–455 行 `latest_dataset.parquet`）+ **独立导出 CLI 脚本**（`scripts/export/export_deliverables.py`）+ **Workers R2 归档下载端点**（`GET /api/export/archive/:ts/:file`） | CLI 脚本使用 `httpx` 异步 10 并发拉齐前 100 条完整 R2 正文摘录，并通过 Keyset 游标循环翻页拉取全量结构化数据集，交由 `Polars` `write_parquet(..., compression="zstd")` 写出工业级列式存储归档文件（同时落盘于 `scripts/export/out/` 并同步更新 `docs/DATASET_REPORT.md`） |

---

## 5.2 代码实现与云端部署双坐标定位（熔断与导出精确位置对照）

### 1. 熔断机制（Circuit Breaker）双坐标
- **【本地源码位置】**：
  - 熔断器状态机、令牌桶限流与 UA 池：`services/crawler-etl/src/pulsegrid_etl/core/resilience.py`（`SourceCircuitBreaker`, `CircuitOpenError`, `TokenBucketRateLimiter`, `UserAgentPool`）
  - HTTP 请求拦截与 Tenacity 退避重试联动：`services/crawler-etl/src/pulsegrid_etl/core/http.py -> ResilientHttpClient.request()`（第 101–121 行）
  - 编排层单源异常隔离捕获与状态回传：`services/crawler-etl/src/pulsegrid_etl/cli.py -> _crawl_all_sources()`（第 42–69 行，捕获 `CircuitOpenError` 后仅记录错误绝不中断其余 8 个源的 `asyncio.gather`）
  - 数据库存储列与前端展示：`apps/edge-api/migrations/0001_init.sql`（`sources.health_status`、`sources.circuit_state`、`sources.consecutive_failures`）、`apps/web/src/modules/system-ops/components/SystemOpsView.svelte`（第 180–211 行「数据源采集节点运行状态」）
- **【线上部署位置】**：
  - 熔断器运行时执行位置：**GitHub Actions `PulseGrid crawler` 工作流中的 Ubuntu Runner Python 采集进程内存**（每轮保护 9 源并发抓取），并将最终熔断与健康状态持久化至 **Cloudflare D1 `pulsegrid` 库的 `sources` 表**，由 **Cloudflare Workers `GET /api/ops/sources`** 对外暴露，在 **`https://gummy.dpdns.org/ops`** 实时可视化展示。

### 2. 数据导出功能（Data Export）双坐标
- **【本地源码位置】**：
  - 云端实时流式拼装导出路由：`apps/edge-api/src/routes/export.ts`（`GET /api/export/top100`、`GET /api/export/report`、`GET /api/export/archive/:ts/:file`）
  - 前端导出入口（两处）：① `apps/web/src/modules/system-ops/components/SystemOpsView.svelte`（第 115–165 行「数据资产导出与态势报告」5 个下载按钮）与 `apps/web/src/modules/system-ops/api/ops.api.ts`（`EXPORT_LINKS`）；② `apps/web/src/lib/command-palette/CommandPalette.svelte`（第 112–137 行 `Cmd/Ctrl+K` 快捷导出动作）
  - 离线 CLI 全量导出器与 Parquet 归档：`scripts/export/export_deliverables.py`、`services/crawler-etl/src/pulsegrid_etl/pipeline/etl.py`（第 451–455 行）
- **【线上部署位置】**：
  - 线上实时导出执行节点：**Cloudflare Workers `pulsegrid-api`** 上的：
    - `https://pulsegrid-api.testanigerardito599.workers.dev/api/export/top100?format=csv`（及 `md` / `json&download=1`）
    - `https://pulsegrid-api.testanigerardito599.workers.dev/api/export/report?format=md`（及 `json&download=1`）
  - 线上用户点击入口：**`https://gummy.dpdns.org/ops`** 页面中部导出卡片，或任意页面按下 **`Ctrl/⌘ + K`** 选择导出命令。

> 🎓 **【对应老师课堂知识点】**
> - **《1.1 云计算概览》**：云计算四层体系架构之 **管理中间件层——故障检测与恢复机制**，以及分布式系统的高可用容错设计（单源熔断隔离防止级联雪崩）。
> - **《6.1 大数据采集》**：分布式数据采集系统的 **高可靠性** 与合规限流调度。
> - **《3 云存储》 & 《5.1 大数据概览》**：通过 `/api/export/top100` 实时将 **D1 关系表结构化字段** 与 **R2 对象存储非结构化正文摘录/访问链接** 联合输出，并用 Polars 生成 ZSTD 列式压缩 **Parquet 冷归档文件**，直观验证了混合云分层存储的数据湖治理闭环。
> - 💬 **答辩点题金句**：“老师，为了防止某一个新闻源临时反爬或宕机把整个 GitHub Actions 定时任务拖到超时雪崩，我们在采集层手写了 `closed → open → half_open` 三态熔断器并把健康度同步回 D1；而在数据导出上，我们的下载文件不是前端写死的静态包，而是由 Cloudflare Workers 实时联查 D1 结构化表和 R2 非结构化正文流式生成的，CSV 还专门加了 UTF-8 BOM 头保证 Excel 打开零乱码。”

---

# 模块六：管理员模式（动态阈值配置、异常演练沙盒与实时推送测试）

## 6.1 核心原理与功能全景

### 1. 为什么要设计「管理模式」与「异常演练沙盒」？（两大工业级考量）
- **一句话大白话类比**：这套系统像一座对外开放的“地震监测博物馆”——**第一，所有观众进馆看大屏、查档案一律免门票免注册（零登录阻断）**，但要想进中控室拧灵敏度旋钮或者拉响消防演习警报，必须刷管理员门禁卡（右上角 `管理模式` Token）；**第二，答辩只有十几分钟，我们不可能在台上祈祷现实世界恰好在这十分钟里爆发一起全网 P1 级突发事件**，所以专门设计了一键 `[模拟演练模式]` 沙盒，现场点一下就能走通“异常注入 → 研判摘要 → SSE 实时广播 → 大盘告警闪现 → 一键无痕清理”全链路，而且演练记录全部打上隔离标签，绝不污染真实统计报告！
- **解锁「管理模式」后开放的 5 项受控写权限清单**：
  1. **告警值班闭环处置**（`PATCH /api/alerts/:id`）：在任意异常告警详情抽屉中填写研判备注，将告警状态在 **`确认告警`（`acknowledged`） / `标记已解决`（`resolved`） / `重新激活`（`active`）** 之间切换。
  2. **四维异常引擎动态阈值在线调优**（`PUT /api/admin/rules`）：在 `/alerts` 切到「预警阈值与演练沙盒」，在线修改全部 10 个核心算法参数（Modified Z 阈值、环比突增 `%`、滑动窗口分钟数、EWMA $\alpha$、最小跃升位次、空降 Top N、最少同步平台数、高热分位 Top `%`、负面超基线增量 `%`）并支持一键恢复默认值，写入 KV `cfg:rules`，下一轮爬虫自动拉取生效。
  3. **异常推演与实时推送沙盒注入**（`POST /api/admin/alerts/simulate`）：自由任选 4 种异常维度（热度爆发/排名跃升/跨平台共振/负面骤升）× 3 种严重等级（P1/P2/P3），基于库内当前真实榜首热点合成一条演练告警并瞬间通过 SSE 广播到所有打开的网页。
  4. **一键无痕清理全部演练记录**（`DELETE /api/admin/alerts/simulated`）：执行 `DELETE FROM anomaly_alerts WHERE simulated = 1`，瞬间将所有测试数据清零。
  5. **云端边缘缓存强制刷新**（`POST /api/admin/cache/purge`）：在 `/ops` 页面右上角点击「刷新云端缓存」，立即递增 KV 全局 `epoch` 版本号，强制全球边缘节点丢弃旧缓存回源 D1。

---

## 6.2 端到端技术实现全链路走读（鉴权 → 注入 → SSE 秒级推送 → 沙盒隔离）

```mermaid
sequenceDiagram
  participant Admin as 管理员浏览器 (gummy.dpdns.org)
  participant SSE as 已连接的前端页面 (EventSource /api/stream)
  participant Worker as Cloudflare Workers (pulsegrid-api)
  participant D1 as Cloudflare D1 (anomaly_alerts)
  participant KV as Cloudflare KV (stream:state)

  Admin->>Worker: 1. GET /api/admin/verify (Authorization: Bearer <TOKEN>)
  Worker->>Worker: adminAuth 中间件 SHA-256 定长常量时间比对
  Worker-->>Admin: 200 OK { unlocked: true, simulation_enabled: true }
  Note over Admin: Token 仅存入 sessionStorage (关标签页即销毁)

  Admin->>Worker: 2. POST /api/admin/alerts/simulate { kind: "burst_spike", severity: "P1" }
  Worker->>D1: 查询当前真实最高热条目 (不修改 news_items 任何真实数据!)
  Worker->>Worker: crypto.getRandomValues 合成演示 Z 值与倍率 + summarizeAlert 生成研判摘要
  Worker->>D1: INSERT INTO anomaly_alerts (..., title="[模拟演练] ...", simulated=1)
  Worker->>KV: bumpEpoch(env, [{ type: "alert", simulated: true, ... }]) + wakeAll()
  Worker-->>Admin: 返回新演练告警 ID，前端自动滑出该告警的 Inspector 详情抽屉

  KV-->>Worker: 同 Isolate 0ms wakeAll() 唤醒 / 跨 Isolate <=4s 轮询发现 seq 递增
  Worker-->>SSE: 推送 SSE 帧 (id: seq, event: alert, data: {...})
  Note over SSE: 首页/告警页顶部优雅滑出胶囊提示条（或自动跟随模式下平滑合入）
```

### 1. 前端如何携带凭证、后端中间件如何防时序侧信道攻击？
- **前端轻量会话（`apps/web/src/lib/api/session.svelte.ts` & `TokenPopover.svelte`）**：点击顶栏右侧带锁形图标的 **`管理模式`** 按钮弹出原生浮层，输入管理员密钥后调用 `GET /api/admin/verify` 验证；通过后仅存入当前标签页的 **`sessionStorage`（键名 `pg-admin-token`）**——刻意不存 `localStorage` 或 Cookie，做到**关闭浏览器标签页即自动上锁销毁**，降低公共电脑如答辩讲台电脑上的凭证残留风险！所有 `PATCH / PUT / POST / DELETE` 请求由 `client.ts -> authed()` 自动注入请求头 `Authorization: Bearer <token>`。
- **后端常量时间密码学比对（`apps/edge-api/src/middleware/admin.ts` & `lib/crypto.ts -> secureTokenEqual`）**：Worker 从加密环境变量 `c.env.ADMIN_API_TOKEN`（通过 `wrangler secret put` 注入，不在 `wrangler.toml` 明文出现）读取预期密钥。**安全细节**：为了防止黑客通过测量字符串逐字节比较的微秒级耗时差异猜解密钥长度与前缀（Timing Side-Channel Attack），`secureTokenEqual(a, b)` 先将输入字符串与预期密钥分别计算 **SHA-256 摘要** 归一化为定长 32 字节，再执行全字节异或累积常量时间比较 `timingSafeEqual`，任何一位不符均返回 `403 ADMIN_TOKEN_INVALID`；而爬虫入库通道 `/api/ingest/*` 则使用另一套更高强度的 `hmacAuth`（`HMAC-SHA256` 签名请求方法+路径+时间戳+Nonce+Body哈希，并在 D1 `ingest_nonces` 表做主键唯一性防重放拦截）。

### 2. SSE（Server-Sent Events）实时推送通道是如何跨边缘节点瞬间送达前端的？
- **服务端（`apps/edge-api/src/routes/stream.ts` & `lib/hub.ts` & `storage/kv.ts`）**：
  - 浏览器通过原生 `new EventSource(API_BASE + '/api/stream')` 建立 HTTP 长连接（响应头 `content-type: text/event-stream; charset=utf-8`）。
  - 握手成功立即下发 `retry: 3000` 与 `event: hello` 帧（顶栏状态胶囊瞬间变为带呼吸绿点的 **`实时同步`**）。
  - 当 `injectSimulatedAlert()` 或爬虫 `ingestBatch()` 调用 `bumpEpoch(env, events)` 时：① 将带递增 `id: ++seq` 的事件压入 KV `stream:state` 的 50 条环形缓冲区；② 立即调用 `wakeAll()` **0 毫秒唤醒**连接在同一个 Worker Isolate 进程内的所有活跃 SSE 流（实测 20 路并发广播平均端到端延迟仅 **`74.03 ms`**！）；③ 若某个观众连接在全球另一个城市的边缘 Isolate 上，该连接每 `4 秒`（`SSE_POLL_SECONDS`）轻量检查一次 `stream:state.seq` 即可追平增量事件，每 `15 秒` 发送 `ping` 心跳保活，且断线重连时自动根据浏览器传回的 `Last-Event-ID` 从 50 条环形缓冲中补发断网期间遗漏的事件，**零丢包**！

### 3. 沙盒演练数据是如何做到“100% 隔离、绝不污染正式数据集”的？
1. **零真实表篡改**：`simulate.ts -> injectSimulatedAlert()` 只用 `SELECT` 读取一条真实热点作为标题背景，**绝不执行任何针对 `news_items`、`topic_clusters` 或 `heat_snapshots` 的写入或修改**。
2. **四重显式隔离防线**：
   - **数据库字段级标记**：写入 `anomaly_alerts` 表时强制置 `simulated = 1`，ID 以 `sim-` 开头，标题冠以 `[模拟演练]` 前缀；
   - **统计与导出 SQL 硬过滤**：在 `export.ts`（第 86、267、268 行）导出 Top 100 样本与全量态势统计报告时，所有告警聚合 SQL 均强制带 `WHERE simulated = 0`，**哪怕管理员忘了清理演练记录，导出的正式报告中也绝对不会混入半条假数据！**
   - **UI 显著视觉区隔**：演练行带专属样式类 `aa-row-sim`、`[模拟演练]` 标签、趋势图顶部虚线描边圆点 `stroke-dasharray="2 2"`，点开抽屉顶部置顶显示琥珀色实验烧瓶横幅：`[模拟演练模式] 该记录为演练沙盒注入的测试告警，不计入正式统计数据`，且队列筛选器支持切到 `正式监测` 一键隐藏演练项；
   - **生产环境开关与一键清零**：受 `wrangler.toml` 中 `FEATURE_SIMULATION` 环境变量总控，演示完毕点一下「清理全部演练记录」即可通过 `DELETE FROM anomaly_alerts WHERE simulated = 1` 彻底抹除。

---

## 6.3 代码实现与云端部署双坐标定位

- **【本地源码位置】**：
  - 管理鉴权与爬虫 HMAC 防重放中间件：`apps/edge-api/src/middleware/{admin.ts, hmac.ts}`、`apps/edge-api/src/lib/crypto.ts`
  - 管理路由、动态规则存储与演练注入服务：`apps/edge-api/src/routes/admin.ts`、`apps/edge-api/src/services/{simulate.ts, rules.ts}`
  - SSE 实时流端点与内存唤醒中枢：`apps/edge-api/src/routes/stream.ts`、`apps/edge-api/src/lib/hub.ts`
  - 前端管理解锁浮层、会话与 SSE 订阅器：`apps/web/src/lib/shell/TokenPopover.svelte`、`apps/web/src/lib/api/{session.svelte.ts, sse.svelte.ts}`、`apps/web/src/modules/anomaly-alerts/components/AnomalyAlertsView.svelte`（第 221–363 行）
- **【线上部署位置】**：
  - 云端机密存储：Cloudflare Workers `pulsegrid-api` 加密环境变量 `ADMIN_API_TOKEN` 与 `INGEST_HMAC_SECRET`
  - 线上管理与推送 API：`GET /api/admin/verify`、`GET /api/admin/rules`、`PUT /api/admin/rules`、`POST /api/admin/alerts/simulate`、`DELETE /api/admin/alerts/simulated`、`POST /api/admin/cache/purge`、`GET /api/stream`
  - 前端线上操作入口：`https://gummy.dpdns.org` 顶栏右上角 **`管理模式`** 按钮 → 解锁后进入 `/alerts` 顶部切至 **`预警阈值与演练沙盒`**

> 🎓 **【对应老师课堂知识点】**
> - **《4.1 & 4.2 云计算安全》**：全面落地云计算安全七大保障技术中的 5 项核心机制：
>   1. **身份认证机制**：面向人类的 Bearer `ADMIN_API_TOKEN`（SHA-256 常量时间防侧信道比对）+ 面向机器爬虫的 `HMAC-SHA256` 双向秘密认证；
>   2. **访问控制机制（RBAC 读写分离策略）**：公众访客匿名只读开放（保障监测大盘可用性），管理级写操作强制鉴权拦截（防越权、防篡改）；
>   3. **数据完整性验证与防重放**：爬虫入库签名涵盖 `timestamp + nonce + method + path + sha256(body)`，配合 300 秒时间窗与 D1 `ingest_nonces` 唯一主键校验，任何中途篡改报文或截获重放均被 `401 / 409` 拒绝；
>   4. **租户/环境数据平面隔离**：演练数据 `simulated = 1` 与真实生产监测数据 `simulated = 0` 在存储查询与统计报表层面严格逻辑隔离；
>   5. **云计算审计与安全溯源**：每一次管理处置均记录 `acknowledged_at / resolved_at / note`，每一批次入库均记入 `crawl_runs` 审计表。
> - **《5.2 大数据概览》**：直接对应课件讲授的维基百科高并发架构中的 **“沙盒测试（Sandbox Testing）”** 工程思想——在不污染正式生产知识库的前提下，在真实线上环境中安全地演练验证突发告警全链路。
> - 💬 **答辩点题金句**：“老师，为了兼顾公网产品的零门槛访问与云端数据安全，我们落实了《4.2 云计算安全》中的 **分级访问控制与数据完整性验证**：普通浏览只读免登录，爬虫入库走 HMAC-SHA256 签名加 Nonce 防重放，管理员写操作走常量时间校验的 Bearer Token；同时借鉴《5.2》的 **沙盒测试** 思想实现了 `simulated=1` 严格隔离的异常演练沙盒，我现在就可以在现场给您演示一次 P1 告警实时推送与一键无痕清理！”

---

# 模块七：其余已实现模块全景补全（语料库、运维审计、Spotlight、纯 CSS 设计系统与自动化压测）

> 说明：本章节将项目代码中真实落地的其余全部页面、工程模块与性能测试工具链逐一拆解讲透，确保答辩现场无论老师点到页面上的任何一个角落，你都能信手拈来、对答如流。

---

## 7.1 子模块 A：全网资讯语料库模块（`/corpus` —— 结构化 + 非结构化混合数据湖检索）

### 1. 核心原理与概念拆解
- **一句话大白话类比**：如果说首页「实时热点脉冲」是展示当前最火新闻的“机场航班动态屏”，那么 **`/corpus`「全网资讯语料库」** 就是整个系统的“国家数字图书馆检索大厅”——它把 D1 关系数据库里的结构化目录卡片、FTS5 中文分词全文检索引擎、和 R2 对象存储里的非结构化长文 Markdown、原始压缩报文、配图缩略图打通在同一个分面检索界面里。
- **跨运行时双引擎中文全文检索架构（Python `jieba` 预分词 + V8 `Intl.Segmenter` 查询切词）**：
  SQLite 原生的 FTS5 默认分词器 `unicode61` 是按空格切英文单词的，直接塞连续中文句子会导致搜不出词！如果自己编译 C++ 分词扩展又无法跑在 Cloudflare D1 云端托管环境上。我们设计了一套极其巧妙的 **“写入侧预分词 + 查询侧 ICU 分词对齐”** 方案：
  1. **写入侧（容器 `nlp.py -> tokenize_for_fts()`）**：使用 `jieba.lcut_for_search(lowered)`（搜索引擎细粒度切词模式，例如“人工智能大模型”会同时切出 `人工 / 智能 / 人工智能 / 模型 / 大模型`），用空格连接后存入 D1 `news_fts(title_tokens, entity_tokens)` 虚拟表，并以 `news_items.seq` 稳定自增整数对齐 FTS5 `rowid`（避免 `VACUUM` 导致隐式 `rowid` 漂移）。
  2. **查询侧（Workers `apps/edge-api/src/lib/tokenize.ts`）**：利用 Cloudflare V8 Isolate 原生内置的 ICU 国际化词典分词器 `new Intl.Segmenter('zh-CN', { granularity: 'word' })` 对用户搜索串切词，构造 `"词1"* AND "词2"*` 前缀布尔表达式查询 `news_fts`；若极端专名未命中词典导致 FTS5 返回 0 条，首屏自动无缝降级回退至 `n.title LIKE ? ESCAPE '\'` 兜底（`news.ts` 第 58 行），兼顾毫秒级倒排检索速度与 100% 召回率！

### 2. 功能设计与交互逻辑
- **顶部 4 张语料资产规模卡**（由 `GET /api/stats/facets` 驱动）：实时展示 **已收录资讯总量**、**全文归档正文篇数与覆盖率**（实测全量集达 `75.8%`）、**原始采集快照覆盖率**（`100%`）、**归档配图资产数**。
- **左侧三组多维分面导航栏（Faceted Navigation）**：按 **来源平台（9 源实时计数）**、**内容领域（8 类实时计数）**、**情感倾向（正/中/负实时计数）** 展示每项命中数量，支持二次点击同一分面一键取消筛选。
- **右侧 Google 风格全圆角胶囊检索栏 + 仅看含全文报道开关**：输入关键词提交检索，并展示精确服务端执行耗时 `响应 XX ms`；点击列表中含正文的条目时，`CorpusExplorerView.svelte`（第 269 行）会智能传参 `tab: row.has_body ? 'body' : 'overview'`，**直接打开抽屉的「全文正文」页签**开始阅读 R2 长文，省去用户再手动切页签的多余点击！
- **跨模块 URL 深链联动**：在任意新闻详情抽屉点击 `#实体关键词` 芯片，或在 `Cmd/Ctrl+K` 命令面板选择深度检索，都会跳转到 `/corpus?q=关键词`，页面通过 `$effect` 监听 `page.url.searchParams.get('q')` 自动同步执行全文检索。

### 3. 代码实现与云端部署定位
- **【本地源码位置】**：`apps/web/src/modules/corpus-explorer/{components/CorpusExplorerView.svelte, stores/corpus.svelte.ts, api/corpus.api.ts, styles/corpus.css}`、`apps/edge-api/src/routes/{news.ts, stats.ts}`、`apps/edge-api/src/lib/tokenize.ts`
- **【线上部署位置】**：前端 `https://gummy.dpdns.org/corpus`；边缘 API `GET /api/news`、`GET /api/stats/facets`；D1 表 `news_items` + `news_fts` 虚拟表 + R2 `pulsegrid-lake`

> 🎓 **【对应老师课堂知识点】**
> - **《3 云存储》 & 《6.1 大数据采集》**：集中体现结构化关系表（D1）、半结构化原始报文（R2 `.json.gz`）与非结构化长文本/配图（R2 `.md` / `.webp`）的湖仓一体联合检索。
> - 💬 **答辩点题金句**：“老师，为了在 Serverless 的 Cloudflare D1 上实现高性能中文全文搜索，我们在爬虫端用 `jieba` 搜索引擎模式预分词写入 FTS5 虚拟表，在边缘端用 V8 内置的 `Intl.Segmenter` ICU 分词对齐查询，并设计了零命中自动回退 `LIKE` 的双保险机制。”

---

## 7.2 子模块 B：系统状态与数据中心模块（`/ops` —— 可观测性与审计台账）

### 1. 核心原理与功能设计
对标 **Apple System Status** 的清爽云监控设计，为整个分布式云原生系统提供透明的运行可观测性（Observability）与审计溯源：
1. **四大系统运行核心 KPI 卡**：**数据源节点状态**（如 `9 / 9` 在线）、**归档内容总规模**（自动汇总 R2 `.json.gz` + `.md` 总字节数、总篇数与累计总字数）、**万条数据处理耗时**（由 `crawl_runs.etl_ms_per_10k` 均值自动换算，向评委直观展示 Polars/DuckDB 向量化吞吐实力）、**云端服务状态**（实时校验 `GET /api/health` 的 `d1_ready` 连通性）。
2. **数据资产导出与态势报告中心 + 6 维数据质量完整率矩阵**：提供 5 个一键实时下载按钮（Top 100 CSV / Markdown / JSON + 全量态势报告 `.md` / `.json`），并在下方直观展示 **核心字段完整率（100%）、实体关键词覆盖率、内容摘要完整率、全文正文归档率、原始快照溯源率、跨平台话题归属率** 6 项数据治理健康度指标。
3. **9 大数据源采集节点运行状态矩阵**：逐卡展示 9 个平台的健康绿点状态（`正常在线 / 响应降级 / 连接异常`）、累计收录条数、熔断保护链路状态（`closed / open / half_open`）、最近同步相对时间及最近一次异常报错栈摘要。
4. **采集与处理调度批次记录表（`crawl_runs` 台账）**：完整记录每一次 GitHub Actions 或 Docker 任务的批次编号（如 `run_20261208T062047Z`）、触发方式（`定时调度 / 手动触发 / 历史回补`）、执行状态、**采集数 / 新增数 / 去重拦截数**、R2 快照与正文增量体积、单万条处理耗时与批次总耗时，且监听 SSE `crawl_run` 事件实时自动刷新！

### 2. 代码实现与云端部署定位
- **【本地源码位置】**：`apps/web/src/modules/system-ops/{components/SystemOpsView.svelte, stores/ops.svelte.ts, api/ops.api.ts, styles/ops.css}`、`apps/edge-api/src/routes/{ops.ts, export.ts}`
- **【线上部署位置】**：前端 `https://gummy.dpdns.org/ops`；边缘 API `GET /api/health`、`GET /api/ops/sources`、`GET /api/ops/runs`、`GET /api/export/*`；D1 表 `sources`、`crawl_runs`

> 🎓 **【对应老师课堂知识点】**
> - **《1.1 云计算概览》 & 《4.2 云计算安全》**：对应云计算关键技术中的 **监控管理技术** 与 **云计算审计与安全溯源**（全批次可回溯审计日志）。

---

## 7.3 子模块 C：macOS Spotlight 风格全局命令面板（`Cmd / Ctrl + K`）与人机交互定律落地

### 1. 原理与交互设计（希克定律 Hick's Law + 多尔蒂阈值 Doherty Threshold）
- **希克定律（Hick's Law）收敛主导航**：左侧固定导航栏严格收敛为 **5 个一级业务模块**（实时热点、趋势共振、异常告警、资讯检索、系统状态），将跨页跳转、全库即时搜索、亮暗主题切换、一键导出报告等高频专家操作收敛进按下 **`Ctrl + K`（Windows）或 `⌘ + K`（macOS，前端通过 `navigator.platform / userAgent` 自动识别平台渲染对应键帽！）** 唤出的居中毛玻璃全局命令面板中。
- **原生 `<dialog>` 模态与键盘全流控**：基于 HTML5 原生 `<dialog>` 元素 `showModal()` 实现顶层焦点锁定与 `Esc` 原生关闭，支持 `↑ / ↓` 循环选行、`Enter` 立即执行、`140ms` 防抖实时调取 `GET /api/search?q=...&limit=8` 混合展示“实时资讯匹配 + 深度检索入口 + 视图导航 + 外观切换 + 数据导出”，且搜索框占位符动态读取真实入库总条数（如 `搜索 5,875 条实时热点、跳转视图或导出数据…`）。

### 2. 代码位置
- **【本地源码位置】**：`apps/web/src/lib/command-palette/{CommandPalette.svelte, palette.svelte.ts}`、`apps/web/src/routes/+layout.svelte`
- **【线上部署位置】**：`https://gummy.dpdns.org` 任意路由按下 `Ctrl/⌘ + K` 或点击顶栏胶囊搜索触发器

---

## 7.4 子模块 D：零第三方 UI 库的纯手写现代 CSS 设计系统与物理动效引擎

### 1. 核心架构与工程巧思（前端零 Tailwind / 零组件库红线的完美兑现）
1. **CSS `@layer` 确定性层叠架构**：
   在 `apps/web/src/app.html` 的 `<head>` 首行通过内联 `<style>@layer reset, tokens, base, components, utilities;</style>` 提前锁死全局 5 层优先级顺序（彻底规避 Vite 多路由代码分割时异步 CSS chunk 加载顺序引起的层叠优先级反转 Bug！），再由 `src/styles/{reset.css, tokens.css, base.css, components.css, layout.css, motion.css, utilities.css}` 分层注入。
2. **Apple Light × Apple Dark 双主题语义令牌与 `@property` 类型化过渡**：
   - 使用 CSS Houdini `@property --surface-0 { syntax: "<color>"; ... }` 注册颜色自定义属性，使亮色模式（`#F5F5F7` 画布 + `#FFFFFF` 纯白卡片 + `#0071E3` 系统蓝）与暗色模式（`#000000` 画布 + `#1C1C1E` 卡片 + `#2997FF` 亮蓝）切换时具备丝滑的色彩插值过渡，并在 `app.html` 首屏内联脚本读取 `localStorage['pg-theme']` 同步设置 `data-theme`，实现 **零闪白（Zero FOUC）**。
   - 全局所有排名、热度、时间戳、涨跌幅、表格数字统一开启 OpenType `font-variant-numeric: tabular-nums`（`--num-features: "tnum" 1`）等宽数字对齐，实时数据跳动时字符宽度恒定不抖动。
3. **无横向滚动陷阱的响应式优先级表格（`<DataTable />`）**：
   每列定义显示优先级 `prio: 1 | 2 | 3` 与精确对应的骨架宽度 `skeleton`。窄屏下自动通过 `--cols-lg / --cols-md / --cols-sm` CSS 变量渐进隐藏次要列（点击行在右侧抽屉看全量细节），加载态渲染与真实行高 `60px` 严格 1:1 对齐的平面骨架屏，实现 **零累积布局偏移（Zero CLS）**。
4. **三大物理动效机制与无障碍尊重**：
   - **FLIP 列表重排动画**：`DataTable.svelte` 使用 `svelte/animate` 的 `animate:flip={{ duration: 320, easing: cubicOut }}`，切换“按热度 / 按增幅 / 负面优先”时行卡片平滑飞行换位。
   - **阻尼弹簧分段滑块（`<SegmentedControl />`）与数字滚动（`<AnimatedNumber />`）**：`SegmentedControl` 通过 `ResizeObserver` 实时测量激活项 `offsetLeft / offsetWidth`，驱动白色悬浮滑块沿 iOS 标志性阻尼弹簧贝塞尔曲线 `cubic-bezier(0.32, 0.72, 0, 1)` 弹性滑移；KPI 数字通过 `svelte/motion` `Spring`（`SPRING.smooth = { stiffness: 0.18, damping: 0.86 }`）平滑滚动过渡。
   - **100% 尊重 `prefers-reduced-motion`**：无论是 CSS `motion.css` 媒体查询还是 JS 侧 `prefersReducedMotion()`，只要用户开启系统“减少动态效果”，FLIP 时长自动归零、力导向图同步静态直出，彰显工业级无障碍（a11y）素养。

### 2. 代码位置
- **【本地源码位置】**：`apps/web/src/app.html`、`apps/web/src/styles/*`、`apps/web/src/lib/ui/*`（16 个纯手写原子组件，含手绘几何脉冲波纹+3×3 节点 `BrandMark.svelte`）、`apps/web/src/lib/motion/springs.ts`、`apps/web/src/routes/design/+page.svelte`（隐藏设计基准页）

---

## 7.5 子模块 E：自动化全栈性能压测工具链与真实基准数据（答辩亮数据利器！）

### 1. 压测脚本设计（`scripts/benchmark/load_test.py`）
我们使用 Python `asyncio` + `httpx` + `NumPy` 编写了覆盖 6 大真实场景的自动化压测套件，一键输出 `docs/BENCHMARK_REPORT.md` 与 `scripts/benchmark/out/benchmark_report.json`：
1. **边缘热缓存单路低延迟（`c=1`）** 与 **高并发吞吐（`c=24`）**（压测 `GET /api/board` & `GET /api/kpi`）；
2. **边缘冷缓存穿透读 D1（Cold Miss）**（先刷新缓存纪元，实测回源 D1 查询并回填 KV 的真实耗时）；
3. **FTS5 中文全文检索 + 跨平台共振聚合混合高并发（`c=16`）**；
4. **HMAC-SHA256 签名 + Gzip 并发批量幂等入库（`c=4`）**（基于真实既有快照重推，零假数据污染）；
5. **20 路并发 SSE 长连接握手与广播扇出端到端延迟测试**；
6. **10,000 条真实中英混合语料的 Polars + DuckDB + jieba + 四维异常引擎吞吐基准测试**。

### 2. 答辩可直接背诵展示的核心实测性能指标（源自 `docs/BENCHMARK_REPORT.md` & `docs/DATASET_REPORT.md`）
- **边缘热缓存单路平均延迟**：**`13.33 ms`**（P50 `12.97 ms`，P95 `17.29 ms`，缓存命中率 **`100.0%`**，远优于 `<50ms` 设计红线与 `<400ms` 多尔蒂人机响应阈值）；
- **24 路高并发吞吐量**：**`133.84 QPS`**，错误率 **`0.0%`**；冷缓存穿透 D1 单路平均延迟仅 **`39.75 ms`**；
- **HMAC-SHA256 签名 Gzip 批量写入**：4 并发下 **`29.21 batches/s`**（每批最多 35 条，折算入库吞吐超 **1,000 条/秒**），错误率 **`0.0%`**；
- **SSE 20 路并发实时广播**：广播送达率 **`100.0%`**，端到端广播平均延迟 **`74.03 ms`**（P95 `85.82 ms`）；
- **单万条（10,000 条）大数据 ETL + 聚类 + 四维异常检测总耗时**：**`27.33 秒`**（其中清洗+分词+TF-IDF 余弦聚类 `24.67 s`，四维异常引擎仅 `2.66 s`），单节点处理吞吐达 **`365.9 条/秒`**；
- **全量基准数据集规模**：D1 标准化新闻 **`5,875` 条**（时序快照 `14,643` 条、聚类事件簇 `1,117` 个、R2 清洗长文 `4,453` 篇共 **`917,436` 字**、R2 原始 `.json.gz` 快照覆盖率 `100%`、R2 WebP 缩略配图 `385` 张）。

---

# 模块八：答辩高频追问实战 Q&A（紧扣授课老师视角 12 题）

> **使用说明**：结合授课教师在 **“数据挖掘、个性化推荐、大数据处理与云计算应用”** 领域的专业背景，以下精选了答辩现场最可能被追问的 **12 道硬核问题**。每题均按 **【30 秒核心回答】 + 【源码与实测数据举证】 + 【🎓 课件概念点题】** 三段式编排，上台前通读两遍即可从容应对任何深挖。

---

### Q1：大数据课程经常讲 Hadoop 和 Spark，为什么你的项目没有搭 Hadoop/Spark 集群，而是选了 Cloudflare（Workers + D1 + R2 + KV）+ GitHub Actions + Polars/DuckDB？
- **【30 秒核心回答】**：
  老师，这是基于 **真实数据量级与计算性价比（ROI）** 做的架构选型。实时新闻热榜监测每半小时增量约 900～1,100 条、全库活跃窗口在万条至十万条级，属于典型的 **“高频突发读 + 中等规模向量化批流混合”** 场景。如果硬上基于 JVM 的 Hadoop/HDFS/Spark 集群，仅 Master/Worker 常驻内存就要数 GB、任务冷启动和 Shuffle 调度就要几十秒，属于“高射炮打蚊子”；而我们采用基于 Apache Arrow 列式内存的 **Polars（Rust 多线程）+ DuckDB 嵌入式向量化 OLAP**，单节点处理 10,000 条新闻全流程仅需 **27.33 秒**，配合 Cloudflare Serverless 边缘存储，实现了 **零闲置算力浪费、免运维、全球 `<20ms` 边缘响应**，且导出的标准 ZSTD **Parquet** 与 S3 兼容 **R2** 数据湖未来随时可无缝挂载分布式 Spark/Trino 引擎分析 PB 级历史冷归档。
- **【源码与实测数据举证】**：
  - `services/crawler-etl/src/pulsegrid_etl/pipeline/etl.py`（第 305–470 行）：Polars 向量化清洗 + `df_final.to_arrow()` 零拷贝注册进内存 DuckDB + `write_parquet(..., compression="zstd")`；
  - `docs/BENCHMARK_REPORT.md`：单万条吞吐 **365.9 条/秒**，边缘热缓存读取平均延迟 **13.33 ms**。
- **【🎓 课件概念点题】**：
  紧扣 **《1.1 云计算概览》“效用计算/弹性按需使用与绿色节能”**、**《1.2》“云边聚合计算模型”** 以及 **《5.1》“热/温/冷分层存储”**。

---

### Q2：你的跨平台话题聚类为什么不用经典的 K-Means 算法？你现在的算法如果遇到“A 像 B、B 像 C、但 A 和 C 完全是两码事”怎么防止串题？
- **【30 秒核心回答】**：
  老师，实时突发新闻聚类有三个特性导致 K-Means 完全不适用：**第一**，每天全网会爆发多少个社会热点事件簇数 $K$ 是未知且实时变化的，无法预先指定 $K$；**第二**，热榜里一半以上是互不相关的孤立奇闻（噪声点），K-Means 会强行把所有孤立新闻硬塞进某个簇造成严重污染；**第三**，4500 维稀疏 TF-IDF 向量适合余弦夹角度量而非欧氏球形质心。为了同时防止层次聚类单链传递导致的 **“A–B–C 链式串题漂移”**，我们设计了 **“按热度降序选中心锚点（Anchor Seed）的贪心余弦凝聚算法”**——每个候选报道必须与该簇热度最高的核心锚点**直接**满足余弦相似度 $\ge 0.36$（或 `content_hash` 一致）才能入簇，绝不允许通过中间节点间接拉人，并且仅将成员数 $\ge 2$ 的集合物化为话题簇，孤立噪声自然剥离。
- **【源码与实测数据举证】**：
  - `services/crawler-etl/src/pulsegrid_etl/pipeline/etl.py -> _extract_tfidf_and_cluster()`（第 129–173 行）：`order = sorted(range(n_docs), key=lambda i: heats[i], reverse=True)` 选锚点，第 159 行显式校验 `float(np.dot(mat[seed], mat[cand])) >= 0.36`，单簇上限 `45` 篇，`len(members) < 2` 自动过滤；在 5,875 条语料中精准凝聚出 `1,117` 个干净话题簇（占 `58.06%`），其余 `41.94%` 孤立报道保持 `topic_id = NULL`。
- **【🎓 课件概念点题】**：
  紧扣 **《7.1》“聚类任务的抗噪声、自动选参、对输入顺序不敏感要求”** 与 **《7.2》“无监督学习 K-Means vs DBSCAN 密度邻域思想对比”**。

---

### Q3：课上在《7.1》讲过基于正态分布 $N(\mu, \sigma)$ 的统计学离群点检测，你的异常告警引擎跟课上讲的方法有什么联系和改进？
- **【30 秒核心回答】**：
  老师，我们的热度爆发检测正是以您课上讲的正态分布尾部小概率离群点检测为理论基石，并针对新闻热度的 **右偏厚尾特性** 做了稳健统计学升级。传统 Z-Score 用算术均值 $\mu$ 和标准差 $\sigma$，一旦出现一个百万级超级爆款，这个极值自己就会把分母标准差 $\sigma$ 瞬间撑大好几倍，导致算出来的 $Z$ 值反而小于 3 出现“大爆款漏报（遮蔽效应）”。因此我们改用抗 50% 极值干扰的 **中位数（Median）和绝对中位差（MAD）**，乘以正态分布四分位对齐常数 $0.6745$ 计算 **Modified Z-Score**（阈值 $> 3.5$），再配合 $\alpha=0.30$ 的 **EWMA 指数平滑基线**，以及针对新冒头热点的**同平台×同领域低 85% 截尾群组横向基线**，彻底解决了极值自污染与冷启动无历史基线两大痛点。
- **【源码与实测数据举证】**：
  - `services/crawler-etl/src/pulsegrid_etl/anomaly/engine.py`：`compute_modified_z()`（第 64–79 行，含 `MAD < 1e-6` 时向 `IQR / 1.349` 回退防除零）、`compute_ewma_baseline()`（第 81–89 行）、第 132 行 `trimmed = sorted(series)[:int(len(series)*0.85)]`。
- **【🎓 课件概念点题】**：
  紧扣 **《7.1 大数据处理》“数据清洗——基于统计学的离群点检测”**、**“数据转换——平滑处理与数据离散化”**。

---

### Q4：你抓了 9 个完全不同的中外新闻源，合并入库时遇到的字段意义冲突、重复稿件和脏数据是怎么解决的？
- **【30 秒核心回答】**：
  我们严格对照《7.1》**数据集成的五大问题**逐一闭环：① **结构异构**用 9 个 `BaseSourceAdapter` 子类抹平 JSON、JSONP、RSS XML 与 SSR HTML 差异；② **热度量纲冲突**（微博百万级 vs HN 百级点赞）用 Polars `over("source_id")` 做源内 $\ln(1+h)$ 最小-最大规格化再融合截断绝对热度映射到统一 `[5000, 1000000]` 区间；③ **脏数据与时间异构**用 BeautifulSoup 剥离脚本广告、NFKC 统一字符编码、`parse_utc_iso` 统一转为 UTC ISO-8601；④ **重复冗余**采取“同源折叠、跨源保留”策略——同源用 `SHA-256` 精确去重加 **64 位 SimHash 海明距离 $\le 2$** 折叠改写重复稿，跨源相似稿刻意保留用于计算跨平台共振；⑤ **增量更新冲突**在 D1 `ON CONFLICT(fingerprint) DO UPDATE` 中用 `MIN` 保历史最高排名、用 `COALESCE` 保护已归档的 R2 正文指针不被冲掉。
- **【源码与实测数据举证】**：
  - `etl.py`（第 309–359 行）、`nlp.py`（第 398–553 行）、`apps/edge-api/src/services/ingest.ts`（第 125–144 行）。
- **【🎓 课件概念点题】**：
  紧扣 **《7.1 大数据处理》“数据预处理——数据清洗与数据集成五大问题”** 与 **《6.2》“Combiner 局部去重合并”**。

---

### Q5：本课程要求同时处理结构化与非结构化混合大数据，你的项目是怎么体现非结构化数据存储与挖掘的？
- **【30 秒核心回答】**：
  我们不是只存个新闻标题链接了事，而是构建了真正的 **D1 + R2 湖仓一体架构**。在非结构化采集侧，适配器深入抓取澎湃移动站 `__NEXT_DATA__`、中新网与 IT之家详情页正文、BBC 报道段落以及 Hacker News 高赞用户评论，同时用 `Pillow` 把新闻配图实时重采样转码为 `≤640px` 的高压缩 **WebP 二进制图像资产**。在挖掘侧，对非结构化长文本做分词、TF-IDF 实体抽取、带否定词与程度副词窗口的情感极性计算；在存储侧，将清洗后的长文 Markdown（实测基准集 `4,453` 篇、近 **92 万字**）、Gzip 原始报文快照（`.json.gz`）和配图（`.webp`）存入兼容 S3 的 **Cloudflare R2 对象数据湖**，在 D1 `news_items` 表中用 `r2_content_key / r2_raw_key / r2_image_key` 三列外键指针精准关联，并支持 HTTP `Range` 流式读取与 Worker 内存实时解压溯源。
- **【源码与实测数据举证】**：
  - `core/http.py -> fetch_thumbnail_webp()`（第 158–176 行）、`apps/edge-api/src/services/ingest.ts -> composeArticle()`（第 26–40 行）、`apps/edge-api/src/routes/news.ts`（`/:id/content` 与 `/:id/raw` 在线 `gunzip` 解压抽取）、`apps/edge-api/src/routes/media.ts`（Edge Cache `immutable` 图片代理）。
- **【🎓 课件概念点题】**：
  紧扣 **《6.1 大数据采集》“结构化/半结构化/非结构化三类数据对象”** 与 **《3 云存储》“S3 对象存储 + RDS 关系数据库联合索引模型”**。

---

### Q6：既然老师研究方向包含个性化推荐与关联挖掘，如果让你在现有 PulseGrid 特征基础上扩展“新闻个性化推荐与强关联规则挖掘”，你会怎么做？
- **【30 秒核心回答】**：
  老师，我们现有的数据底座其实已经把推荐系统和关联规则所需的 **核心特征工程（Item Profile）** 全部算好了！
  1. **关联规则挖掘方向**：目前 `/api/stats/resonance` 已经通过自连接挖掘了媒体平台间的 **2-频繁项集共现支持度（`shared_topics`）**；下一步只需在 DuckDB/Polars 中对每篇新闻的 `entities_json`（Top-6 TF-IDF 实体项集）运行 **FP-growth 或 Apriori 算法**，计算实体词对的支持度（Support）与置信度（Confidence），就能自动发现如 `{"芯片", "算力"} => {"英伟达"}` 的跨时间演化强关联知识图谱。
  2. **个性化推荐方向**：每篇新闻在 ETL 中已经产出了 **4500 维 L2 归一化 TF-IDF 内容嵌入向量**、**8 大领域标签**、**时序衰减归一化热度** 与 **跨平台共振指数**。在浏览器本地（零隐私泄露）记录用户点开过 Inspector 抽屉的新闻 ID 序列，对用户阅读过的近 $k$ 篇新闻向量做指数时间衰减加权平均构造 **用户兴趣画像向量 $\mathbf{u}$**，再用 $\cos(\mathbf{u}, \hat{\mathbf{v}}_i)$ 结合实时热度做 **基于内容的推荐（Content-Based Filtering）+ 热门度重排（Popularity Debiasing）**，即可在首页零后端改动上线“猜你关注的热点追踪”！
- **【源码与实测数据举证】**：
  - 复用 `etl.py` 的 `mat`（L2 TF-IDF 矩阵）、`news_items.entities_json`、`topic_clusters.keywords_json` 以及 `stats.ts`（第 112–120 行共现关联 SQL）。
- **【🎓 课件概念点题】**：
  精准呼应老师研究方向及 **《7.1》“关联分析任务（支持度/置信度/频繁项集）”** 与 **《7.2》“Apriori / FP-growth 与特征工程”**。

---

### Q7：你提到用了 Cloudflare KV 做缓存，KV 是最终一致性的，且不支持按前缀批量删除，当新爬虫数据入库时你怎么保证用户不会一直读到旧榜单？
- **【30 秒核心回答】**：
  我们设计了 **“单键纪元版本号（Epoch Versioning）”** 机制完美绕开了 KV 不支持前缀删除的限制，同时把每日 KV 写入次数压缩到极致。我们在 KV 里维护一个全局控制键 `stream:state`，里面存有单调递增版本号 `epoch`。任何读接口写缓存 `c:{key}` 时都把当时的 `epoch` 封进值对象里；每当爬虫完成一批入库或管理员修改了告警状态，只需调用一次 `bumpEpoch()` 更新 `stream:state`（**仅 1 次 KV 写**），全站所有带旧 `epoch` 的历史缓存键在下次被读取时校验 `entry.epoch !== currentEpoch` 就会立即判定过期并自动回源 D1 刷新！
- **【源码与实测数据举证】**：
  - `apps/edge-api/src/storage/kv.ts`（第 61–108 行）：`cached()` 并行读取 `readEpoch(env)` 与 `c:${key}` 比对 `entry.epoch === epoch`，配合 2 秒 Isolate 进程内 `l1 Map` 挡住突发洪峰。
- **【🎓 课件概念点题】**：
  紧扣 **《3 云存储》“分布式存储数据一致性（强一致 vs 弱/最终一致性权衡）”** 与 **《1.2》“边缘计算低延时缓存”**。

---

### Q8：公有云 API 直接暴露在公网上，如果有人抓包伪造请求往你的数据库灌假新闻、或者重放合法的爬虫数据包怎么办？
- **【30 秒核心回答】**：
  我们在入库网关 `/api/ingest/*` 实施了 **五层零信任密码学防护（`hmacAuth` 中间件）**：
  1. **共享密钥不落代码**：`INGEST_HMAC_SECRET` 仅存于 GitHub Repository Secrets 与 Cloudflare Workers 加密 Secret；
  2. **全要素绑定签名**：签名原文拼接 `${timestamp}.${nonce}.${METHOD}.${path}.${sha256(raw_gzip_body)}`，改一个字节或挪用到别的接口签名立即失效；
  3. **常量时间防侧信道比对**：手写逐位异或 `timingSafeEqual` 校验 HMAC-SHA256；
  4. **300 秒时间窗防过期包**：时间戳偏差超 `±300s` 直接 `401 TIMESTAMP_SKEW`；
  5. **D1 唯一主键一次性 Nonce 防窗口内重放**：把 `nonce` 插入 D1 `ingest_nonces` 主键表，哪怕黑客在 1 秒内截获并原封不动重放合法请求，也会触发主键唯一约束冲突直接被 `409 REPLAYED_NONCE` 拦截，并用 `waitUntil` 异步清理过期旧 Nonce 保持表体积恒定极小！同时对象直传 `/api/ingest/objects` 还有严格的 `assertUploadableKey()` 正则路径白名单，杜绝任意路径覆盖攻击。
- **【源码与实测数据举证】**：
  - `apps/edge-api/src/middleware/hmac.ts`（第 22–65 行）、`apps/edge-api/src/storage/r2.ts -> assertUploadableKey()`（第 18–28 行）、`services/crawler-etl/src/pulsegrid_etl/sink/edge_client.py -> build_hmac_headers()`。
- **【🎓 课件概念点题】**：
  紧扣 **《4.1 云计算安全》“API 攻击面防护”** 与 **《4.2》“身份认证、数据完整性验证与防重放安全保障技术”**。

---

### Q9：你在 Cloudflare 免费套餐（Free Tier）下运行，遇到过哪些平台配额硬限制？你在代码里是怎么针对性化解的？
- **【30 秒核心回答】**：
  Cloudflare Free Tier 有三个非常典型的硬约束，我们都在架构层做了精细适配：
  1. **单次 Worker 请求最多发起 50 个子请求（Subrequests，每次 R2 `put/get` 算 1 个）**：因此我们在 `wrangler.toml` 和 `edge_client.py` 中将单批推送条数严格控制在 **`batch_size = 30`（上限 `INGEST_MAX_ITEMS = 35`）**，保证每批最多写 30 篇 R2 Markdown 正文 + 少量 D1 batch 永远低于 50 子请求红线；在 `export.ts` 导出 Top 100 时也精确限制只对前 `24` 篇调 R2 取正文摘录，其余读 D1 `summary`！
  2. **KV 免费写额度每天仅 1,000 次**：所以我们**没有**把高频写入的防重放 `nonce` 放进 KV，而是专门建在免费写额度高达每天 10 万行的 **D1 `ingest_nonces` 表**（`0001_init.sql` 第 157 行注释明确写明了这一架构权衡），且整轮入库只调用 1 次 `bumpEpoch()` 写 KV！
  3. **D1 每日 10 万行写额度 vs 500 万行读额度的非对称配额约束**：D1 按“主表行 + 二级索引行 + FTS5 影子表行”累计 `rows_written`。我们在 `services/ingest.ts` 中专门利用充裕的 500 万读额度实现了 **“先批量读库比对、未变化记录 0 写入跳过”**，彻底消除了 `INSERT OR REPLACE INTO news_fts` 的先删后插写放大，并通过 `0003_slim_write_indexes.sql` 裁剪了 5 个冗余二级索引，把单轮增量 D1 写入从两三万行压降到几百至一千行！
- **【源码与实测数据举证】**：
  - `apps/edge-api/src/services/ingest.ts`、`apps/edge-api/migrations/{0001_init.sql, 0003_slim_write_indexes.sql}`、`apps/edge-api/wrangler.toml`（第 28–29 行）、`apps/edge-api/src/routes/export.ts`（第 94–96 行）。
- **【🎓 课件概念点题】**：
  紧扣 **《1.1 云计算概览》“效用计算成本优化与资源配额精细化调度”**。

---

### Q10：你的实时推送为什么选 SSE（Server-Sent Events）而不是 WebSocket？在 Serverless 多边缘节点下怎么保证不丢消息？
- **【30 秒核心回答】**：
  舆情监控大盘的实时通知是典型的 **“服务端向浏览器单向下行广播”**（通知有新批次入库或新告警触发），客户端不需要高频向服务端发二进制帧。相比需要复杂握手升级和额外付费 Durable Objects 维持有状态房间的 WebSocket，**SSE 基于标准 HTTP/1.1 & HTTP/2 长连接**，天然穿透校园网防火墙、浏览器原生 `EventSource` 自带断线自动重连与 `Last-Event-ID` 续传协议！针对 Serverless 多 Isolate 无共享内存的挑战，我们用 **同进程 `wakeAll()` Promise 零延迟唤醒 + KV `stream:state` 50 条带序号环形缓冲区跨节点 4 秒轻量同步**，既在免费套餐下实现了平均 **74ms** 的广播送达，又在 `wrangler.toml` 中完整预留了 `FEATURE_DURABLE_OBJECTS` 付费一键升级开关。
- **【源码与实测数据举证】**：
  - `apps/edge-api/src/routes/stream.ts`（第 28–148 行）、`apps/edge-api/src/lib/hub.ts`、`apps/web/src/lib/api/sse.svelte.ts`。
- **【🎓 课件概念点题】**：
  紧扣 **《1.1》“SOA 服务接口层流式通信”** 与 **《1.2》“边缘服务器实时下行分发”**。

---

### Q11：GitHub Actions 每次定时运行都是拉起一台全新的干净虚拟机，没有上次的内存状态，那爬虫的“历史热度序列”和“跨轮次排名跃升对比”怎么衔接？
- **【30 秒核心回答】**：
  老师问到了最核心的部署形态细节！我们在设计上支持 **“有状态常驻”与“无状态云端定时”双模式优雅适配**：
  1. 在 Docker 容器常驻模式（`docker-compose.yml` 挂载 `crawler_state:/data` 持久化卷）下，`CrawlStateStore` 将最近 4,000 条指纹的 `heat_history`（最近 16 次采样序列）和 `last_rank` 持久化在 `/data/state/crawl_state.json`，跨轮次直接做纵向 Modified Z-Score 与 `prev_rank - curr_rank >= 15` 跃升检测；
  2. 在 GitHub Actions 无状态临时虚拟机（`CRAWL_STATE_DIR=/tmp/pulsegrid-state`）单次模式下，即使本地历史为空，我们的异常引擎也专门设计了 **无状态回退判据**：热度爆发自动启用**同平台×同领域低 85% 截尾群组（Cohort）横向 MAD 基线**；排名跃升自动启用**首次观测空降热榜 Top 5（`al_debut_*`）判据**；而云端 D1 数据库则通过 `ON CONFLICT(fingerprint) DO UPDATE` 持久累积 `first_seen_at`、`MIN(rank_best)` 以及 `heat_snapshots` 表中的跨小时历史轨迹，确保前端看到的 24H/72H 时序曲线随着每半小时定时入库不断拉长丰满！
  （如后续需在 GitHub Actions 中也保留跨轮次 `crawl_state.json`，仅需在 workflow 末尾加一步 `actions/cache` 缓存 `/tmp/pulsegrid-state` 即可零改动开启）。
- **【源码与实测数据举证】**：
  - `services/crawler-etl/src/pulsegrid_etl/core/state.py`、`anomaly/engine.py`（第 128–134 行群组基线、第 193–210 行空降 Top N）、`apps/edge-api/src/services/ingest.ts`（第 131、159–165 行 D1 时序快照累积）。
- **【🎓 课件概念点题】**：
  紧扣 **《2.2 虚拟化与容器技术》“容器无状态计算 vs 数据卷 Volume 状态持久化分离”**。

---

### Q12：目前整套系统的性能瓶颈在哪里？如果未来监控源从 9 个扩展到 200 个、日增数据从几千条涨到百万条，如何水平扩展（Scale Out）？
- **【30 秒核心回答】**：
  老师，当前架构在千条～万条/批次规模下游刃有余，但如果扩展到 **200 个数据源、日增百万条**，瓶颈会依次出现在三个位置，我们也预留好了对应的水平扩展路径：
  1. **采集与 ETL 单机瓶颈 → 分片并行矩阵（Matrix Sharding）**：利用 GitHub Actions 的 `strategy.matrix`（或 Kubernetes CronJob）按数据源分组拆成 10～20 个并行 Worker 容器同时抓取清洗，突破单机带宽上限；
  2. **边缘同步写入与 KV `stream:state` 读改写竞争瓶颈 → 启用 Cloudflare Queues + Durable Objects**：开启 `wrangler.toml` 中已预留的 `FEATURE_QUEUES = "true"` 将入库异步队列削峰填谷，并开启 `FEATURE_DURABLE_OBJECTS = "true"` 用单点强一致的 SQLite-backed Durable Object 串行化全局 `epoch` 与 WebSocket/SSE 扇出；
  3. **D1 单库 10GB 容量上限瓶颈 → 冷热自动归档分层（Tiered Lakehouse）**：利用 Cron Trigger 将 D1 中超过 30 天的历史温数据定期转存为 R2 中的分区 ZSTD **Parquet** 文件并从 D1 裁剪，使 D1 永远保持轻量高速热窗口，历史跨年分析直接由 DuckDB / Trino 挂载 R2 Parquet 外部表按列查询！
- **【源码与实测数据举证】**：
  - `apps/edge-api/wrangler.toml`（第 38–41、65–99 行已完整预留 `AI`、`REALTIME_HUB` Durable Object、`POSTPROCESS_QUEUE` Queues、`CrawlerContainer` 与 Cron Triggers 配置块）。
- **【🎓 课件概念点题】**：
  紧扣 **《1.2》“云数据中心弹性水平扩展”**、**《5.1》“流批一体与热温冷分层存储生命周期管理”** 及 **《7.2》“分布式并行处理架构演进”**。

---

# 附录：老师全部 12 份课堂课件 → 本项目源码落地总映射速查表

> 答辩前速览此表，无论老师翻到哪一章课件提问，你都能立刻报出本项目对应的模块与源码文件！

| 课件章节 | 课件核心概念与理论考点 | PulseGrid（舆枢）中的真实工程落地与源码坐标 |
|---|---|---|
| **《1.1 云计算概览》** | 五大特性（资源池、网络访问、弹性、自配置、按量计费）；IaaS/PaaS/SaaS；公有云/混合云；四层架构（物理/虚拟资源池/管理中间件[调度、容错、安全]/SOA接口）；监控与绿色节能 | 基于 Cloudflare 公有云 Serverless **PaaS**（Workers/Pages/D1/R2/KV）交付零安装舆情监测 **SaaS**（`gummy.dpdns.org`）；GitHub Actions 按需拉起 `ubuntu-latest` 跑完即销毁（零闲置能耗）；三态熔断器（`resilience.py`）与 `/ops` 健康监控大盘落地管理中间件层 |
| **《1.2 云计算概览》** | 云数据中心弹性多租户；云计算与大数据相辅相成；**边缘计算低延时/低带宽**；**云边聚合计算模型（云中心—边缘服务器—终端层）** | **教科书级云边聚合落地**：重度大数据 ETL 在云端计算层（GitHub Actions/Docker）批处理，API 路由、L1+KV 缓存、图片强缓存代理（`media.ts`）与 SSE 推送部署在 Cloudflare 全球边缘节点（热查询实测 **`13.33ms`**），终端运行 Svelte 5 响应式 SPA |
| **《2.1 虚拟化与容器技术》** | 虚拟化四大特征（分区、隔离、封装、硬件独立）；全虚拟化 / 半虚拟化 / **操作系统级虚拟化（容器）** | 采用进程级轻量隔离的 **OS 级容器虚拟化** 封装 Python 3.12 爬虫与 Polars/DuckDB/jieba 环境，在 Windows 开发机、Linux 云主机与 Ubuntu CI Runner 间 100% 硬件独立一致运行；边缘端采用更轻量的 V8 Isolate 微隔离虚拟化 |
| **《2.2 虚拟化与容器技术》** | **Docker 核心组件（Image / Container / Registry / Volume / 网络）**；Dockerfile 构建→分发→运行；**CI/CD 代码流水线管理** | `services/crawler-etl/Dockerfile` 双阶段构建精简镜像 + `10001` 非 root 安全隔离；`docker-compose.yml` 编排 `crawler_state:/data` Volume 持久化与 `host.docker.internal` 网络；`.github/workflows/pulsegrid-collector.yml` 实现每 30 分钟 `:11/:41` CI/CD 自动调度流水线 |
| **《3 云存储》** | 云存储四层架构；控制节点（元数据）与存储节点（文件）分离；压缩/去重/一致性；**经典 S3 模型（Bucket + Object + REST API + S3 与关系库 RDS 结合加快索引搜索）** | **D1（RDS 元数据控制层）+ R2（S3 对象存储层 `pulsegrid-lake`）精准解耦联动**：`news_items` 存 `r2_content_key` / `r2_raw_key` / `r2_image_key` 指针索引，R2 存 Markdown 正文、Gzip 压缩原始快照与 WebP 缩略图；KV `epoch` 版本戳解决边缘最终一致性失效问题 |
| **《4.1 云计算安全》** | 云安全三大挑战（边界模糊、多租户共享、网络依赖与 API 攻击面扩大）；DDoS/篡改防护；三层云安全体系 | 严格收敛 CORS 域名白名单（`common.ts` & `wrangler.toml` `CORS_ORIGINS`）、请求体 `8MB` 上限拦截、Zod 全路由强参数校验、R2 对象写入正则白名单（`assertUploadableKey`）与 `X-Content-Type-Options: nosniff` 安全响应头 |
| **《4.2 云计算安全》** | **身份认证**、**访问控制**、**租户/环境隔离**、**数据加密与完整性验证（哈希防篡改）**、**审计与安全溯源** | 机器通道 `hmacAuth`（**HMAC-SHA256 完整性签名** + `±300s` 时间窗 + D1 `ingest_nonces` 防重放）；管理通道 `adminAuth`（SHA-256 **常量时间比对 Bearer Token**，读写分离访问控制）；演练数据 `simulated=1` 逻辑隔离；`crawl_runs` 与告警处置时间戳全链路审计溯源 |
| **《5.1 大数据概览》** | **DIKW 转化体系**；传统 **4V** 与新 **4V**（含真实性 Veracity、波动性 Volatility、可视化 Visualization）；**生命周期五阶段与热/温/冷分层存储** | 网页原始报文(**D**) → 27 列清洗实体(**I**) → 1,117 个聚类话题与共振指数(**K**) → 四维预警与研判摘要(**W**)；**KV 热缓存 + D1 温关系库 + R2 & ZSTD Parquet 冷数据湖** 三级分层存储；R2 `.json.gz` 原始报文溯源保障真实性（Veracity） |
| **《5.2 大数据概览》** | 大数据思维（全量处理、重相关性）；**上切思维（宏观总览）与下切思维（微观溯源）**；维基百科高并发架构（就近访问、缓存加速、读写分离、**沙盒测试**） | 首页 KPI 与趋势大图体现 **上切宏观总览**，滑出式 Inspector 抽屉穿透至单篇时序、R2 正文与原始 JSON 体现 **下切细分溯源**；边缘多级缓存 + 采读分离对标高并发架构；`simulate.ts` `[模拟演练模式]` 完美落地无损 **沙盒测试** |
| **《6.1 大数据采集》** | **结构化 / 半结构化 / 非结构化三类数据对象**；全面性/多维性/高效性；**网络爬虫工作流**；JSON 结构化日志；分布式采集高可靠高伸缩 | 同时采集结构化热度排名、半结构化 JSON/JSONP/RSS 报文、非结构化长文评论与 WebP 配图；覆盖 9 大中外异构源；`cli.py` 输出统一 JSON 审计日志；`asyncio` + `httpx` HTTP/2 协程池 + 令牌桶限流 + 三态熔断保障高可靠采集 |
| **《6.2 大数据采集》** | **定向数据采集与算法**（提取正文→分词算权重→文本聚类→归类评价）；**采集系统三层架构（视图—控制—模型）**；**Combiner 局部去重**；**下载/解析/调度三大模块**；应急监测界面要素 | `sources/*`（下载与解析剥离广告）+ `SOURCE_WEIGHTS/CrawlStateStore`（均衡配额与游标调度）；爬虫端 Polars + SimHash 先做 **Combiner 本地去重压缩** 再分批上传；完整实现参数配置、节点状态、预警列表、趋势/拓扑图、实体词芯片与自动研判摘要 |
| **《7.1 大数据处理》** | **预处理四阶段**：①清洗（缺失值、**正态分布统计学离群点检测**）②集成（**五大问题**）③转换（平滑、合计、属性构造、规格化、离散化）④规约；**三大任务（多分类、聚类、关联分析）** | **全考点大满贯章节**：缺失摘要回填；**Modified Z-Score (Median+MAD) 升级版统计学离群点检测**；9 源集成五大问题闭环；EWMA **平滑**、DuckDB 小时桶 **合计**、共振指数 **属性构造**、对数 **规格化**、`P1/P2/P3` **离散化**；8 领域/3 情感 **多分类** + 余弦锚点 **聚类** + 跨媒体共现 **关联分析** |
| **《7.2 大数据处理》** | **数据挖掘（监督 vs 无监督 K-Means / DBSCAN / Apriori）**；**机器学习特征选择（抗维度灾难）**；深度学习（边缘 LLM）；**集中式 vs 分布式处理架构** | 停用词与 `min_df/max_df` 过滤做高维文本 **特征选择**；以类 **DBSCAN 邻域密度阈值凝聚** 克服 **K-Means** 需预设 $K$ 与怕孤立噪声的缺陷；预留并集成 Workers AI `@cf/meta/llama-3.1-8b-instruct` 边缘大模型研判（带 4s 超时自动降级规则引擎）；以端边分离 **分布式架构** 替代集中式单点架构 |

---

*—— 手册完 · 祝《云计算与大数据技术》期末答辩惊艳全场、斩获满分！ ——*
