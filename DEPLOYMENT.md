# PulseGrid（舆枢）本地联调与公有云部署指南

本文档记录本地联调、Cloudflare（Workers + Pages + D1 + R2 + KV）生产部署、`cron-job.org` 外部定时触发 GitHub Actions 爬虫，以及 Cloudflare D1 免费版写入配额估算与超限恢复方法。

---

## 1. 环境要求

| 工具 | 版本要求 | 用途 |
|---|---|---|
| Node.js | `>= 20.18`（推荐 `22.x`） | 运行 Vite / SvelteKit 与 Wrangler 本地运行时 |
| pnpm | `>= 9.0` | 通过 `corepack pnpm` 管理 Monorepo 依赖 |
| Python | `>= 3.12` | 运行 `services/crawler-etl`、压测与数据导出脚本 |
| Docker & Compose | `>= 24.0`（可选） | 在 Linux 云主机或本地容器常驻运行爬虫 |
| Cloudflare 账号 | Free Tier 免费套餐 | 托管 Workers、Pages、D1、R2 与 KV |

---

## 2. 本地联调步骤

Wrangler 内置与线上同源的 `workerd` 运行时，可在本地 `.wrangler/state` 目录持久化模拟 D1、R2 和 KV。

### Step 1：安装依赖并执行本地 D1 迁移

```powershell
corepack pnpm install
Copy-Item apps/edge-api/.dev.vars.example apps/edge-api/.dev.vars -Force

$env:CI = "true"
corepack pnpm --filter @pulsegrid/edge-api db:migrate:local
```

### Step 2：启动本地 Edge API（终端 1）

```powershell
corepack pnpm dev:api
# 默认监听 http://127.0.0.1:8787，可访问 http://127.0.0.1:8787/api/health 检查状态
```

### Step 3：运行采集与 ETL 入库（终端 2，二选一）

#### 方式 A：宿主机 Python 虚拟环境单次运行

```powershell
cd services/crawler-etl
python -m venv .venv
.\.venv\Scripts\pip install -e ".[dev]"

$env:PULSEGRID_API_BASE = "http://127.0.0.1:8787"
$env:PULSEGRID_HMAC_SECRET = "dev-only-hmac-secret-change-me"

# 增量采集约 360 条（首次全量建库可传 --target-items 5200 --trigger backfill）
.\.venv\Scripts\pulsegrid-etl run --target-items 360 --trigger manual
```

#### 方式 B：Docker Compose 容器常驻运行

```powershell
Copy-Item .env.example .env -Force
docker compose -f services/crawler-etl/docker-compose.yml up --build -d
docker logs -f pulsegrid-crawler-etl
```

### Step 4：启动前端页面（终端 3）

```powershell
corepack pnpm dev:web
# 浏览器打开 http://localhost:5173
```

---

## 3. Cloudflare 生产环境部署

### 3.1 初始化 D1 / R2 / KV 资源与迁移

```powershell
corepack pnpm --filter @pulsegrid/edge-api exec wrangler login
pwsh -File scripts/cloudflare/bootstrap.ps1 -ApplySecrets
```

后续新增了 `apps/edge-api/migrations/*.sql` 时，执行以下命令将迁移应用到远端生产 D1：

```powershell
corepack pnpm --filter @pulsegrid/edge-api exec wrangler d1 migrations apply pulsegrid --env production --remote
```

### 3.2 部署边缘 API Worker

确认 `apps/edge-api/wrangler.toml` 中 `[env.production.vars].CORS_ORIGINS` 已包含你的前端域名后执行：

```powershell
corepack pnpm --filter @pulsegrid/edge-api exec wrangler deploy --env production
```

如需创建或轮换 Worker 生产密钥（`INGEST_HMAC_SECRET` / `ADMIN_API_TOKEN`）：

```powershell
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$secretBytes = New-Object byte[] 48
$rng.GetBytes($secretBytes)
$NEW_SECRET = [Convert]::ToBase64String($secretBytes)
$rng.Dispose()

$NEW_SECRET | corepack pnpm --filter @pulsegrid/edge-api exec wrangler secret put INGEST_HMAC_SECRET --env production
# 同步将该值更新到 GitHub Repository Secrets 中的 PULSEGRID_HMAC_SECRET
```

### 3.3 构建并部署前端到 Cloudflare Pages

确认 `apps/web/.env.production` 中的 `VITE_API_BASE` 指向你的生产 Worker 地址，然后构建并发布：

```powershell
corepack pnpm --filter @pulsegrid/web build
corepack pnpm --filter @pulsegrid/edge-api exec wrangler pages deploy ../web/build --project-name pulsegrid --branch main
```

---

## 4. 使用 `cron-job.org` 定时触发 GitHub Actions 爬虫

由于 GitHub Actions 自带的 `schedule` 定时经常出现大幅延迟或漏触发，`.github/workflows/pulsegrid-collector.yml` 已移除原生 `schedule`，统一保留 `workflow_dispatch`，由外部 `cron-job.org` 调用 GitHub REST API `/dispatches` 接口准点触发。

