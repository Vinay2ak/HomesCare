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
`202 555 0143`; the code is shown on the page in development. The three **Demo** buttons
log in without a code: as a homeowner, a price reviewer and an admin.

| Command | Does |
|---|---|
| `npm run dev` | Development server |
| `npm run typecheck`, `npm run lint`, `npm run format:check` | Checks |
| `npm run test:e2e` | The whole Quote Check in a real browser |
| `npm run build`, then `npm start` | Production build |
| `npm run gen:types` | Types from `../backend/docs/openapi/` |

`npm run test:e2e` needs the backend with its demo data, and `npm run build` first. Stop the
development server, or the test uses that one. It looks for a browser from
`npx playwright install chromium`; with `E2E_CHANNEL=chrome` (PowerShell:
`$env:E2E_CHANNEL="chrome"`) it uses the Chrome you already have.

Set `STORAGE_ORIGIN` to the public address of the photo storage, for the Content-Security-Policy,
and the three `NEXT_PUBLIC_GRIEVANCE_*` values to a real person before real families use the site.

Set `NEXT_PUBLIC_SITE_URL` to the public address before deploying, or WhatsApp
previews will point at localhost.

After a backend change, run `bash scripts/export_openapi.sh` in `backend/`,
then `npm run gen:types`.

## Where things are

- `src/lib/api-client.ts`: `core`, `escrow` and `ai`, typed from the API schemas. Adds the token, refreshes it on a 401, and throws `ApiError`.
- `src/lib/queries.ts`: every read, as TanStack Query options.
- `src/types/api.ts`: short names for the generated types.
- `src/lib/auth.ts`, `src/stores/auth-store.ts`: the session. The access token is in memory; the refresh token is an httpOnly cookie that scripts cannot read.
- `src/proxy.ts`: the Content-Security-Policy, with a new one-time number for every page load.
- `src/lib/use-language.ts`, `src/lib/language.ts`: Hindi and English. Write `t("Save", "सेव करें")` next to each other; a page has both languages when its frame calls `useBilingualPage()`.
- `src/components/privacy/`, `src/lib/privacy-text.ts`: the notice, consent, and the privacy part of Account.
- `e2e/`: the browser tests.
- `src/app/page.tsx`: the landing page. `src/app/passport/[slug]/`: public passports.
- `src/app/(app)/`: pages that need a login, starting at `/dashboard`.
- `src/app/w/[magic_token]/`: where technicians add their photos, without a login. Its English and Hindi are in `src/lib/worker-text.ts`.
- `src/app/q/[token]/`: where a technician or parent adds a quote for a Quote Check, without a login. Its parts are in `src/components/quote-guest/`, its English and Hindi in `src/lib/quote-text.ts`. The camera needs HTTPS, except on localhost.
- `src/components/quotes/`: the family's side of a Quote Check.
- `src/components/fees/`, `src/app/(app)/payments/`: HomeCare's fee and the yearly plan. `payments/[id]/test` stands in for Razorpay's page while the backend has no keys.
- `src/components/numbers/`: the admin's numbers, with a hand-made bar chart.
- `src/components/reviews/`, `src/lib/review-draft.ts`: the reviewer's side. A half-filled verdict is kept in the browser.
- `src/components/prices/`, `src/lib/price-file.ts`: the admin's price book and its CSV file.
- `src/lib/verdicts.ts`: names, colours and ready-made sentences of the verdicts, and what the gas rules and the price book suggest. The backend has the same rules in `core-api/app/services/quote_rules.py`.
- `src/components/shell/notification-bell.tsx`: the messages, with their texts.
- `public/manifest.json`, `public/worker-manifest.json`: installing to the home screen, for homeowners and technicians. Phones need HTTPS for this.
- `src/components/modal.tsx`: a drawer on phones, a dialog on desktop.
- `src/components/BeforeAfterSlider.tsx`: the before/after slider.
- `src/app/globals.css`: design tokens.

## Design rules

- Forest, terracotta and crimson only ever describe state. They are not decoration.
- Use the `figure` class for money, IDs, serial numbers, codes and countdowns.
- Cards have a hairline border and no shadow.
- Escrow actions need `createIdempotencyKey()` once per button press, reused for retries.
