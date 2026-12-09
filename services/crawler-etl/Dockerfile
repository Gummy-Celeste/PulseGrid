# ═══════════════════════════════════════════════════════════════════════════
# PulseGrid · services/crawler-etl — Dockerfile
# 兼容本机 Docker Compose、云服务器独立部署及 Cloudflare Containers
# ═══════════════════════════════════════════════════════════════════════════
FROM python:3.12-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /build
COPY pyproject.toml README.md ./
COPY src ./src

RUN python -m venv /opt/venv \
    && /opt/venv/bin/pip install --upgrade pip \
    && /opt/venv/bin/pip install .

# ── Runtime Stage ──────────────────────────────────────────────────────────
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    CRAWL_STATE_DIR="/data/state"

RUN groupadd --gid 10001 pulsegrid \
    && useradd --uid 10001 --gid pulsegrid --create-home --shell /bin/bash pulsegrid \
    && mkdir -p /data/state \
    && chown -R pulsegrid:pulsegrid /data

WORKDIR /app
COPY --from=builder /opt/venv /opt/venv
COPY src ./src

USER pulsegrid
VOLUME ["/data"]

# 默认以守护进程运行：首次自动拉齐 ≥5,200 条真实混合数据，随后每 10 分钟增量巡检
ENTRYPOINT ["pulsegrid-etl"]
CMD ["daemon", "--interval", "600", "--initial-target", "5200", "--incremental-target", "900"]
