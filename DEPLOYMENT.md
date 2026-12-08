# PulseGrid（舆枢）部署、联调与答辩演示指南

本文档涵盖：**本地全栈联调 → Docker 容器化部署 → Cloudflare 公有云（Free Tier 免费套餐开箱即用）生产上线 → 答辩现场 5 分钟演示剧本 → 课程作业打包提交清单**。

---

## 1. 前置工具链

| 组件 | 最低版本 | 说明 |
|---|---|---|
| Node.js | `>= 20.18`（推荐 `22.x`） | 运行 Vite / SvelteKit 与 Wrangler / Workerd 本地模拟运行时 |
| pnpm | `>= 9.0` | Node 内置 `corepack enable` 或 `corepack pnpm@9.15.0` 即可直接调用 |
| Python | `>= 3.12`（兼容 3.12–3.14） | 本地直接运行爬虫/ETL、自动化压测与样本导出脚本 |
| Docker & Compose | `>= 24.0` | 容器化部署 `services/crawler-etl`（支持云服务器或 Cloudflare Containers） |
| Cloudflare 账号 | **Free Tier 免费计划即可** | 提供 Workers、D1、R2、KV 与 Pages 完整公有云能力 |

---

## 2. 本地全栈联调指南（零云端费用离线模拟）

Cloudflare Wrangler 内置基于 `workerd`（与 Cloudflare 生产边缘同源引擎）的本地模拟器，可在本地完整持久化模拟 **D1 关系库 + R2 对象存储桶 + KV 键值缓存**。

### Step 1：安装工作区依赖并执行本地 D1 SQL 迁移

```powershell
# Windows PowerShell（macOS / Linux 命令相同）
corepack pnpm install

# 复制本地开发机密配置（默认 HMAC 密钥与本地管理 Token: dev-only-admin-token）
Copy-Item apps/edge-api/.dev.vars.example apps/edge-api/.dev.vars -Force

# 在本地 .wrangler/state 中创建 6 张业务表、FTS5 中文全文虚表与 9 个数据源种子
$env:CI = "true"
corepack pnpm --filter @pulsegrid/edge-api db:migrate:local
```

### Step 2：启动本地边缘 API 网关（终端 1）

```powershell
corepack pnpm dev:api
# 监听 http://127.0.0.1:8787
# 验证健康检查：curl http://127.0.0.1:8787/api/health
```

### Step 3：运行多源大规模采集与 ETL 入库（终端 2，二选一）

#### 方式 A：Docker Compose 容器化常驻运行（推荐生产/演示）
```powershell
Copy-Item .env.example .env -Force
docker compose -f services/crawler-etl/docker-compose.yml up --build -d
docker logs -f pulsegrid-crawler-etl
```
> 容器启动后首次自动执行 `--initial-target 5200` 全量多源建库，随后每 10 分钟执行一次 `--incremental-target 900` 增量热点巡检并通过 SSE 实时广播。

#### 方式 B：宿主机 Python 虚拟环境直接运行
```powershell
cd services/crawler-etl
python -m venv .venv
.\.venv\Scripts\pip install -e ".[dev]"

$env:PULSEGRID_API_BASE = "http://127.0.0.1:8787"
$env:PULSEGRID_HMAC_SECRET = "dev-only-hmac-secret-change-me"

# 单次全量采集 ≥5,000 条真实混合新闻并写入本地 D1 + R2 + KV
.\.venv\Scripts\pulsegrid-etl run --target-items 5800 --trigger backfill

# 随时触发一次秒级热榜增量巡检（验证前端 SSE 顶部胶囊动态浮现）
.\.venv\Scripts\pulsegrid-etl run --sources weibo,baidu --target-items 120 --trigger schedule
```

### Step 4：启动 Svelte 5 前端可视化大盘（终端 3）

```powershell
corepack pnpm dev:web
# 浏览器打开 http://localhost:5173
```

---

## 3. Cloudflare 公有云生产环境一键上线（Free Tier）

### 3.1 一键初始化 D1 / R2 / KV 云端资源

首先登录 Cloudflare 账号：
```powershell
corepack pnpm --filter @pulsegrid/edge-api exec wrangler login
```

运行自动化初始化脚本 [scripts/cloudflare/bootstrap.ps1](scripts/cloudflare/bootstrap.ps1)（幂等创建 `pulsegrid` D1 数据库、`pulsegrid-lake` R2 存储桶与 `CACHE` KV 命名空间，自动将真实 UUID 回填至 `apps/edge-api/wrangler.toml`，应用远端 SQL 迁移并注入随机高强度生产机密）：

