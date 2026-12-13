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

### Quote Check: see a repair quote before anyone pays

For a family whose parent lives in another city:

1. The homeowner presses **Start a Quote Check**, picks the AC and gets a private link to share on WhatsApp or SMS.
2. The technician, or the parent, opens it without an account, in **Hindi or English**, and adds the quote (a photo or typed items), a **pressure gauge photo** and a **20-second video** of the fault.
3. The page's own camera shows a fresh code during the capture. Files taken that way are marked **live**; files from a gallery are marked **not live**. This makes cheating harder, not impossible.
4. Everything appears on the homeowner's page. A link works for 48 hours, on the first phone that opens it, until the quote is sent.
5. A HomeCare **reviewer** sees the quote, photos and video side by side, but not the family's name, phone or address. They judge every item and say what to ask. The target is 30 minutes, between 9am and 9pm.
6. The homeowner gets a message in the app with the **verdict**: *Fair price*, *Overpriced* (with a fair range), *Ask for a leak test first*, *Ask for a gauge photo first* or *We can't tell yet*.
7. The homeowner **approves**, **rejects** or **asks for a new quote**. A new quote gets its own link, which shows the technician the open question.
8. After a yes, the homeowner pays **two separate things**: HomeCare's fee through a payment link, and the technician directly.
9. After the repair, they say what they paid in the end and whether the AC works. That ends the check and shows what they saved.

Fixed rules warn the reviewer about gas refills: no leak repair in the quote, another refill within 180 days, or no gauge photo. A verdict is an opinion about the quote, not a guarantee, and never a judgement of the technician.

#### The price book

The app has **no built-in prices**. An admin adds real ones from bills and quotes, one at a time or from a CSV file, on the **Prices** page. From these the app works out:

- **Fair range:** the middle half of the prices for an item (25th to 75th percentile) in the home's city. With fewer than 5 prices there, it uses the state, then all of India, and says *Few prices* if that is still too little.
- **Suggestion:** *Overpriced* when a quote is more than 25% above the top of the range, else *Fair price*. The gas rules come first. The reviewer always decides, and the app keeps what was suggested to compare later.
- **New prices:** when a family approves a quote, its prices wait in **To check** until an admin uses them or leaves them out. Only the city and the AC's details go with them, no names or addresses.
- **Final prices:** what a family really paid is added once they tell it. It is left open when the total changed and the quote had several items, because nobody can say which of them became cheaper.

#### Who pays whom

| What | How much | How |
|---|---|---|
| HomeCare's fee, once | ₹149, only if the family approves a quote | Razorpay payment link (UPI, cards, net banking) |
| or the Parent Home Plan | ₹499 for a year, up to 6 checks on one home; it does not renew by itself | The same |
| The technician | The full amount, at once | Directly from the family, to the UPI ID that came with the quote |

HomeCare never receives the technician's money. Splitting one payment between HomeCare and a technician would need [Razorpay Route](https://razorpay.com/docs/payments/route/), which asks for a minimum yearly turnover and a verified account for every technician.

Payments are closed until there are Razorpay keys. On your own computer without keys, a clearly marked **pretend payment page** takes Razorpay's place.

#### Privacy and safety

- **Notice and consent:** new families read a short notice, in Hindi or English, before anything else. Photos from a home need a second, separate yes, and on the link the person who lives there gives their own.
- **Your data:** on the **Account** page a family can download everything, stop photos and videos, or delete the account. Files are deleted within about an hour, and the photos of a finished check after 180 days.
- **Encrypted:** names, phone numbers, addresses, UPI IDs and messages are encrypted before they reach the database.
- **Reviewers and admins** log in with a second code from an authenticator app.
- **Complaints:** the [privacy page](frontend/src/lib/privacy-text.ts) shows the grievance officer, once the `NEXT_PUBLIC_GRIEVANCE_*` values are set.

#### The numbers

Admins have a **Numbers** page: paid checks per day or week, the share of quotes that changed, the rupees saved per repair, the time to a verdict, how often reviewers agree with the suggestion, and the size of the price book by city and item.

