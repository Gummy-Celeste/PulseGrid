# PulseGrid（舆枢）

这是我为了完成《云计算与大数据技术》期末课程大作业写的一个多平台热点新闻采集与实时监测项目，顺带解决我自己平时看新闻要来回切好几个网页和 App 的麻烦。

线上访问地址：`https://gummy.dpdns.org`

---

## 为什么做这个项目 & 它能干什么

平时想看当天发生了什么事，往往得在微博、知乎、百度、澎湃、中新网、36氪、IT之家、BBC 和 Hacker News 之间挨个切标签页：有的全是广告和买榜词条，有的没有登录弹窗就不让往下翻，还有的热榜过几个小时撤掉之后连原文都找不到了。

借着这次课程大作业要求做“多源数据爬取 + 大数据清洗分析 + 公有云部署”，我把这 9 个公开来源整合到了同一个干净的网页里，主要做了下面几件事：

1. **多平台热榜聚合与即时筛选**：把 9 个平台的热点统一换算到同一套热度刻度下展示，支持按平台、领域（科技、财经、社会、国际等 8 类）、时间窗口筛选，也可以直接在前端按热度、增幅或负面情绪排序。
2. **正文与原始快照归档**：爬虫抓列表的同时会顺手把新闻正文、部分高赞评论和缩略配图抓下来存进 Cloudflare R2。点开任意一条新闻，右侧会滑出详情抽屉，不用跳出当前页面就能直接看归档正文和当时的原始采集 JSON，就算源站词条下榜了也能回溯。
3. **跨平台同事件聚合**：同一个热点事件经常会被多家媒体同时报道。我在 ETL 阶段用 `jieba` 分词和 TF-IDF 余弦相似度把讲同一件事的多篇报道聚成“话题簇”，在趋势页用折线图、热力矩阵和力导向图看看哪些话题是好几个平台都在跟进的。
4. **异常波动提醒**：不想只设一个“热度大于多少就报警”的死阈值，所以写了四个检测规则——热度相对近期中位数基线突然暴涨（Modified Z-Score + EWMA）、榜单排名短时间大幅跃升、2 小时内同时登上至少 3 个平台、以及高热度事件里负面情绪占比明显偏高。另外加了一个带隔离标记的演练开关，方便课程答辩现场直接演示推送效果。
5. **数据样本导出**：在“系统状态”页面或按 `Ctrl/Cmd + K` 唤出命令面板，可以直接把当前前 100 条热点样本（CSV / Markdown / JSON）和全库统计摘要下载下来写课程报告。

### 整体数据流向

```mermaid
flowchart LR
  A["9 个公开新闻与热榜源"] --> B["Python 爬虫与 ETL (GitHub Actions)<br/>cron-job.org 定时触发"]
  B -- "HMAC 签名批量推送" --> C["Cloudflare Workers (Hono API)"]
  C <--> D["D1 (SQLite 结构化表 + FTS5 检索)"]
  C <--> E["R2 (Markdown 正文 / 原始快照 / WebP 配图)"]
  C <--> F["KV (热榜缓存 + SSE 事件环)"]
  C -- "REST API / SSE" --> G["Svelte 5 前端 (Cloudflare Pages)"]
```

---

## 技术栈与部署方式

为了省服务器钱，整套线上环境全部白嫖了公有云免费额度：

- **前端（`apps/web`）**：Svelte 5（Runes 语法）+ SvelteKit 静态导出 + TypeScript，托管在 **Cloudflare Pages**。按课程要求没有引 Tailwind、Ant Design 这类现成的 UI/CSS 框架，样式全是自己用原生 CSS（`@layer`、CSS 变量、Subgrid）手写的，图表也是基于 `d3-scale` / `d3-force` 算坐标后用 Canvas 和 SVG 画的。
- **后端 API（`apps/edge-api`）**：**Cloudflare Workers** + Hono + Zod。结构化元数据与全文索引放 **Cloudflare D1**，长文正文、Gzip 原始抓取报文和 WebP 配图放 **Cloudflare R2**，高频接口读缓存和 SSE 实时通知状态放 **Cloudflare KV**。
- **爬虫与数据处理（`services/crawler-etl`）**：Python 3.12，`httpx` + `asyncio` 异步抓取（带按域名限流、重试和单源熔断），`Polars` + `DuckDB` + `jieba` + `NumPy` 做清洗、去重、分词聚类和异常检测。线上直接跑在 **GitHub Actions** 的 `ubuntu-latest` 环境里，由外部的 **`cron-job.org`** 每 30 分钟调用 GitHub `/dispatches` 接口触发一次；同时也保留了 `Dockerfile` 和 `docker-compose.yml`，如果要迁到自己的 Linux 云主机上常驻跑也随时能切过去。

---

## 开发和部署时踩过的几个坑

记几个实际折腾过程中踩到的真坑，省得以后自己忘了：

1. **Cloudflare D1 免费版每天 10 万行写入额度一不小心就打满了**
   刚部署上线时图省事，入库全用了无条件的 `ON CONFLICT DO UPDATE` 和 `INSERT OR REPLACE INTO news_fts`，每轮还顺带把几百条新闻的小时快照全刷一遍。结果没跑几轮就直接报错 `Your account has exceeded D1's free tier daily row write limit`。查了文档才意识到 D1 计费的 `rows_written` 不只算主表行数，每更新一行连带受影响的二级索引、尤其是 FTS5 全文索引的内部影子表先删后插，写放大能翻十倍以上，一轮 900 条新闻能吃掉两三万行写入额度。
   **解法**：利用 D1 免费版“读多写少”（每天有 500 万行读额度）的特点，在 Worker 入库前先批量 `SELECT` 已存在记录的指纹、热度和内容哈希，没发生实质变化的旧新闻和历史小时快照直接跳过（0 写入），把 `INSERT OR REPLACE INTO news_fts` 彻底改成仅新条目插入一次，再顺手删掉 5 个冗余二级索引、把定时增量目标调到 360 条，单轮写入量直接降到了几百到一千来行。

