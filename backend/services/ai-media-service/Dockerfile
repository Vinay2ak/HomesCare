# Build from backend/: docker build -f services/ai-media-service/Dockerfile .
# FFmpeg checks the clips that technicians send.
FROM python:3.12-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

FROM base AS builder
COPY --from=ghcr.io/astral-sh/uv:0.10 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/opt/venv
WORKDIR /srv/services/ai-media-service
# Third-party dependencies first, so source edits do not invalidate this layer.
COPY services/ai-media-service/pyproject.toml services/ai-media-service/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-package homecare-shared
COPY shared /srv/shared
RUN uv sync --frozen --no-dev
COPY services/ai-media-service ./

FROM builder AS test
RUN uv sync --frozen
ENV PATH=/opt/venv/bin:$PATH
CMD ["pytest", "-q", "-p", "no:cacheprovider"]

FROM base AS runtime
ENV PATH=/opt/venv/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1
RUN useradd --system --uid 10001 --no-create-home app
COPY --from=builder /opt/venv /opt/venv
COPY --from=builder /srv /srv
WORKDIR /srv/services/ai-media-service
USER app
EXPOSE 8003
# Only the gateway can reach this port, so its forwarded headers are trusted.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8003", "--root-path", "/api/ai", "--no-access-log", "--forwarded-allow-ips", "*"]