### 4.1 配置仓库 Secrets（用于爬虫连接 Worker）

在 GitHub 仓库页面进入 **Settings → Secrets and variables → Actions → New repository secret**，确认已配置以下两项：

- `PULSEGRID_API_BASE`：生产 Worker 根地址（例如 `https://pulsegrid-api.<your-subdomain>.workers.dev`，末尾不带 `/api` 和 `/`）。
- `PULSEGRID_HMAC_SECRET`：与 Worker 生产密钥 `INGEST_HMAC_SECRET` 完全一致的字符串。

### 4.2 创建 GitHub Fine-grained Personal Access Token

1. 打开 GitHub 右上角头像 → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**。
2. **Token name**：填 `pulsegrid-cron-trigger`，设置过期时间（如 90 天或 1 年）。
3. **Repository access**：选择 **Only select repositories**，勾选你的仓库（如 `Gummy-Celeste/PulseGrid`）。
4. **Permissions → Repository permissions**：
   - 将 **Actions** 设为 **Read and write**（其余权限保持默认无权限，`Metadata` 会自动勾选为 Read-only）。
5. 点击生成并复制以 `github_pat_` 开头的 Token。

### 4.3 先在本地验证 `/dispatches` 接口能正常触发

将下方 `<OWNER>`、`<REPO>` 和 `<YOUR_GITHUB_PAT>` 替换后，在 PowerShell 中测试一次：

```powershell
$headers = @{
  "Accept"               = "application/vnd.github+json"
  "Authorization"        = "Bearer <YOUR_GITHUB_PAT>"
  "X-GitHub-Api-Version" = "2022-11-28"
}
Invoke-WebRequest `
  -Method POST `
  -Uri "https://api.github.com/repos/<OWNER>/<REPO>/actions/workflows/pulsegrid-collector.yml/dispatches" `
  -Headers $headers `
  -ContentType "application/json" `
  -Body '{"ref":"main"}'
```

返回状态码 **`204`（No Content）**，且几秒后 GitHub 仓库的 **Actions → PulseGrid crawler** 出现一条正在运行的记录，说明接口与权限配置正确。

### 4.4 在 `cron-job.org` 新建定时任务

1. 登录 `https://cron-job.org` → **Cronjobs → Create Cronjob**。
2. **COMMON 标签页**：
   - **Title**：`PulseGrid Collector`
   - **URL**：`https://api.github.com/repos/Gummy-Celeste/PulseGrid/actions/workflows/pulsegrid-collector.yml/dispatches`（若仓库名不同请对应替换）
   - **Execution schedule**：选择 **Every 30 minutes**（如果想进一步节省 D1 写入配额，也可设为 **Every 60 minutes**）。
3. **ADVANCED 标签页**：
   - **Request method**：选择 **`POST`**
   - **Headers**（逐行添加以下 4 个请求头）：
     - `Accept` : `application/vnd.github+json`
     - `Authorization` : `Bearer <粘贴你的 github_pat_...>`
     - `X-GitHub-Api-Version` : `2022-11-28`
     - `Content-Type` : `application/json`
     - `User-Agent` : `pulsegrid-cronjob`（GitHub API 要求非空 User-Agent，`cron-job.org` 默认自带，显式填上更稳妥）
   - **Request body**：
     ```json
     {"ref":"main"}
     ```
   - 如需自定义采集条数，也可以传带 `inputs` 的请求体（可选）：
     ```json
     {"ref":"main","inputs":{"target_items":"360","trigger":"schedule"}}
     ```
4. 点击底部的 **TEST RUN** 确认返回 `204 No Content`，随后点击 **CREATE** 保存并启用即可。

---

## 5. Cloudflare D1 免费版写入配额优化与超限恢复说明

### 5.1 为什么容易触发 10 万行写入上限

Cloudflare D1 免费套餐的每日配额严重“读多写少”：

- **每日免费读取上限（`rows_read`）**：**5,000,000 行 / 天**
- **每日免费写入上限（`rows_written`）**：**100,000 行 / 天**

需要特别注意：D1 统计的 `rows_written` **不等于你插入了多少条新闻**，而是 SQLite 底层所有受影响B-Tree 行的总和：

$$\text{单条写入消耗} = 1\text{（主表行）} + N_{\text{二级索引更新}} + N_{\text{FTS5 全文索引影子表行}}$$

优化前，每轮推送约 1,000 条新闻若无条件执行 `ON CONFLICT DO UPDATE` 并搭配 `INSERT OR REPLACE INTO news_fts` 与全量 `heat_snapshots` 更新，即使 90% 的旧新闻毫无变化，也会触发二级索引重写和 FTS5 内部影子表的“先删后插”，单轮消耗高达 **25,000 ~ 35,000 `rows_written`**，每天跑 3~4 轮就会报：

```text
D1_ERROR: Your account has exceeded D1's free tier daily row write limit.
```

### 5.2 已落地的四项写入瘦身机制

