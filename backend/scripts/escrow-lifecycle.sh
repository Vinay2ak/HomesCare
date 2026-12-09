#!/usr/bin/env bash
# Runs the escrow lifecycle with curl against the local stack, through the gateway.
# Run from backend/ after the migrations: bash scripts/escrow-lifecycle.sh
set -euo pipefail

CORE=http://localhost:8000/api/core
ESCROW=http://localhost:8000/api/escrow
WORKER_ID=00000000-0000-0000-0000-000000000002
DOCKER=$(command -v docker.exe || command -v docker)
RUN=$(date +%s) # Makes the idempotency keys unique to this run.
BODY=$(mktemp)
trap 'rm -f "$BODY"' EXIT

mapfile -t TOKENS < <("$DOCKER" compose run --rm core-api python -m app.seed 2>/dev/null | tr -d '\r' | grep '^eyJ')
OWNER=${TOKENS[0]} WORKER=${TOKENS[1]} ADMIN=${TOKENS[2]}

# call EXPECTED_STATUS LABEL METHOD URL TOKEN [IDEMPOTENCY_KEY] [JSON]
call() {
    local args=(-sS -o "$BODY" -w '%{http_code}' -X "$3" "$4" -H "Authorization: Bearer $5")
    [[ -n ${6:-} ]] && args+=(-H "Idempotency-Key: $6")
    [[ -n ${7:-} ]] && args+=(-H 'Content-Type: application/json' -d "$7")
    local status
    status=$(curl "${args[@]}")
    if [[ $status != "$1" ]]; then
        echo "FAIL $2: expected $1, got $status: $(cat "$BODY")"
        exit 1
    fi
    echo "ok   $status  $2"
}
field() { grep -o "\"$1\":\"[^\"]*\"" "$BODY" | head -1 | cut -d'"' -f4; }
expect() { grep -q "$1" "$BODY" || { echo "FAIL: response lacks $1: $(cat "$BODY")"; exit 1; }; }

# new_escrow NAME: an assigned platform job with a Rs 1,500 escrow. Sets JOB, LINK and ID.
new_escrow() {
    call 201 "create home" POST "$CORE/homes" "$OWNER" "" '{"nickname":"Nest","address_line":"12 Lane","city":"Pune"}'
    local home
    home=$(field id)
    call 201 "create job" POST "$CORE/jobs" "$OWNER" "" "{\"home_id\":\"$home\",\"job_source\":\"PLATFORM_BOOKED\",\"category\":\"AC\",\"title\":\"AC not cooling\",\"description\":\"Warm air\",\"estimated_min_inr\":500,\"estimated_max_inr\":2000}"
    JOB=$(field id) LINK=$(field worker_magic_token)
    call 200 "assign worker" PATCH "$CORE/jobs/$JOB/assign" "$OWNER" "" "{\"worker_id\":\"$WORKER_ID\"}"
    call 201 "create escrow" POST "$ESCROW/escrow" "$OWNER" "create-$1-$RUN" "{\"job_id\":\"$JOB\",\"gross_amount_paise\":150000}"
    ID=$(field id)
    expect '"worker_payout_paise":120000'
}
submit_proof() {
    call 201 "worker submits proof" POST "$CORE/worker-link/$LINK/submit-proof" "" "" '{"before_photo_keys":["a/b.jpg"],"after_photo_keys":["a/c.jpg"],"final_amount_inr":1500}'
}

echo "== 1. Release, invalid transitions and idempotent replay"
new_escrow release
call 409 "release before funding is rejected" POST "$ESCROW/escrow/$ID/release" "$OWNER" "early-$RUN"
expect INVALID_STATE_TRANSITION
call 200 "fund" POST "$ESCROW/escrow/$ID/fund" "$OWNER" "fund-$RUN"
FIRST=$(cat "$BODY")
call 200 "fund replayed with the same key" POST "$ESCROW/escrow/$ID/fund" "$OWNER" "fund-$RUN"
[[ $(cat "$BODY") == "$FIRST" ]] || { echo "FAIL: the replay differs"; exit 1; }
call 409 "fund again with a new key is rejected" POST "$ESCROW/escrow/$ID/fund" "$OWNER" "fund2-$RUN"
call 409 "lock before proof is rejected" POST "$ESCROW/escrow/$ID/lock-proof" "$WORKER" "lock-$RUN"
submit_proof
call 200 "proof locked the escrow" GET "$ESCROW/escrow/job/$JOB" "$OWNER"
expect '"status":"PROOF_LOCKED"'
call 200 "homeowner releases" POST "$ESCROW/escrow/$ID/release" "$OWNER" "release-$RUN"
call 200 "read ledger" GET "$ESCROW/escrow/job/$JOB" "$OWNER"
ROWS=$(grep -o '"event_type"' "$BODY" | wc -l)
[[ $ROWS -eq 4 ]] || { echo "FAIL: expected 4 ledger rows, got $ROWS"; exit 1; }
echo "ok        4 ledger rows, none duplicated"

echo "== 2. Dispute and refund"
new_escrow refund
call 200 "fund" POST "$ESCROW/escrow/$ID/fund" "$OWNER" "fund-$RUN"
call 201 "homeowner disputes" POST "$ESCROW/escrow/$ID/dispute" "$OWNER" "dispute-$RUN" '{"reason":"Still warm","evidence_keys":["a/d.jpg"]}'
DISPUTE=$(field id)
call 409 "release during a dispute is rejected" POST "$ESCROW/escrow/$ID/release" "$OWNER" "release-$RUN"
RESOLVE='{"outcome":"REFUNDED","resolution_notes":"Photos show no repair"}'
call 403 "homeowner cannot resolve" POST "$ESCROW/disputes/$DISPUTE/resolve" "$OWNER" "resolve-$RUN" "$RESOLVE"
call 200 "admin refunds" POST "$ESCROW/disputes/$DISPUTE/resolve" "$ADMIN" "resolve-$RUN" "$RESOLVE"

echo "== 3. Release by approving the job in core-api"
new_escrow approve
call 200 "fund" POST "$ESCROW/escrow/$ID/fund" "$OWNER" "fund-$RUN"
submit_proof
call 200 "homeowner approves job" POST "$CORE/jobs/$JOB/approve" "$OWNER"
expect '"escrow_release_requested":true'
call 200 "escrow is released" GET "$ESCROW/escrow/job/$JOB" "$OWNER"
expect '"status":"RELEASED"'

echo "== Events on the escrow.events stream, newest first"
sleep 1
"$DOCKER" compose exec -T redis redis-cli XREVRANGE escrow.events + - COUNT 6 | grep -o '^escrow\.[a-z]*'
echo "All checks passed"
