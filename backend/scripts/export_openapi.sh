#!/usr/bin/env bash
# Saves each service's OpenAPI schema, read through the gateway, to docs/openapi/.
# Needs the stack to be running: bash scripts/export_openapi.sh [gateway-url]
set -euo pipefail

GATEWAY=${1:-http://localhost:8000}
OUT=$(cd "$(dirname "$0")/.." && pwd)/docs/openapi
mkdir -p "$OUT"

for service in core escrow ai; do
    # Through a temporary file, so a failure leaves the last good schema alone.
    curl -fsS "$GATEWAY/api/$service/openapi.json" -o "$OUT/$service.json.tmp"
    grep -q '"openapi"' "$OUT/$service.json.tmp"
    mv "$OUT/$service.json.tmp" "$OUT/$service.json"
    echo "docs/openapi/$service.json"
done
