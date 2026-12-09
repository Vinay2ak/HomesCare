#!/bin/bash
# Starts migrations, the three APIs, both workers and nginx. If any process
# exits, the container exits so the host restarts it.
set -e
export ESCROW_SERVICE_URL=http://127.0.0.1:8002 CORE_API_URL=http://127.0.0.1:8001

# nginx: localhost upstreams, host-provided port, production web origin for CORS.
sed -e '/resolver 127.0.0.11/d' \
    -e 's/server core-api:8001 resolve;/server 127.0.0.1:8001;/' \
    -e 's/server escrow-service:8002 resolve;/server 127.0.0.1:8002;/' \
    -e 's/server ai-media-service:8003 resolve;/server 127.0.0.1:8003;/' \
    -e "s/listen 8000;/listen ${PORT};/" \
    -e "s#\"http://localhost:3000\"  \$http_origin;#\"http://localhost:3000\"  \$http_origin;\n        \"${CORS_ORIGIN:-https://invalid.example}\"  \$http_origin;#" \
    -e 's#/var/run/nginx.pid#/tmp/nginx.pid#' -e 's/worker_processes auto;/worker_processes 1;/' \
    /srv/gateway/nginx.conf.base > /tmp/nginx.conf
nginx -t -c /tmp/nginx.conf

run() { # name venv dir url-var -- command
  name=$1; venv=$2; dir=$3; url=$4; shift 4
  ( cd /srv/services/$dir && DATABASE_URL=$(eval echo \$$url) exec /opt/$venv/bin/"$@" ) &
}

for s in core-api:CORE_DATABASE_URL escrow-service:ESCROW_DATABASE_URL ai-media-service:AI_DATABASE_URL; do
  dir=${s%%:*}; var=${s#*:}
  ( cd /srv/services/$dir && DATABASE_URL=$(eval echo \$$var) /opt/$dir/bin/alembic upgrade head )
done

run core core-api core-api CORE_DATABASE_URL uvicorn app.main:app --host 127.0.0.1 --port 8001 --root-path /api/core --no-access-log --forwarded-allow-ips '*'
run escrow escrow-service escrow-service ESCROW_DATABASE_URL uvicorn app.main:app --host 127.0.0.1 --port 8002 --root-path /api/escrow --no-access-log --forwarded-allow-ips '*'
run ai ai-media-service ai-media-service AI_DATABASE_URL uvicorn app.main:app --host 127.0.0.1 --port 8003 --root-path /api/ai --no-access-log --forwarded-allow-ips '*'
run core-worker core-api core-api CORE_DATABASE_URL python -m app.workers.event_consumer
run ai-worker ai-media-service ai-media-service AI_DATABASE_URL python -m app.workers.arq_worker
nginx -c /tmp/nginx.conf -g 'daemon off;' &

wait -n 2>/dev/null || wait
echo "a process exited; stopping container" >&2
exit 1