2. **GitHub Actions 自带的 `schedule` 定时非常不准**
   最开始在 workflow 里写了 `cron: '*/30 * * * *'`，后来又改成错峰的 `:11` 和 `:41`，但在 Actions 面板里经常延迟几十分钟甚至几个小时不触发。
   **解法**：把 workflow 里的 `schedule` 彻底删了，只保留 `workflow_dispatch`，然后去 `cron-job.org` 配了一个免费定时任务，每半小时向 GitHub API 的 `/dispatches` 接口发一次 POST 请求，准点率比原生 cron 靠谱太多了。

3. **本地开发样式正常，打包部署到 Pages 后部分控件样式乱掉**
   本地 `vite dev` 时所有样式顺序都没问题，但静态构建发到 Cloudflare Pages 后，因为 Vite 拆分了 CSS 文件且加载顺序变化，导致后加载的 `@layer` 声明把工具类和组件层叠优先级搞反了；另外生产构建没读到 `.env.production` 时请求会落回本地 `127.0.0.1:8787`。
   **解法**：在 `apps/web/src/app.html` 的 `<head>` 最顶部内联写死一行 `@layer reset, tokens, base, components, utilities;` 锁死全局优先级，补上生产环境变量并把自定义域名加进 Worker 的 `CORS_ORIGINS` 白名单。

4. **Cloudflare Workers 免费版单次请求 50 个子请求上限**
   Worker 免费套餐限制单次 HTTP 请求最多发起 50 次子请求（每次往 R2 写一篇正文都算 1 次）。如果爬虫一次性把几百条带正文的新闻塞在一个包里推过去，Worker 中途就会抛异常。所以爬虫推送端默认按每批 30 条切片（Gzip 压缩 + HMAC-SHA256 签名）分批入库。

---

## 目录结构

```text
.
├── apps/
│   ├── web/                  # Svelte 5 前端（5 个功能模块 + 抽屉 + 命令面板 + Canvas/SVG 图表）
│   └── edge-api/             # Cloudflare Workers 边缘 API（Hono + D1 + R2 + KV + SSE）
├── services/
│   └── crawler-etl/          # Python 3.12 多源爬虫、Polars/DuckDB/jieba 清洗聚类与异常检测
├── packages/
│   └── shared-types/         # 前后端共享的 TypeScript 数据表类型与接口契约
├── scripts/
│   ├── cloudflare/           # Cloudflare D1 / R2 / KV 资源初始化脚本
│   ├── benchmark/            # 接口延迟、并发吞吐与万条 ETL 耗时压测脚本
│   └── export/               # Top 100 样本 (CSV/MD/JSON)、统计报告与 Parquet 离线导出脚本
├── docs/                     # 架构设计、设计令牌说明、压测结果、数据集统计与答辩笔记
└── DEPLOYMENT.md             # 云端部署、cron-job.org 配置与 D1 配额排查指南
```

---

## 本地运行与快速上手

本地运行需要安装 Node.js（建议 22+）、pnpm（可直接用 Node 自带的 `corepack pnpm`）和 Python 3.12+。Wrangler 会在本地用 Miniflare 模拟 D1、R2 和 KV，不需要先绑信用卡或连云端就能跑通全套流程。

```bash
# 1. 安装前端和 Worker 依赖
corepack pnpm install

# 2. 复制本地开发密钥，初始化本地模拟 D1 数据库并启动 API (http://127.0.0.1:8787)
cp apps/edge-api/.dev.vars.example apps/edge-api/.dev.vars
corepack pnpm --filter @pulsegrid/edge-api db:migrate:local
corepack pnpm dev:api

# 3. 另开一个终端，安装并运行一次本地爬虫往本地库里抓一批真实数据
cd services/crawler-etl
python -m venv .venv
# Windows 用 .\.venv\Scripts\pip 和 .\.venv\Scripts\pulsegrid-etl
# macOS / Linux 用 ./.venv/bin/pip 和 ./.venv/bin/pulsegrid-etl
.venv/Scripts/pip install -e .
PULSEGRID_API_BASE=http://127.0.0.1:8787 PULSEGRID_HMAC_SECRET=dev-only-hmac-secret-change-me \
  .venv/Scripts/pulsegrid-etl run --target-items 360 --trigger manual

# 4. 再开一个终端启动前端 (http://localhost:5173)
corepack pnpm dev:web
```

常用检查与脚本命令：

```bash
corepack pnpm -r typecheck                   # 前后端 TypeScript 与 Svelte 类型检查
corepack pnpm -r test                        # 运行 Worker 与前端单元测试
python scripts/benchmark/load_test.py        # 运行接口与 ETL 压测，输出 docs/BENCHMARK_REPORT.md
python scripts/export/export_deliverables.py # 导出 Top 100 样本、统计报告与 Parquet 文件
```

线上部署到 Cloudflare、配置 `cron-job.org` 定时触发 GitHub Actions、以及 D1 写入配额排查与恢复的具体步骤，都整理在 [DEPLOYMENT.md](DEPLOYMENT.md) 里。