```
Browser (Next.js on Vercel)
        │  HTTPS
        ▼
nginx gateway ──/api/core──►  core-api ────────┐
   (CORS, rate    /api/escrow► escrow-service ─┤──► Postgres (Neon): schemas core / escrow / ai
    limits)       /api/ai────► ai-media-service┘──► S3 storage (Supabase) for photos
                                    │
        Redis: escrow + quote event streams, job queue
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
│       ├── checks.yml           ← tests and security checks on every push, and once a week
│       └── keep-alive.yml       ← pings the API every 10 min so the free plan stays awake
├── .gitleaks.toml               ← made-up test values that the search for leaked keys skips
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
│   │   ├── crypto.py            ← encrypted database columns, phone number hashes
│   │   ├── db.py, migrations.py ← async database engine, migration runner
│   │   ├── events.py            ← Redis stream events
│   │   ├── health.py            ← /health checks (database, Redis)
│   │   ├── logging.py, context.py, exceptions.py, settings.py
│   │
│   ├── gateway/nginx.conf       ← routing, CORS allowlist, rate limits, error pages
│   ├── deploy/
│   │   ├── Dockerfile           ← all services in one container (for Render free)
│   │   ├── run_service.py       ← an API and its worker in one process, to save memory
│   │   └── start.sh             ← runs migrations, starts the 3 APIs + nginx
│   ├── infra/postgres/
│   │   └── init-schemas.sql     ← one login role and schema per service
│   ├── scripts/                 ← demo seed and end-to-end test scripts
│   └── docs/
│       ├── FRONTEND_CONTRACT.md ← how the web app should call the API
│       └── openapi/             ← exported API schemas (core, escrow, ai)
│
└── frontend/                    ← Next.js web app
    ├── package.json, next.config.ts, tsconfig.json
    ├── .env.example             ← every setting of the web app
    ├── e2e/                     ← the whole Quote Check in a real browser (Playwright)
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
| Auth | `POST /auth/request-otp`, `/auth/verify-otp`, `/auth/two-step`, `/auth/refresh`, `/auth/logout`, `GET /auth/me` | Phone + code login, a second step for staff, JWT access token, refresh token cookie |
| Privacy | `POST /me/consents`, `DELETE /me/consents/home-media`, `GET /me/export`, `DELETE /me` | Agree, take it back, download or delete everything |
| Homes | `POST/GET /homes`, `GET /homes/{id}`, `/homes/{id}/summary`, `/homes/{id}/timeline` | Homes, health score, history |
| Rooms & assets | `POST /homes/{id}/rooms`, `POST /homes/{id}/assets`, `PATCH /assets/{id}`, `GET /assets/qr/{token}` | Rooms, appliances, QR tags |
| Passport | `GET /passport/{slug}` | Public, read-only view of a home |
| Jobs | `POST/GET /jobs`, `GET /jobs/{id}`, `PATCH /jobs/{id}/assign`, `POST /jobs/{id}/approve` | Create, assign, approve repairs |
| Worker link | `GET /worker-link/{token}`, `POST /worker-link/{token}/submit-proof` | Worker opens the job and uploads proof without an account |
| Quote checks | `POST/GET /quote-checks`, `GET /quote-checks/{id}`, `POST /quote-checks/{id}/link`, `/quote-checks/{id}/decision` | Start a check, follow it, replace its link, answer the verdict |
| Fees | `GET /payments/prices`, `POST /quote-checks/{id}/fee`, `/quote-checks/{id}/use-plan`, `GET/POST /homes/{id}/plan`, `POST /payments/{id}/refresh`, `/payments/razorpay-webhook` | HomeCare's fee and yearly plan, through Razorpay payment links |
| Outcomes | `POST /quote-checks/{id}/outcome`, `/quote-checks/{id}/close` | What was paid in the end, and whether it is fixed |
| Numbers | `GET /metrics` | For admins: how Quote Check is doing |
| Price book | `GET /price-book`, `GET/POST /price-book/prices`, `PATCH /price-book/prices/{id}`, `POST /price-book/import` | For admins: fair ranges, single prices, CSV import |
| Reviews | `GET /reviews`, `GET /reviews/{id}`, `POST /reviews/{id}/claim`, `/reviews/{id}/verdict` | The reviewers' queue and their verdicts |
| Quote link | `GET /quote-link/{token}`, `POST /quote-link/{token}/start`, `GET /quote-upload/{device_key}`, `POST /quote-upload/{device_key}/send` | Technician or parent opens the link on one phone and sends the quote |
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
| `/media/quote-upload/{device_key}/…` | Photos and clips for a quote check, sent in 5 MB pieces that survive a lost connection |
| `GET /media/quote-checks/{id}/files` | Signed URLs of a quote's files, only for its family and reviewers |
| `GET /notifications`, `POST /notifications/read` | The user's messages; mark them as seen |

**ai-arq-worker** sends notifications for escrow events, waiting quotes and verdicts, and daily warranty-expiry reminders. It also checks each quote file, makes a copy without location data (clips become 720p MP4, with FFmpeg), deletes the original, and cleans up unfinished uploads every hour. WhatsApp sending is a stub that only logs, ready for a provider in `services/whatsapp.py`.

### Gateway

nginx in front of everything: routes `/api/core`, `/api/escrow`, `/api/ai` to the right service, blocks `/internal` routes from outside, applies CORS and rate limits, adds a request ID to every call, and hides worker-link and quote-link tokens from logs.

---

## Frontend

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, TanStack Query for server data, Zustand for client state. It installs as a PWA.

| Page | Path | What it shows |
|---|---|---|
| Landing | `/` | Product intro, how it works, passport preview |
| Login | `/login` | Phone number and code; for staff also a code from an app |
| Privacy | `/privacy` | What is kept, why, for how long, and who to complain to |
| Dashboard | `/dashboard` | Your homes and their health |
| Home | `/homes/[id]` | Rooms, assets, warranties, timeline, QR tags |
| Report a problem | `/homes/[id]/report` | Photo capture → AI diagnosis → create a job |
| Jobs | `/jobs`, `/jobs/[id]` | Job list; escrow tracker, proof photos, approve or dispute, warranty certificate |
| Quote checks | `/quotes`, `/quotes/[id]` | Checks; the link to share, then the quote, photos, video and verdict; the fee, the technician's UPI ID and the outcome |
| Payment | `/payments/[id]` | Where the payment service sends the family back to |
| Numbers | `/numbers` | For admins: paid checks, changed quotes, money saved |
| Price book | `/prices`, `/prices/import` | For admins: fair ranges, prices to check, CSV import |
| Reviews | `/reviews`, `/reviews/[id]` | For reviewers: the queue, then the evidence beside the verdict form |
| Asset from QR | `/assets/qr/[token]` | What a scanned QR tag opens |
| Account | `/account` | Profile, language, the Parent Home Plan of each home, and privacy: download, stop photos, delete |
| Public passport | `/passport/[slug]` | Shareable read-only home history |
| Worker page | `/w/[magic_token]` | Worker's job view and proof upload (no login) |
| Quote page | `/q/[token]` | Where a technician or parent adds the quote, photos and video (no login) |

Key folders: `src/lib/api-client.ts` (fetch wrapper, token refresh), `src/lib/queries.ts` (data hooks), `src/components/job/` (escrow and proof UI), `src/components/report/` (diagnosis flow), `src/components/worker/` (worker proof form), `src/components/quotes/` and `src/components/quote-guest/` (Quote Check: the family's side and the link's side).

---

## Hosting

| Part | Where | Plan | Notes |
|---|---|---|---|
| Web app | Vercel | Free | Builds `frontend/` on every push to `main` |
| Backend | Render, Singapore | Free | One container from `backend/deploy/Dockerfile`; redeploys on every push to `main` |
| Redis | Render Key Value | Free | |
| Database | Neon Postgres, Singapore | Free | Schemas `core`, `escrow`, `ai` |
| Photos | Supabase Storage | Free | Private bucket `homecare-media`, accessed over its S3 API |

Production settings live in each platform's dashboard, never in git. The backend needs `CORE_DATABASE_URL`, `ESCROW_DATABASE_URL`, `AI_DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `INTERNAL_SERVICE_KEY`, `DATA_ENCRYPTION_KEY`, the `S3_*` values, `CORS_ORIGIN` and `WEB_BASE_URL` (plus `GEMINI_API_KEY` for real AI, and the three `RAZORPAY_*` values for fees). The web app needs `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_SITE_URL`, `STORAGE_ORIGIN` (the public address of the photo storage) and the three `NEXT_PUBLIC_GRIEVANCE_*` values.