```powershell
pwsh -File scripts/cloudflare/bootstrap.ps1 -ApplySecrets
```

### 3.2 部署边缘 API Worker

```powershell
# CORS_ORIGINS 已设置为当前 Pages 域名；若调整过配置，重新部署生产 Worker
corepack pnpm --filter @pulsegrid/edge-api exec wrangler deploy --env production
# 输出示例：https://pulsegrid-api.<your-subdomain>.workers.dev
```

### 3.3 构建并部署 Svelte 5 前端至 Cloudflare Pages

```powershell
# 指定生产边缘 API 地址构建纯静态 SPA 产物（输出至 apps/web/build）
$env:VITE_API_BASE = "https://pulsegrid-api.<your-subdomain>.workers.dev"
corepack pnpm --filter @pulsegrid/web build

# 一键发布至 Cloudflare Pages
corepack pnpm --filter @pulsegrid/edge-api exec wrangler pages deploy ../../apps/web/build --project-name pulsegrid
```

### 3.4 将爬虫容器指向公有云 Worker

在云服务器上复制 `.env.example` 为 `.env`，并设置真实 Worker 地址与和 Worker `INGEST_HMAC_SECRET` 完全一致的 `PULSEGRID_HMAC_SECRET`（不可提交 `.env`）：
```dotenv
PULSEGRID_API_BASE=https://pulsegrid-api.<your-subdomain>.workers.dev
PULSEGRID_HMAC_SECRET=<与 Worker INGEST_HMAC_SECRET 一致的密钥>
```
然后执行 `docker compose -f services/crawler-etl/docker-compose.yml up -d` 即可向公有云持续输送热点流。容器默认使用 `daemon` 常驻调度；需要停止时运行 `docker compose -f services/crawler-etl/docker-compose.yml down`。

### 3.5 GitHub Actions 定时爬虫

`.github/workflows/pulsegrid-collector.yml` 每 30 分钟计划执行一次（每小时 :11、:41），并支持手动触发。到 GitHub 仓库 **Settings → Secrets and variables → Actions → New repository secret** 新建：
- `PULSEGRID_API_BASE`：Worker 根地址，例如 `https://pulsegrid-api.<your-subdomain>.workers.dev`，不要加 `/api`。
- `PULSEGRID_HMAC_SECRET`：Worker 上配置的 `INGEST_HMAC_SECRET`。

提交并推送工作流后，在 **Actions → PulseGrid crawler → Run workflow** 手动运行。运行详情的 `Run one crawl and ingest` 步骤成功结束即表示本轮爬取及推送成功；HTTP 401/403/500 等响应会使该步骤失败并标红。

如果遗失 HMAC 密钥，生成新的随机值并分别更新 Worker 与 GitHub Secret（替换 `NEW_SECRET`）：
```powershell
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$secretBytes = New-Object byte[] 48
$rng.GetBytes($secretBytes)
$NEW_SECRET = [Convert]::ToBase64String($secretBytes)
$rng.Dispose()
$NEW_SECRET | corepack pnpm --filter @pulsegrid/edge-api exec wrangler secret put INGEST_HMAC_SECRET --env production
# 再将同一个 $NEW_SECRET 粘贴到 GitHub Repository Secret PULSEGRID_HMAC_SECRET
```
更新 Worker Secret 后重新部署生产 Worker：
```powershell
corepack pnpm --filter @pulsegrid/edge-api exec wrangler deploy --env production
```

若只更新了生产 `CORS_ORIGINS`，重新部署命令同上。

### 3.6 可选 Workers Paid 增强能力开关

在 [apps/edge-api/wrangler.toml](apps/edge-api/wrangler.toml) 中均预留了标准化开关与绑定块，无需改业务代码即可升级：
- `FEATURE_WORKERS_AI = "true"` + 取消注释 `[ai]`：高危告警调用边缘 `@cf/meta/llama-3.1-8b-instruct` 生成一句话舆情研判（额度耗尽或超时自动无缝回退本地规则摘要）。
- `FEATURE_DURABLE_OBJECTS = "true"`：跨全球边缘节点统一 SSE / WebSocket 扇出。
- `FEATURE_QUEUES = "true"`：入库后处理异步队列化。

---

## 4. 压测与课程报告素材一键生成

在 `dev:api`（或线上 Worker）运行期间：

