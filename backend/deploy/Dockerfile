# Whole backend in one container, for single-service free hosting (Render free).
# Build from backend/: docker build -f deploy/Dockerfile .
FROM python:3.12-slim AS builder
COPY --from=ghcr.io/astral-sh/uv:0.10 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
COPY shared /srv/shared
COPY services /srv/services
RUN for s in core-api escrow-service ai-media-service; do \
      cd /srv/services/$s && UV_PROJECT_ENVIRONMENT=/opt/$s uv sync --frozen --no-dev || exit 1; \
    done

FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
# The upgrade brings security fixes that are newer than the base image.
RUN apt-get update && apt-get upgrade -y \
    && apt-get install -y --no-install-recommends nginx-light curl ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --no-create-home app \
    && chown -R app /var/lib/nginx /var/log/nginx
COPY --from=builder /opt /opt
COPY --from=builder /srv /srv
COPY gateway/nginx.conf /srv/gateway/nginx.conf.base
COPY deploy/run_service.py /srv/run_service.py
COPY --chmod=755 deploy/start.sh /srv/start.sh
USER app
ENV PORT=8000 MALLOC_ARENA_MAX=2
CMD ["/srv/start.sh"]
