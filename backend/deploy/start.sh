#!/bin/bash
# Starts migrations, the three APIs (two with their worker) and nginx. If any process
# exits, the container exits so the host restarts it.
set -e
export ESCROW_SERVICE_URL=http://127.0.0.1:8002 CORE_API_URL=http://127.0.0.1:8001

# nginx: localhost upstreams, host-provided port, production web origin for CORS. Render is
# behind Cloudflare, which always replaces this header, so a client can't make one up.
sed -e 's/map "" $client_ip {/map $http_cf_connecting_ip $client_ip {\n        "" $remote_addr;/' \
    -e 's/        default $remote_addr;/        default $http_cf_connecting_ip;/' \
    -e '/resolver 127.0.0.11/d' \
    -e 's/server core-api:8001 resolve;/server 127.0.0.1:8001;/' \
    -e 's/server escrow-service:8002 resolve;/server 127.0.0.1:8002;/' \
    -e 's/server ai-media-service:8003 resolve;/server 127.0.0.1:8003;/' \
    -e "s/listen 8000;/listen ${PORT};/" \
    -e "s#\"http://localhost:3000\"  \$http_origin;#\"http://localhost:3000\"  \$http_origin;\n        \"${CORS_ORIGIN:-https://invalid.example}\"  \$http_origin;#" \
    -e 's#/var/run/nginx.pid#/tmp/nginx.pid#' -e 's/worker_processes auto;/worker_processes 1;/' \
    /srv/gateway/nginx.conf.base > /tmp/nginx.conf
nginx -t -c /tmp/nginx.conf

run() { # short-name dir port url-var
  ( cd /srv/services/$2 && DATABASE_URL=$(eval echo \$$4) exec /opt/$2/bin/python /srv/run_service.py $1 $3 ) &
}

for s in core-api:CORE_DATABASE_URL escrow-service:ESCROW_DATABASE_URL ai-media-service:AI_DATABASE_URL; do
  dir=${s%%:*}; var=${s#*:}
  ( cd /srv/services/$dir && DATABASE_URL=$(eval echo \$$var) /opt/$dir/bin/alembic upgrade head )
done

run core core-api 8001 CORE_DATABASE_URL
run escrow escrow-service 8002 ESCROW_DATABASE_URL
run ai ai-media-service 8003 AI_DATABASE_URL
nginx -c /tmp/nginx.conf -g 'daemon off;' &

# The host asks nicely first: let running requests and jobs finish.
trap 'kill $(jobs -p) 2>/dev/null; wait; exit 0' TERM INT

wait -n || true
echo "a process exited; stopping container" >&2
exit 1
