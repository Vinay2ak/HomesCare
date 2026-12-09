# HomeCare OS frontend

Next.js (App Router), TypeScript, Tailwind CSS v4 and shadcn/ui.

## Run it

Start the backend first (see `../backend/README.md`), then:

```bash
npm install
cp .env.example .env.local   # PowerShell: Copy-Item .env.example .env.local
npm run dev
```

Open <http://localhost:3000>. The backend only accepts browsers from that exact
address. To log in with demo data, choose **US, Canada (+1)** and enter
`202 555 0143`; the code is shown on the page in development.

| Command | Does |
|---|---|
| `npm run dev` | Development server |
| `npm run typecheck`, `npm run lint` | Checks |
| `npm run build`, then `npm start` | Production build |
| `npm run gen:types` | Types from `../backend/docs/openapi/` |

Set `NEXT_PUBLIC_SITE_URL` to the public address before deploying, or WhatsApp
previews will point at localhost.

After a backend change, run `bash scripts/export_openapi.sh` in `backend/`,
then `npm run gen:types`.

## Where things are

- `src/lib/api-client.ts`: `core`, `escrow` and `ai`, typed from the API schemas. Adds the token, refreshes it on a 401, and throws `ApiError`.
- `src/lib/queries.ts`: every read, as TanStack Query options.
- `src/types/api.ts`: short names for the generated types.
- `src/lib/auth.ts`, `src/stores/auth-store.ts`: the session. The access token is in memory; the refresh token is an httpOnly cookie that scripts cannot read.
- `src/app/page.tsx`: the landing page. `src/app/passport/[slug]/`: public passports.
- `src/app/(app)/`: pages that need a login, starting at `/dashboard`.
- `src/app/w/[magic_token]/`: where technicians add their photos, without a login. Its English and Hindi are in `src/lib/worker-text.ts`.
- `public/manifest.json`, `public/worker-manifest.json`: installing to the home screen, for homeowners and technicians. Phones need HTTPS for this.
- `src/components/modal.tsx`: a drawer on phones, a dialog on desktop.
- `src/components/BeforeAfterSlider.tsx`: the before/after slider.
- `src/app/globals.css`: design tokens.

## Design rules

- Forest, terracotta and crimson only ever describe state. They are not decoration.
- Use the `figure` class for money, IDs, serial numbers, codes and countdowns.
- Cards have a hairline border and no shadow.
- Escrow actions need `createIdempotencyKey()` once per button press, reused for retries.