```powershell
# 1. 运行自动化压测与单万条 ETL 基准测试
.\services\crawler-etl\.venv\Scripts\python scripts/benchmark/load_test.py --api-base http://127.0.0.1:8787
# 产出：
#   - docs/BENCHMARK_REPORT.md
#   - scripts/benchmark/out/benchmark_report.{md,json}

# 2. 一键导出前 100 条结构化+非结构化关联样本与全量数据集统计报告
.\services\crawler-etl\.venv\Scripts\python scripts/export/export_deliverables.py --api-base http://127.0.0.1:8787
# 产出：
#   - scripts/export/out/sample_top100.csv   (Excel UTF-8 BOM)
#   - scripts/export/out/sample_top100.md    (含 R2 直链与真实正文摘录)
#   - scripts/export/out/sample_top100.json
#   - scripts/export/out/dataset.parquet     (ZSTD 压缩全量结构化语料)
#   - scripts/export/out/dataset_report.{md,json} & docs/DATASET_REPORT.md
```
> 同样可在前端 **`/ops`（系统运维）** 页面或按 **`Cmd/Ctrl + K`** 直接一键点击下载上述全部文件。

---

## 5. 答辩现场 5 分钟高光演示剧本

1. **视觉美学与零延迟重排（`/` 实时监测，60s）**：
   - 展示 Swiss Neo-Flat 印刷白与黑曜石暗色主题 View Transition 丝滑切换（点击右上角太阳/月亮图标）。
   - 切换排序分段控件（`按热度 ⇄ 按增幅 ⇄ 负面优先`），展示弹簧物理滑块与榜单 **FLIP 平滑位移动画**。
2. **渐进式披露与 R2 混合数据湖溯源（Inspector 抽屉，60s）**：
   - 点击任意带 `R2 正文` 标记的热点行，右侧平滑滑出 **Inspector 精查抽屉**（列表滚动位置丝毫未变）。
   - 依次切换 `态势概览`（时序曲线 + TF-IDF 实体标签 + WebP 配图）→ `跨平台`（同簇多源报道下钻）→ `R2 原文`（长文语料与评论抽样）→ `原始 JSON`（R2 `.json.gz` 在线解压报文）。
3. **跨平台共振可视化与全局命令面板（`/trends` & `Cmd+K`，60s）**：
   - 进入 `/trends`，悬停 9 平台趋势图图例聚光单平台曲线，点击顶部红色异常圆点直接弹出对应告警抽屉；切换下方 **共振矩阵热力图 ⇄ 力导向聚类拓扑图**。
   - 按下 `Ctrl/Cmd + K` 呼出命令面板，输入「人工智能」演示 D1 FTS5 毫秒级全文检索。
4. **现场触发异常告警与免刷新 SSE 胶囊合入（`/alerts` & `[模拟演练模式]`，90s）**：
   - 点击右上角 `Token 解锁` → `填入本地调试 Token` → `验证解锁` → 点击 `立即触发演练告警`（或后台运行 `pulsegrid-etl run --sources weibo,baidu -n 120`）。
   - 展示系统即时通过 SSE 广播、页面浮现醒目 `[模拟演练模式]` 斜纹隔离横幅与顶部非侵入更新胶囊；演示完毕点击 `一键清除` 恢复纯净真实状态。
5. **系统运维与论文素材一键导出（`/ops`，30s）**：
   - 展示 9/9 数据源 `closed` 熔断器健康卡片、`crawl_runs` 审计表，并现场点击下载 `CSV / Markdown` Top 100 样本与全量统计说明报告。

---

## 6. 课程大作业打包提交规范

打包提交前确认保留与排除以下路径（已与 [.gitignore](.gitignore) 严格对齐）：

- **必须包含的核心交付物**：
  - 全部源码：`apps/`、`services/crawler-etl/`（排除 `.venv` 与 `data/state`）、`packages/`、`scripts/`
  - 架构、设计、压测与数据集统计四大文档：`README.md`、`DEPLOYMENT.md`、`docs/ARCHITECTURE.md`、`docs/DESIGN_SYSTEM.md`、`docs/BENCHMARK_REPORT.md`、`docs/DATASET_REPORT.md`
  - 导出的样本附件：`scripts/export/out/sample_top100.{csv,md,json}`、`scripts/export/out/dataset_report.{md,json}`、`scripts/benchmark/out/benchmark_report.{md,json}`
- **打包时应排除的本地临时目录**：
  - `node_modules/`、`apps/web/.svelte-kit/`、`apps/web/build/`、`apps/edge-api/.wrangler/`、`services/crawler-etl/.venv/`、`services/crawler-etl/data/state/`、`.env`、`apps/edge-api/.dev.vars`。
