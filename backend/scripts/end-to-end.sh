#!/usr/bin/env bash
# The whole lifecycle with curl: each step after "fund" happens through events.
# Run from backend/ after the migrations: bash scripts/end-to-end.sh
set -euo pipefail

CORE=http://localhost:8000/api/core
ESCROW=http://localhost:8000/api/escrow
AI=http://localhost:8000/api/ai
WORKER_ID=00000000-0000-0000-0000-000000000002
DOCKER=$(command -v docker.exe || command -v docker)
RUN=$(date +%s) # Makes the idempotency keys and the job title unique to this run.
TITLE="AC not cooling $RUN"
BODY=$(mktemp)
trap 'rm -f "$BODY"' EXIT

mapfile -t TOKENS < <("$DOCKER" compose run --rm core-api python -m app.seed 2>/dev/null | tr -d '\r' | grep '^eyJ')
OWNER=${TOKENS[0]} WORKER=${TOKENS[1]}

# call EXPECTED_STATUS LABEL METHOD URL TOKEN [IDEMPOTENCY_KEY] [JSON]
call() {
    local args=(-sS -o "$BODY" -w '%{http_code}' -X "$3" "$4" -H "Authorization: Bearer $5")
    [[ -n ${6:-} ]] && args+=(-H "Idempotency-Key: $6")
    [[ -n ${7:-} ]] && args+=(-H 'Content-Type: application/json' -d "$7")
    local status
    status=$(curl "${args[@]}")
    [[ $status == "$1" ]] || { echo "FAIL $2: expected $1, got $status: $(cat "$BODY")"; exit 1; }
    echo "ok   $status  $2"
}
field() { grep -o "\"$1\":\"[^\"]*\"" "$BODY" | head -1 | cut -d'"' -f4; }
# wait_for LABEL URL TOKEN PATTERN...: poll until one response holds every pattern
wait_for() {
    local label=$1 url=$2 token=$3 pattern found
    shift 3
    for _ in $(seq 60); do
        curl -sS -o "$BODY" "$url" -H "Authorization: Bearer $token"
        found=yes
        for pattern in "$@"; do grep -q "$pattern" "$BODY" || found=; done
        [[ -n $found ]] && { echo "ok   auto $label"; return; }
        sleep 0.5
    done
    echo "FAIL $label: not seen within 30 s: $(cat "$BODY")"
    exit 1
}
# message LABEL TEMPLATE TOKEN: wait for this run's message, print it and set PAYLOAD
message() {
    wait_for "$1" "$AI/notifications?template_name=$2&limit=100" "$3" "$TITLE\"[^}]*},\"status\":\"SENT\""
    PAYLOAD=$(grep -o '"payload_json":{[^}]*}' "$BODY" | grep -F "$TITLE\"")
    echo "          $PAYLOAD"
}

echo "== 1. Book and fund"
call 201 "create home" POST "$CORE/homes" "$OWNER" "" '{"nickname":"Nest","address_line":"12 Lane","city":"Pune"}'
HOME_ID=$(field id)
call 201 "add an AC that needs repair" POST "$CORE/homes/$HOME_ID/assets" "$OWNER" "" '{"category":"AC","brand":"Voltas","health_status":"NEEDS_REPAIR"}'
ASSET_ID=$(field id)
call 201 "create job" POST "$CORE/jobs" "$OWNER" "" "{\"home_id\":\"$HOME_ID\",\"asset_id\":\"$ASSET_ID\",\"job_source\":\"PLATFORM_BOOKED\",\"category\":\"AC\",\"title\":\"$TITLE\",\"description\":\"Warm air\",\"estimated_min_inr\":500,\"estimated_max_inr\":2000}"
JOB=$(field id)
call 200 "assign worker" PATCH "$CORE/jobs/$JOB/assign" "$OWNER" "" "{\"worker_id\":\"$WORKER_ID\"}"
call 201 "create escrow" POST "$ESCROW/escrow" "$OWNER" "create-$RUN" "{\"job_id\":\"$JOB\",\"gross_amount_paise\":150000}"
ESCROW_ID=$(field id)
call 200 "fund escrow" POST "$ESCROW/escrow/$ESCROW_ID/fund" "$OWNER" "fund-$RUN"
message "worker gets the proof link" worker_proof_link "$WORKER"
LINK=worker-link/$(grep -o '/w/[A-Za-z0-9_-]*' <<<"$PAYLOAD" | cut -d/ -f3)

echo "== 2. The worker uses the link from that message"
call 201 "submit proof" POST "$CORE/$LINK/submit-proof" "" "" '{"before_photo_keys":["a/b.jpg"],"after_photo_keys":["a/c.jpg"],"final_amount_inr":1500}'
wait_for "escrow is PROOF_LOCKED" "$ESCROW/escrow/job/$JOB" "$OWNER" '"status":"PROOF_LOCKED"'

echo "== 3. The homeowner releases the money"
call 200 "release escrow" POST "$ESCROW/escrow/$ESCROW_ID/release" "$OWNER" "release-$RUN"
wait_for "job is COMPLETED with a 60-day warranty" "$CORE/jobs/$JOB" "$OWNER" '"status":"COMPLETED"' '"duration_days":60'
CODE=$(field certificate_code)
echo "          $CODE"
wait_for "AC is HEALTHY and the home scores 100" "$CORE/homes/$HOME_ID" "$OWNER" '"health_status":"HEALTHY"' '"home_health_score":100'
message "homeowner gets the warranty certificate" warranty_certificate "$OWNER"
grep -q "$CODE" <<<"$PAYLOAD" || { echo "FAIL: the message has another certificate code"; exit 1; }
message "worker gets the payout receipt" worker_payout_receipt "$WORKER"

echo "== 4. The same release event, delivered again"
EVENT=$("$DOCKER" compose exec -T redis redis-cli --raw XREVRANGE escrow.events + - COUNT 10 | tr -d '\r' | grep "$JOB" | grep -m1 '"escrow.released"')
"$DOCKER" compose exec -T redis redis-cli -x XADD escrow.events '*' event_type escrow.released data <<<"$EVENT" >/dev/null
sleep 3
call 200 "read warranties" GET "$CORE/homes/$HOME_ID/warranties" "$OWNER"
[[ $(grep -o '"certificate_code"' "$BODY" | wc -l) -eq 1 ]] || { echo "FAIL: duplicate warranty"; exit 1; }
call 200 "read messages" GET "$AI/notifications?template_name=warranty_certificate&limit=100" "$OWNER"
[[ $(grep -o "$CODE" "$BODY" | wc -l) -eq 1 ]] || { echo "FAIL: duplicate message"; exit 1; }
echo "ok        still one warranty and one message"
echo "All checks passed"
