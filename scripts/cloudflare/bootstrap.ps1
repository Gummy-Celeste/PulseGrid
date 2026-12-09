<#
.SYNOPSIS
  PulseGrid Cloudflare 公有云资源一键初始化脚本（Free Tier 兼容）

.DESCRIPTION
  1. 检查 wrangler 登录态
  2. 幂等创建 Cloudflare D1 数据库 (pulsegrid)、R2 存储桶 (pulsegrid-lake)、KV 命名空间 (CACHE)
  3. 自动将真实 database_id 与 kv namespace id 回填至 apps/edge-api/wrangler.toml 的 [env.production]
  4. 执行远端 D1 SQL Migrations (0001_init.sql, 0002_seed_sources.sql)
  5. 引导或自动写入 INGEST_HMAC_SECRET 与 ADMIN_API_TOKEN 机密
#>

param(
  [switch]$ApplySecrets,
  [string]$HmacSecret = "",
  [string]$AdminToken = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$EdgeDir  = Join-Path $RepoRoot "apps\edge-api"
$TomlPath = Join-Path $EdgeDir "wrangler.toml"

Push-Location $EdgeDir
try {
  Write-Host "── [1/5] 检查 Cloudflare Wrangler 登录状态..." -ForegroundColor Cyan
  pnpm exec wrangler whoami | Out-Host

  Write-Host "── [2/5] 创建或复用 D1 数据库: pulsegrid..." -ForegroundColor Cyan
  $d1ListJson = pnpm exec wrangler d1 list --json | ConvertFrom-Json
  $d1 = $d1ListJson | Where-Object { $_.name -eq "pulsegrid" } | Select-Object -First 1
  if (-not $d1) {
    pnpm exec wrangler d1 create pulsegrid | Out-Host
    $d1ListJson = pnpm exec wrangler d1 list --json | ConvertFrom-Json
    $d1 = $d1ListJson | Where-Object { $_.name -eq "pulsegrid" } | Select-Object -First 1
  }
  $d1Id = $d1.uuid
  Write-Host "   ✓ D1 database_id = $d1Id" -ForegroundColor Green

  Write-Host "── [3/5] 创建或复用 R2 Bucket: pulsegrid-lake..." -ForegroundColor Cyan
  $r2Out = pnpm exec wrangler r2 bucket list 2>&1 | Out-String
  if ($r2Out -notmatch "pulsegrid-lake") {
    pnpm exec wrangler r2 bucket create pulsegrid-lake | Out-Host
  }
  Write-Host "   ✓ R2 bucket = pulsegrid-lake" -ForegroundColor Green

  Write-Host "── [4/5] 创建或复用 KV Namespace: pulsegrid-cache..." -ForegroundColor Cyan
  $kvListJson = pnpm exec wrangler kv namespace list | ConvertFrom-Json
  $kv = $kvListJson | Where-Object { $_.title -match "pulsegrid" -or $_.title -match "CACHE" } | Select-Object -First 1
  if (-not $kv) {
    pnpm exec wrangler kv namespace create CACHE --env production | Out-Host
    $kvListJson = pnpm exec wrangler kv namespace list | ConvertFrom-Json
    $kv = $kvListJson | Where-Object { $_.title -match "pulsegrid" -or $_.title -match "CACHE" } | Select-Object -First 1
  }
  $kvId = $kv.id
  Write-Host "   ✓ KV namespace id = $kvId" -ForegroundColor Green

  $toml = Get-Content $TomlPath -Raw
  if ($d1Id) { $toml = $toml.Replace("REPLACE_WITH_REAL_D1_ID", $d1Id) }
  if ($kvId) { $toml = $toml.Replace("REPLACE_WITH_REAL_KV_ID", $kvId) }
  Set-Content -Path $TomlPath -Value $toml -Encoding UTF8
  Write-Host "   ✓ 已回填 wrangler.toml ([env.production])" -ForegroundColor Green

  Write-Host "── [5/5] 应用远端 D1 数据库迁移..." -ForegroundColor Cyan
  pnpm exec wrangler d1 migrations apply pulsegrid --remote --env production | Out-Host

  if ($ApplySecrets) {
    if (-not $HmacSecret) { $HmacSecret = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N") }
    if (-not $AdminToken) { $AdminToken = "pg_adm_" + [guid]::NewGuid().ToString("N") }
    $HmacSecret | pnpm exec wrangler secret put INGEST_HMAC_SECRET --env production
    $AdminToken | pnpm exec wrangler secret put ADMIN_API_TOKEN --env production
    Write-Host "   ✓ Secrets 已注入 production 环境" -ForegroundColor Green
  } else {
    Write-Host "`n提示：请执行以下命令配置生产环境机密：" -ForegroundColor Yellow
    Write-Host "  pnpm --filter @pulsegrid/edge-api exec wrangler secret put INGEST_HMAC_SECRET --env production"
    Write-Host "  pnpm --filter @pulsegrid/edge-api exec wrangler secret put ADMIN_API_TOKEN --env production"
  }
} finally {
  Pop-Location
}
