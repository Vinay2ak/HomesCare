# HomeCare OS backend

Digital home passport, AI repair triage and proof-of-work escrow.

| Part | Path through the gateway | Does |
|---|---|---|
| `core-api` | `/api/core` | Login, homes, assets, jobs, proof, warranties |
| `escrow-service` | `/api/escrow` | Simulated escrow, append-only ledger, disputes |
| `ai-media-service` | `/api/ai` | Uploads, AI diagnosis, OCR, notifications |
| `core-event-worker` | | Applies escrow events to jobs and warranties |
| `ai-arq-worker` | | Sends notifications and daily warranty reminders |
| `gateway` | `http://localhost:8000` | Nginx: routing, CORS, rate limits |

Each service owns one Postgres schema. They talk over internal HTTP and the
`escrow.events` Redis stream.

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

`make seed` creates two Bengaluru homes, five assets, two finished jobs with
warranties, and one job waiting for approval. It prints the accounts and job
IDs, and is safe to run again. To log in, request a code for one of the printed
numbers; in development the response contains the code. The photos in
`scripts/demo_media/` are drawings. Replace them with real JPEGs of the same
names before the first seed.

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

## Before production

- Set new secrets. With `ENVIRONMENT=production`, services refuse to start with the development ones.
- Login codes have no SMS provider. Outside development, login returns 503 until one is added in `services/core-api/app/services/otp.py`.
- Payments are simulated. Add a provider in `services/escrow-service/app/services/payments.py`.
- WhatsApp messages are only logged. Add a provider in `services/ai-media-service/app/services/whatsapp.py`.
- Set `GEMINI_API_KEY`. Without it the AI answers are canned.
- Add the real frontend origin to the CORS allowlist in `gateway/nginx.conf`, and put TLS in front of the gateway.
- Nothing releases the 10% warranty reserve yet.
