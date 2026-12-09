# HomesCare

Home passport, repair jobs with escrow, and AI photo diagnosis.

## Live

- **Web app:** https://homecare-seven-sigma.vercel.app
- **API:** https://homecare-api-2wtr.onrender.com ([health](https://homecare-api-2wtr.onrender.com/healthz))

Login codes are shown on screen (demo mode) until an SMS provider is added.

## Stack and hosting

| Part | Code | Hosted on |
|---|---|---|
| Web app (Next.js) | [`frontend/`](frontend) | Vercel, deploys on every push to `main` |
| Backend: core, escrow and AI services, workers, nginx gateway | [`backend/`](backend) | Render (free), one container from [`backend/deploy/Dockerfile`](backend/deploy/Dockerfile), set up by [`render.yaml`](render.yaml) |
| Database | | Neon Postgres |
| Redis | | Render Key Value |
| Photo storage | | Supabase Storage (S3 API) |

A GitHub Action ([`keep-alive.yml`](.github/workflows/keep-alive.yml)) pings the API every 10 minutes so the free instance stays awake.

## Run locally

See [`backend/README.md`](backend/README.md) and [`frontend/README.md`](frontend/README.md).
