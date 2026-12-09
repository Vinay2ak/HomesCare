#!/usr/bin/env bash
# Uploads a photo through a presigned URL, then calls each AI endpoint, with curl.
# Run from backend/ after the migrations: bash scripts/media-ai.sh [photo.jpg]
# The answers are canned unless GEMINI_API_KEY is set in .env.
set -euo pipefail

CORE=http://localhost:8000/api/core
AI=http://localhost:8000/api/ai
DOCKER=$(command -v docker.exe || command -v docker)
DIR=$(mktemp -d)
trap 'rm -rf "$DIR"' EXIT
BODY=$DIR/body PHOTO=${1:-}

if [[ -z $PHOTO ]]; then
    PHOTO=$DIR/photo.jpg
    "$DOCKER" compose exec -T ai-media-service python -c \
        "import sys; from PIL import Image; Image.new('RGB', (1200, 900), 'gray').save(sys.stdout.buffer, 'JPEG')" >"$PHOTO"
fi
SIZE=$(wc -c <"$PHOTO" | tr -d ' ')
TOKEN=$("$DOCKER" compose run --rm core-api python -m app.seed 2>/dev/null | tr -d '\r' | grep -m1 '^eyJ')

check() { # check EXPECTED_STATUS ACTUAL_STATUS LABEL
    [[ $1 == "$2" ]] || { echo "FAIL $3: expected $1, got $2: $(cat "$BODY")"; exit 1; }
    echo "ok   $2  $3"
}
post() { # post EXPECTED_STATUS LABEL URL JSON
    check "$1" "$(curl -sS -o "$BODY" -w '%{http_code}' -X POST "$3" \
        -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "$4")" "$2"
}
put() { # put EXPECTED_STATUS LABEL FILE CONTENT_TYPE
    check "$1" "$(curl -sS -o "$BODY" -w '%{http_code}' -X PUT "$URL" \
        -H "Content-Type: $4" --data-binary "@$3")" "$2"
}
field() { grep -o "\"$1\":\"[^\"]*\"" "$BODY" | head -1 | cut -d'"' -f4; }
presign() { # presign PURPOSE: sets URL and KEY
    post 201 "presign $1 upload" "$AI/media/presign-upload" \
        "{\"purpose\":\"$1\",\"content_type\":\"image/jpeg\",\"size_bytes\":$SIZE}"
    URL=$(field upload_url) KEY=$(field object_key)
}

echo "== 1. Presigned upload and download"
post 422 "SVG is rejected" "$AI/media/presign-upload" '{"purpose":"DIAGNOSIS","content_type":"image/svg+xml","size_bytes":10}'
post 422 "16 MB is rejected" "$AI/media/presign-upload" '{"purpose":"DIAGNOSIS","content_type":"image/jpeg","size_bytes":16777216}'
presign DIAGNOSIS
{ cat "$PHOTO"; echo extra; } >"$DIR/bigger"
put 403 "storage rejects a different size" "$DIR/bigger" image/jpeg
put 403 "storage rejects a different type" "$PHOTO" text/html
put 200 "upload to storage" "$PHOTO" image/jpeg
PHOTO_KEY=$KEY
post 200 "presign download" "$AI/media/presign-download" "{\"object_keys\":[\"$KEY\"]}"
check 200 "$(curl -sS -o "$DIR/copy" -w '%{http_code}' "$(field download_url)")" "download"
cmp "$PHOTO" "$DIR/copy" && echo "ok        the downloaded file is identical"

echo "== 2. Diagnosis"
post 201 "create home" "$CORE/homes" '{"nickname":"Nest","address_line":"12 Lane","city":"Pune"}'
HOME_ID=$(field id)
post 201 "diagnose" "$AI/ai/diagnose" "{\"home_id\":\"$HOME_ID\",\"category\":\"AC\",\"description\":\"AC runs but the room does not cool\",\"photo_keys\":[\"$PHOTO_KEY\"]}"
cat "$BODY"; echo
echo "Answered by: $(field model_used)"
DIAGNOSIS=$(field diagnosis_id)
check 200 "$(curl -sS -o "$BODY" -w '%{http_code}' "$AI/ai/diagnoses/$DIAGNOSIS" -H "Authorization: Bearer $TOKEN")" "read the saved diagnosis"

echo "== 3. Invoice and appliance label"
for pair in INVOICE:extract-invoice ASSET_LABEL:extract-asset-label; do
    presign "${pair%%:*}"
    put 200 "upload to storage" "$PHOTO" image/jpeg
    post 200 "${pair#*:}" "$AI/ai/${pair#*:}" "{\"object_key\":\"$KEY\"}"
    cat "$BODY"; echo
done
echo "All checks passed"
