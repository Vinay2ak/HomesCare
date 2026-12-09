# HomesCare

**A digital passport for your home, with AI repair triage and proof-of-work escrow.**

Homeowners record their home, rooms and appliances, snap a photo when something breaks to get an AI diagnosis, book a worker, and pay through escrow. The money is released only after the worker uploads proof that the job is done. Every finished job adds a warranty and an entry to the home's history, which can be shared through a public passport link.

## Live

| | Link |
|---|---|
| Web app | https://homecare-seven-sigma.vercel.app |
| API gateway | https://homecare-api-2wtr.onrender.com ([health check](https://homecare-api-2wtr.onrender.com/healthz)) |
| API docs | [core](https://homecare-api-2wtr.onrender.com/api/core/docs) · [escrow](https://homecare-api-2wtr.onrender.com/api/escrow/docs) · [AI and media](https://homecare-api-2wtr.onrender.com/api/ai/docs) |

> **Demo mode:** login codes are shown on screen because no SMS provider is connected, AI answers are sample answers until a Gemini key is added, and payments are simulated. The backend runs on a free plan, so the first request after a quiet period can take up to a minute.

---

## How it works

1. **Log in** with a phone number and a 6-digit code.
2. **Add a home**, its rooms and its assets (AC, geyser, fridge, …). Each asset gets a **QR tag** that opens its details.
3. **Report a problem:** take a photo, and the AI suggests what is wrong, how urgent it is and what fix is needed. It can also read invoices and appliance labels.
4. **Create a job** and assign a worker. The homeowner **funds escrow**.
5. The worker opens a **magic link** (no account needed) and uploads **before/after photos** as proof.
6. The homeowner **approves** the proof, escrow **releases** the money, and a **warranty** is created automatically. If something is wrong, the homeowner can **open a dispute** instead.
7. The home's **timeline**, **health score** and **public passport** update. Warranty reminders and job updates are sent as notifications.

```
Browser (Next.js on Vercel)
        │  HTTPS
        ▼
nginx gateway ──/api/core──►  core-api ────────┐
   (CORS, rate    /api/escrow► escrow-service ─┤──► Postgres (Neon): schemas core / escrow / ai
    limits)       /api/ai────► ai-media-service┘──► S3 storage (Supabase) for photos
                                    │
        Redis: escrow.events stream + job queue
                                    │
               core-event-worker · ai-arq-worker
```

---

## Project structure

```
HomesCare/
├── README.md                    ← this file
├── render.yaml                  ← Render blueprint: backend web service + Redis
├── .github/
│   └── workflows/
│       └── keep-alive.yml       ← pings the API every 10 min so the free plan stays awake
│
├── backend/                     ← Python microservices (FastAPI)
│   ├── README.md                ← local setup, demo data, scripts
│   ├── docker-compose.yml       ← whole stack locally: Postgres, Redis, MinIO, services, gateway
│   ├── Makefile                 ← make up / migrate-all / seed / test-all
│   ├── .env.example             ← every setting, with local defaults
│   │
│   ├── services/
│   │   ├── core-api/            ← users, homes, assets, jobs, proof, warranties
│   │   ├── escrow-service/      ← escrow accounts, ledger, disputes
│   │   └── ai-media-service/    ← uploads, AI diagnosis, OCR, notifications
│   │       (each one has:)
│   │       ├── app/
│   │       │   ├── main.py      ← FastAPI app and startup
│   │       │   ├── config.py    ← settings read from environment variables
│   │       │   ├── models/      ← SQLAlchemy tables
│   │       │   ├── schemas.py   ← request and response shapes (Pydantic)
│   │       │   ├── routers/     ← HTTP endpoints
│   │       │   ├── services/    ← business logic
│   │       │   └── workers/     ← background process (core and AI only)
│   │       ├── migrations/      ← Alembic database migrations
│   │       ├── tests/           ← pytest
│   │       ├── Dockerfile
│   │       └── pyproject.toml + uv.lock
│   │
│   ├── shared/homecare_shared/  ← code used by all three services
│   │   ├── auth.py              ← JWT tokens, roles, service-to-service key
│   │   ├── db.py                ← async database engine, migration runner
│   │   ├── events.py            ← Redis stream events
│   │   ├── health.py            ← /health checks (database, Redis)
│   │   ├── logging.py, context.py, exceptions.py, settings.py
│   │
│   ├── gateway/nginx.conf       ← routing, CORS allowlist, rate limits, error pages
│   ├── deploy/
│   │   ├── Dockerfile           ← all services in one container (for Render free)
│   │   └── start.sh             ← runs migrations, starts 5 processes + nginx
│   ├── infra/postgres/
│   │   └── init-schemas.sql     ← one login role and schema per service
│   ├── scripts/                 ← demo seed and end-to-end test scripts
│   └── docs/
│       ├── FRONTEND_CONTRACT.md ← how the web app should call the API
│       └── openapi/             ← exported API schemas (core, escrow, ai)
│
└── frontend/                    ← Next.js web app
    ├── package.json, next.config.ts, tsconfig.json
    ├── .env.example             ← NEXT_PUBLIC_API_BASE_URL, NEXT_PUBLIC_SITE_URL
    ├── public/                  ← icons, PWA manifests
    └── src/
        ├── app/                 ← pages (App Router)
        ├── components/          ← UI building blocks
        ├── lib/                 ← API client, data hooks, helpers
        ├── stores/              ← client state (Zustand)
        └── types/               ← API types, generated from the OpenAPI schemas
```

---

## Backend

Three services, each with its **own Postgres schema and login role**: a service can't read another service's tables. They talk to each other over internal HTTP (protected by a shared service key) and through the `escrow.events` Redis stream.

### core-api (`/api/core`)

The main app: accounts, the home passport and the job lifecycle.

| Area | Endpoints | What it does |
|---|---|---|
| Auth | `POST /auth/request-otp`, `/auth/verify-otp`, `/auth/refresh`, `/auth/logout`, `GET /auth/me` | Phone + code login, JWT access token, refresh token cookie |
| Homes | `POST/GET /homes`, `GET /homes/{id}`, `/homes/{id}/summary`, `/homes/{id}/timeline` | Homes, health score, history |
| Rooms & assets | `POST /homes/{id}/rooms`, `POST /homes/{id}/assets`, `PATCH /assets/{id}`, `GET /assets/qr/{token}` | Rooms, appliances, QR tags |
| Passport | `GET /passport/{slug}` | Public, read-only view of a home |
| Jobs | `POST/GET /jobs`, `GET /jobs/{id}`, `PATCH /jobs/{id}/assign`, `POST /jobs/{id}/approve` | Create, assign, approve repairs |
| Worker link | `GET /worker-link/{token}`, `POST /worker-link/{token}/submit-proof` | Worker opens the job and uploads proof without an account |
| Workers | `GET /workers` | Worker directory with skills and ratings |
| Warranties | `GET /homes/{id}/warranties`, `POST /warranties/{id}/claim` | Warranties from finished jobs, claims |

Job states: `OPEN → ASSIGNED → IN_PROGRESS → PROOF_SUBMITTED → APPROVED → COMPLETED` (or `DISPUTED` / `CANCELLED`).

**core-event-worker** reads escrow events from Redis and updates jobs, warranties and home scores. Each event is applied only once, even if it is delivered twice.

### escrow-service (`/api/escrow`)

Holds the job payment and keeps an **append-only ledger**.

| Endpoints | What it does |
|---|---|
| `POST /escrow`, `GET /escrow/job/{job_id}` | Create and read a job's escrow |
| `POST /escrow/{id}/fund` | Homeowner pays in |
| `POST /escrow/{id}/lock-proof` | Proof submitted, funds locked |
| `POST /escrow/{id}/release` | Pay the worker |
| `POST /escrow/{id}/dispute`, `POST /disputes/{id}/resolve` | Dispute: release, refund or split |

States: `CREATED → FUNDED → PROOF_LOCKED → RELEASED` (or `DISPUTED → REFUNDED`). State changes go through a strict state machine, requests are idempotent (`Idempotency-Key`), and events are written to an outbox before being published. Payments are **simulated**; a real provider plugs into `services/payments.py`.

### ai-media-service (`/api/ai`)

| Endpoints | What it does |
|---|---|
| `POST /media/presign-upload`, `/media/presign-download` | Signed URLs so the browser uploads photos straight to storage |
| `POST /ai/diagnose`, `GET /ai/diagnoses/{id}` | Photo → problem, urgency, suggested fix (Google Gemini) |
| `POST /ai/extract-invoice`, `/ai/extract-asset-label` | Read invoices and appliance labels (OCR) |
| `GET /notifications` | The user's messages |

**ai-arq-worker** sends notifications for escrow events and daily warranty-expiry reminders. WhatsApp sending is a stub that only logs, ready for a provider in `services/whatsapp.py`.

### Gateway

nginx in front of everything: routes `/api/core`, `/api/escrow`, `/api/ai` to the right service, blocks `/internal` routes from outside, applies CORS and rate limits, adds a request ID to every call, and hides worker-link tokens from logs.

---

## Frontend

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, TanStack Query for server data, Zustand for client state. It installs as a PWA.

| Page | Path | What it shows |
|---|---|---|
| Landing | `/` | Product intro, how it works, passport preview |
| Login | `/login` | Phone number and code |
| Dashboard | `/dashboard` | Your homes and their health |
| Home | `/homes/[id]` | Rooms, assets, warranties, timeline, QR tags |
| Report a problem | `/homes/[id]/report` | Photo capture → AI diagnosis → create a job |
| Jobs | `/jobs`, `/jobs/[id]` | Job list; escrow tracker, proof photos, approve or dispute, warranty certificate |
| Asset from QR | `/assets/qr/[token]` | What a scanned QR tag opens |
| Account | `/account` | Profile and language |
| Public passport | `/passport/[slug]` | Shareable read-only home history |
| Worker page | `/w/[magic_token]` | Worker's job view and proof upload (no login) |

Key folders: `src/lib/api-client.ts` (fetch wrapper, token refresh), `src/lib/queries.ts` (data hooks), `src/components/job/` (escrow and proof UI), `src/components/report/` (diagnosis flow), `src/components/worker/` (worker proof form).

---

## Hosting

| Part | Where | Plan | Notes |
|---|---|---|---|
| Web app | Vercel | Free | Builds `frontend/` on every push to `main` |
| Backend | Render, Singapore | Free | One container from `backend/deploy/Dockerfile`; redeploys on every push to `main` |
| Redis | Render Key Value | Free | |
| Database | Neon Postgres, Singapore | Free | Schemas `core`, `escrow`, `ai` |
| Photos | Supabase Storage | Free | Private bucket `homecare-media`, accessed over its S3 API |

Production settings live in each platform's dashboard, never in git. The backend needs `CORE_DATABASE_URL`, `ESCROW_DATABASE_URL`, `AI_DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `INTERNAL_SERVICE_KEY`, the `S3_*` values, `CORS_ORIGIN` and `WEB_BASE_URL` (plus `GEMINI_API_KEY` for real AI). The web app needs `NEXT_PUBLIC_API_BASE_URL` and `NEXT_PUBLIC_SITE_URL`.

---

## Run locally

**Backend** (needs Docker), from `backend/`:

```bash
cp .env.example .env
make up            # start everything
make migrate-all   # create tables
make seed          # demo homes, jobs and accounts
make test-all      # run all tests
```

Windows commands without `make` are in [backend/README.md](backend/README.md). API docs: http://localhost:8000/api/core/docs

**Frontend**, from `frontend/`:

```bash
cp .env.example .env.local
npm install
npm run dev        # http://localhost:3000
```

---

## Not done yet

- **SMS login codes:** connect a provider in `backend/services/core-api/app/services/otp.py`, then set `ENVIRONMENT=production`.
- **Real payments:** add a provider (for example Razorpay Route) in `backend/services/escrow-service/app/services/payments.py`.
- **WhatsApp messages:** add a provider in `backend/services/ai-media-service/app/services/whatsapp.py`.
- **Real AI:** set `GEMINI_API_KEY` and `AI_MOCK_MODE=false` on Render.
- **Warranty reserve:** nothing releases the 10% reserve yet.