> **`DATA_ENCRYPTION_KEY` must be on Render before this version is deployed,** and it must never change. Make one with `python -c "import secrets; print(secrets.token_urlsafe(48))"` and keep a copy in a password manager: without it, the names, numbers and addresses in the database are lost for good.

---

## Run locally

**Backend** (needs Docker), from `backend/`:

```bash
cp .env.example .env   # keeps the database on your computer
make up            # start everything
make migrate-all   # create tables
make seed          # demo homes, jobs, a finished Quote Check and accounts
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

- **Privacy notice:** a lawyer should read it before real families use the site. The grievance officer's details are still missing. The database and servers are in Singapore, and only photos and videos are in India; the notice says so.
- **Hindi:** the families' pages, the links and the privacy page have it. The landing page, the public passport and the staff's pages are in English.
- **Quote Check:** the fair range compares by item and place, not yet by AC size or brand; that needs 200 or more prices per item and city.
- **Reviewers and admins on the live site:** add none until SMS login codes work. In demo mode anyone can log in with any number, and reviewers see photos from people's homes.
- **SMS login codes:** connect a provider in `backend/services/core-api/app/services/otp.py`, then set `ENVIRONMENT=production`.
- **Quote Check's fee on the live site:** put `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` on Render, and add the webhook in Razorpay's dashboard ([backend/README.md](backend/README.md)). Until then nobody can pay.
- **Real escrow payments:** add a provider (for example Razorpay Route) in `backend/services/escrow-service/app/services/payments.py`.
- **WhatsApp messages:** add a provider in `backend/services/ai-media-service/app/services/whatsapp.py`.
- **Real AI:** set `GEMINI_API_KEY` and `AI_MOCK_MODE=false` on Render.
- **Warranty reserve:** nothing releases the 10% reserve yet.
