# HomeCare OS backend

Digital home passport, AI repair triage and proof-of-work escrow.

| Part | Path through the gateway | Does |
|---|---|---|
| `core-api` | `/api/core` | Login, homes, assets, jobs, proof, warranties |
| `escrow-service` | `/api/escrow` | Simulated escrow, append-only ledger, disputes |
| `ai-media-service` | `/api/ai` | Uploads, AI diagnosis, OCR, notifications |
| `core-event-worker` | | Applies escrow events to jobs and warranties |
| `ai-arq-worker` | | Sends notifications and daily warranty reminders, checks quote files |
| `gateway` | `http://localhost:8000` | Nginx: routing, CORS, rate limits |

Each service owns one Postgres schema. They talk over internal HTTP and the
`escrow.events` and `quote.events` Redis streams.

## 5-minute quickstart

You need Docker. With `make` and a Unix-style shell:

```bash
cp .env.example .env && make up && make migrate-all && make seed && make test-all
```

In Windows PowerShell, without `make`, run these one at a time from this folder:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }

# make up
docker compose up --build -d --wait

# make migrate-all
docker compose run --rm --build core-api alembic upgrade head
docker compose run --rm --build escrow-service alembic upgrade head
docker compose run --rm --build ai-media-service alembic upgrade head

# make seed
docker compose run --rm --build demo-seed

# make test-all
docker build --target test -t homecare-core-api-test -f services/core-api/Dockerfile .
docker run --rm -w /srv/shared homecare-core-api-test
docker compose run --rm --build core-api-test
docker compose run --rm --build escrow-service-test
docker compose run --rm --build ai-media-service-test
docker compose rm -sf postgres-test
```

Then open:

- API docs: <http://localhost:8000/api/core/docs>, <http://localhost:8000/api/escrow/docs>, <http://localhost:8000/api/ai/docs>
- MinIO console: <http://localhost:9001> (user and password are in `.env`)

## Demo data

`make seed` creates two Bengaluru homes, six assets, two finished jobs with
warranties, one job waiting for approval, and one Quote Check from start to end: a
gas refill for ₹5,500 is found overpriced, a new quote asks ₹3,200, and the family
pays that. The prices in it are made up and stay out of the price book. It prints the
accounts and IDs, is safe to run again, and only works on the database of docker compose. To log in, request a code for one of the printed
numbers; in development the response contains the code. The photos in
`scripts/demo_media/` are drawings. Replace them with real JPEGs of the same
names before the first seed.

Two of the accounts are for Quote Check's staff: a reviewer, and an admin who also
keeps the price book. Nobody can sign up as either; add another (`reviewer` or
`admin`) with a number that has no account yet:

```bash
docker compose exec core-api python -m app.add_staff reviewer +919876543210 "Their Name"
```

At the first login the page shows a QR code for an authenticator app (Google
Authenticator, for example). After that every login needs a code from the app. For
someone who lost their phone:

```bash
docker compose exec core-api python -m app.add_staff reset +919876543210
```

The two demo accounts share a secret that everyone can read in `scripts/seed_demo.py`,
so that the website's demo buttons work. Never use them on a real server.

## Personal data

- Names, phone numbers, addresses, UPI IDs and messages are encrypted (AES-256-GCM) with `DATA_ENCRYPTION_KEY`. A phone number is looked up by its hash. **If the key is lost or changed, that data is lost.**
- Asking to delete an account or its photos writes a row in `core.erasures`. `ai-arq-worker` deletes the files at 32 minutes past every hour, with the photos of checks that ended 180 days ago.
- When the privacy notice changes, change `NOTICE_VERSION` in `services/core-api/app/services/consents.py` and in the frontend's `src/lib/privacy-text.ts`. Everyone is then asked again.

## HomeCare's fee (Razorpay)

Without keys, `PAYMENTS_SIMULATED=true` opens a pretend payment page and no
money moves. To try the real Razorpay page, still without real money:

1. In the Razorpay dashboard switch to **Test Mode**, then open **Account & Settings > API Keys** and generate a key.
2. Put both values in `.env` as `RAZORPAY_KEY_ID` (it starts with `rzp_test_`) and `RAZORPAY_KEY_SECRET`. Never commit them or send them to anyone.
3. Run `docker compose up -d core-api`.
4. Approve a quote and pay with the UPI ID `success@razorpay`. `failure@razorpay` tries a failed payment.

Razorpay can't reach your computer, so the page that the family comes back to
asks Razorpay whether the link was paid. A live server also needs the webhook:
in the dashboard add `https://<api host>/api/core/payments/razorpay-webhook`
with the event `payment_link.paid`, and put its secret in
`RAZORPAY_WEBHOOK_SECRET`. Messages with a wrong signature are refused, and a
message that comes twice counts once.

Razorpay gets only the amount, a description and our own payment ID, no name, phone or address.

To start over, deleting **all** local data: `docker compose down -v`, then
repeat the quickstart.

## Scripts

These use `curl`, need bash (Git Bash on Windows) and stop at the first failure.

| Script | Checks |
|---|---|
| `scripts/end-to-end.sh` | Booking to warranty and messages, including a repeated event |
| `scripts/escrow-lifecycle.sh` | Escrow states, 409s, idempotent replay, disputes |
| `scripts/media-ai.sh [photo.jpg]` | Presigned upload, diagnosis and OCR |
| `scripts/export_openapi.sh` | Saves the API schemas for the frontend |

Frontend integration is described in [docs/FRONTEND_CONTRACT.md](docs/FRONTEND_CONTRACT.md).

## Checks on GitHub

`.github/workflows/checks.yml` runs on every push: all tests, the website's own checks,
the whole Quote Check in a browser, and the security checks (leaked keys, unsafe code,
known holes in packages and in the image that goes live).

## Before production

- Set `DATA_ENCRYPTION_KEY` first, and keep a copy of it in a password manager. Nothing starts without it.
- Set new secrets. With `ENVIRONMENT=production`, services refuse to start with the development ones.
- Login codes have no SMS provider. Outside development, login returns 503 until one is added in `services/core-api/app/services/otp.py`.
- Set the three `RAZORPAY_*` values for Quote Check's fee, with `PAYMENTS_SIMULATED` unset. Without keys, fees can't be paid (503 `PAYMENTS_CLOSED`).
- Escrow payments are simulated. Add a provider in `services/escrow-service/app/services/payments.py`.
- WhatsApp messages are only logged. Add a provider in `services/ai-media-service/app/services/whatsapp.py`.
- Set `GEMINI_API_KEY`. Without it the AI answers are canned.
- Add the real frontend origin to the CORS allowlist in `gateway/nginx.conf`, and put TLS in front of the gateway.
- Nothing releases the 10% warranty reserve yet.