1. **先读后写去重（`apps/edge-api/src/services/ingest.ts`）**：
   入库前先分块 `SELECT` 已存在的 `news_items`、`topic_clusters`、`heat_snapshots`、`anomaly_alerts` 和 `sources`（消耗充裕的 `rows_read` 读额度）。若某条旧新闻热度变化小于 `500`、排名未变、正文哈希与配图未变，直接跳过（`skipped`），**0 条 SQL 写入、0 次 R2 重复上传**。
2. **彻底消除 `INSERT OR REPLACE`**：
   全部改为 `INSERT OR IGNORE` + 仅针对差异记录按主键 `WHERE seq = ?` / `WHERE id = ?` 做精确 `UPDATE`；`news_fts` 全文索引仅在新条目首次入库（或极少数标题文本发生变动）时写入，常规热度与排名刷新**完全不触碰 FTS5**。
3. **历史小时快照冻结与裁剪冗余二级索引（`migrations/0003_slim_write_indexes.sql`）**：
   过去的 `hour` 桶快照一旦落库永不重刷；同时移除了 `idx_snap_series`、`idx_topics_last_seen`、`idx_topics_platforms`、`idx_runs_source_started`、`idx_alerts_type` 5 个低收益或前缀重复的二级索引，并把 `ingest_nonces` 过期清理降频为约 1/16 抽样触发。
4. **增量采集规模调优（`.github/workflows/pulsegrid-collector.yml`）**：
   单轮定时采集默认 `CRAWL_TARGET_ITEMS=360`（实际抓取 9 源头部热点约 450~520 条）。

### 5.3 优化后的每日配额预算估算

| 场景 | 新增条目 | 热度/排名变动条目 | 未变化跳过条目 | 单轮预估 `rows_written` | 全天累计写入预算 |
|---|---:|---:|---:|---:|---:|
| 首次冷启动建库（单次） | ~500 条 | 0 | 0 | ~4,500 ~ 6,500 行 | 一次性消耗 < 7% |
| 每 30 分钟常规增量（全天 48 轮） | 15 ~ 50 条 | 30 ~ 80 条 | 350 ~ 420 条（0 写入） | **400 ~ 1,200 行 / 轮** | **~2.0 万 ~ 5.5 万行 / 天**（安全余量 > 45%） |
| 每 60 分钟常规增量（全天 24 轮） | 25 ~ 70 条 | 40 ~ 100 条 | 320 ~ 400 条（0 写入） | **550 ~ 1,400 行 / 轮** | **~1.3 万 ~ 3.3 万行 / 天**（安全余量 > 65%） |

### 5.4 如何核对每轮真实配额消耗

1. **查看爬虫运行输出或 GitHub Actions 日志**：
   展开 `Run one crawl and ingest` 步骤末尾输出的 JSON，`push` 字段会直接汇总本轮所有批次的真实统计：
   - `inserted` / `updated` / `skipped`：新增、更新与去重跳过的新闻条数；
   - `d1_rows_written` / `d1_rows_read` / `d1_changes`：由 Cloudflare D1 底层 `meta` 返回的精确计费读写行数。
2. **查看 Cloudflare Workers 实时日志**：
   每次调用 `/api/ingest/batches` 都会输出一条 `{"event":"ingest.batch","received":...,"skipped":...,"inserted":...,"updated":...,"d1":{"rows_written":...,"rows_read":...,"changes":...}}` 结构化日志，可在 Cloudflare 控制台 **Workers & Pages → `pulsegrid-api` → Logs** 或 **D1 → `pulsegrid` → Metrics** 中实时查看。

### 5.5 触发每日写入上限后的现象与恢复流程

- **锁定期间的影响范围**：仅阻塞 D1 写入操作（爬虫入库、模拟演练注入、修改告警状态会报 `D1_ERROR`）；**所有线上只读浏览请求（首页热榜、趋势图、语料检索、R2 原文阅读、样本导出）均走 KV 缓存与 500 万行读配额，不受影响，前端可正常演示访问**。
- **自动解锁重置时间**：Cloudflare D1 免费配额按 UTC 自然日统计，固定在 **每日 UTC 00:00（即北京时间每天早上 08:00）** 自动清零解锁，无需人工申诉。
- **解锁后的操作步骤**：
  1. 若有尚未应用的索引瘦身迁移（如 `0003_slim_write_indexes.sql`），在北京时间 08:00 后执行：
     ```powershell
     corepack pnpm --filter @pulsegrid/edge-api exec wrangler d1 migrations apply pulsegrid --env production --remote
     ```
  2. 在 GitHub Actions（或 `cron-job.org` 的 TEST RUN）手动触发一轮 `PulseGrid crawler`，核对日志中的 `push.skipped` 与 `push.d1_rows_written` 是否已回落至百～千行量级。

---

## 6. 压测与数据导出脚本

```powershell
# 运行边缘 API 与单万条 ETL 基准压测（输出 docs/BENCHMARK_REPORT.md）
python scripts/benchmark/load_test.py --api-base http://127.0.0.1:8787

# 导出前 100 条样本（CSV / Markdown / JSON）、全量统计报告与 ZSTD Parquet 数据集
python scripts/export/export_deliverables.py --api-base http://127.0.0.1:8787
```
