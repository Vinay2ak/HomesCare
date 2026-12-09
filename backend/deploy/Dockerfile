# Whole backend in one container, for single-service free hosting (Render free).
# Build from backend/: docker build -f deploy/Dockerfile .
FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.10 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never \
    PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
RUN apt-get update && apt-get install -y --no-install-recommends nginx-light curl \
    && rm -rf /var/lib/apt/lists/*
COPY shared /srv/shared
COPY services /srv/services
RUN for s in core-api escrow-service ai-media-service; do \
      cd /srv/services/$s && UV_PROJECT_ENVIRONMENT=/opt/$s uv sync --frozen --no-dev || exit 1; \
    done
COPY gateway/nginx.conf /srv/gateway/nginx.conf.base
COPY deploy/start.sh /srv/start.sh
RUN chmod +x /srv/start.sh
ENV PORT=8000 MALLOC_ARENA_MAX=2
CMD ["/srv/start.sh"]
