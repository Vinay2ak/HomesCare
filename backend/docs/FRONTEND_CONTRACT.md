# Frontend contract

How the Next.js/React app talks to the backend. The types come from the running
services, so they always match what the API really accepts and returns.

## 1. Generate the types

With the backend running, export the schemas from `backend/`:

```bash
bash scripts/export_openapi.sh
```

Then, from the frontend project's root (adjust `../backend` to where it is):

```bash
npm install openapi-fetch
npm install -D openapi-typescript typescript

npx openapi-typescript ../backend/docs/openapi/core.json   -o src/lib/api/core.d.ts
npx openapi-typescript ../backend/docs/openapi/escrow.json -o src/lib/api/escrow.d.ts
npx openapi-typescript ../backend/docs/openapi/ai.json     -o src/lib/api/ai.d.ts
```

Run both steps again whenever the API changes. A renamed or removed field then
fails `tsc` instead of failing in the browser.

## 2. Create the clients

`src/lib/api/client.ts`:

```ts
import createClient, { type Middleware } from "openapi-fetch";
import type { paths as AiPaths } from "./ai";
import type { paths as CorePaths } from "./core";
import type { paths as EscrowPaths } from "./escrow";

const GATEWAY = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

let accessToken: string | null = null;
export const setAccessToken = (token: string | null) => {
  accessToken = token;
};

const auth: Middleware = {
  onRequest({ request }) {
    if (accessToken) request.headers.set("Authorization", `Bearer ${accessToken}`);
    return request;
  },
};

export const core = createClient<CorePaths>({ baseUrl: `${GATEWAY}/api/core` });
export const escrow = createClient<EscrowPaths>({ baseUrl: `${GATEWAY}/api/escrow` });
export const ai = createClient<AiPaths>({ baseUrl: `${GATEWAY}/api/ai` });
for (const client of [core, escrow, ai]) client.use(auth);
```

The token lives in a module variable, so use these clients in the browser only.
On a Next.js server that variable would be shared between users: there, pass
`headers: { Authorization: ... }` on each call instead.

Each call returns `{ data, error }`, both typed:

```ts
const { data, error } = await core.GET("/homes/{home_id}", {
  params: { path: { home_id: homeId } },
});
if (error) showToast(error.message);
else render(data.assets);
```

## 3. Rules that apply everywhere

- **Browser origin:** only `http://localhost:3000` is allowed. Others go in `gateway/nginx.conf`.
- **Errors** always look like `{ error_code, message, details, request_id }`. Branch on `error_code`, show `message`, and quote `request_id` in bug reports. For `VALIDATION_ERROR`, `details` is a list of `{ loc, message, type }`.
- **Login:** access tokens last one hour. Logging in also sets an httpOnly cookie that lasts 30 days. On a 401, call `POST /auth/refresh` with `credentials: "include"` and retry once; if that also returns 401, show the login page. `POST /auth/logout` ends the session.
- **404 also means "not yours".** The API does not reveal that someone else's record exists.
- **Money:** escrow fields ending in `_paise` are integer paise (₹1 = 100). Core and AI fields ending in `_inr` are integer rupees. Multiply by 100 when creating an escrow from a job.
- **Times** are ISO 8601 in UTC.
- **Rate limit:** 20 requests a second per address, with bursts of 40. A 429 has a `Retry-After` header.

### Idempotency-Key

Every escrow `POST` needs an `Idempotency-Key` header of 8 to 128 letters,
digits, `-` or `_`. Make one key per user action and reuse it for retries of
that action, so a double click or a lost connection never pays twice:

```ts
const key = crypto.randomUUID(); // once per button press, not once per attempt
await escrow.POST("/escrow/{escrow_id}/release", {
  params: { path: { escrow_id: id }, header: { "Idempotency-Key": key } },
});
```

## 4. Flows

### Log in

1. `core.POST("/auth/request-otp", { body: { phone } })`, with the phone as `+919876543210`. In development the answer holds the code in `dev_otp`.
2. `core.POST("/auth/verify-otp", { body: { phone, otp, role } })` returns `access_token` and `user`. `role` and `full_name` are only used when the number is new.
3. Reviewers and admins get `{ ticket, secret, app_address }` instead. Ask for the code of their authenticator app and send `POST /auth/two-step` with `ticket` and `code`; that returns the token. `secret` and `app_address` (for a QR code) are only there until the first time it works. A ticket lasts a few minutes, and a code works once.

The refresh cookie is `SameSite=Strict`, so a browser only sends it to the site it is on. Call
`verify-otp`, `two-step`, `refresh` and `logout` through the website's own address, which passes them
on (`rewrites` in `frontend/next.config.ts`); everything else goes straight to the gateway.

### Consent and personal data

1. While `user.has_accepted_notice` is false, show the notice and send `POST /me/consents` with `kind: "NOTICE"`, `notice_version` and `language`. Other calls answer 403 until then. Staff don't need it.
2. `user.allows_home_media` is a second, separate yes: `kind: "HOME_MEDIA"`. `POST /quote-checks` needs it. `DELETE /me/consents/home-media` takes it back and deletes the photos and videos.
3. `GET /me/export` is everything we keep. `DELETE /me` deletes the account, and can't be undone.

### Upload a file

1. `ai.POST("/media/presign-upload", { body: { purpose, content_type: file.type, size_bytes: file.size } })`. JPEG, PNG, WebP, MP4 or PDF, up to 15 MB.
2. `fetch(upload_url, { method: "PUT", headers: { "Content-Type": file.type }, body: file })`. Do not send the `Authorization` header. Storage refuses a file whose type or size differs from step 1.
3. Send the `object_key` wherever the API asks for a photo key.

To show files, pass their keys to `POST /media/presign-download`. The URLs last
5 minutes, so do not store them.

### Book a job and pay

1. `POST /jobs` with `job_source: "PLATFORM_BOOKED"`.
2. `GET /workers?skill=AC`, then `PATCH /jobs/{job_id}/assign`.
3. `POST /escrow` with an amount inside the job's estimate, then `POST /escrow/{escrow_id}/fund`. The worker is now sent their link.
4. Poll `GET /jobs/{job_id}` until it is `PROOF_SUBMITTED`.

### Worker page: `/w/[magic_token]`

Notifications link to this page of the frontend. It needs no login.

1. `GET /worker-link/{token}` (core) returns the job card. Show the form only if `can_submit_proof`.
2. For each photo, `POST /media/worker-link/{token}/presign-upload` (ai) with purpose `BEFORE_PROOF`, `AFTER_PROOF`, `PART_PROOF` or `INVOICE`, then `PUT` the file as above.
3. Optional: `POST /ai/worker-link/{token}/extract-invoice` (ai) with the bill's `object_key` returns `total_inr`, or null if it can't be read. With `model_used: "mock"` the amount is a sample, so say so and let the worker correct it.
4. `POST /worker-link/{token}/submit-proof` (core). Jobs with an `EXTERNAL_LOCAL_WORKER` also need the worker's name and phone.

A 410 `LINK_EXPIRED` means the job is finished.

### Quote Check

The family's side needs a login:

1. `POST /quote-checks` (core) with `home_id`, `asset_id` (an AC) and the AC's details. Share `/q/{link_token}` from the answer.
2. Poll `GET /quote-checks/{id}` while it is `LINK_SENT`, `UPLOADED` or `IN_REVIEW`. `POST /quote-checks/{id}/link` replaces the link; the old one stops working.
3. From `UPLOADED` on, `GET /media/quote-checks/{id}/files` (ai) returns signed URLs by file ID for 5 minutes. `review_due_at` is when the verdict is expected.
4. At `VERDICT_READY`, `result` is the verdict on the whole quote, `verdict` has its reason and question, and each line has its own `verdict`. An `OVERPRICED` line has `fair_min_paise` and `fair_max_paise`.
5. `POST /quote-checks/{id}/decision` with `APPROVE`, `REVISE` or `REJECT`. It is final. After `REVISE`, open `next_version_id`: a new check with its own link. Lists leave out the replaced one.

The link's side, `/q/[token]`, needs none:

1. `GET /quote-link/{token}` (core) names the AC and does not claim the link.
2. Make a key of 32 random bytes in URL-safe base64 (43 characters), **save it on the phone first**, then `POST /quote-link/{token}/start` with `device_key` and `consent: { notice_version, language }`: the yes of the person who lives there. Repeating it with the same key is safe. Every later call uses the key instead of the token. Another phone gets 409 `LINK_USED`.
3. Live capture: `POST /media/quote-upload/{key}/capture-code` (ai), show the code, then pass it as `capture_code`. A code works once, for 10 minutes.
4. `POST /media/quote-upload/{key}/files` returns `missing_parts`. `PUT` each part, `part_bytes` of the file at a time, then `POST …/files/{id}/complete`. After a failure, `GET …/files/{id}` gives new URLs for what is still missing.
5. Poll `GET /media/quote-upload/{key}/files` while a file is `PROCESSING`. It ends `READY`, or `FAILED` with an `error_code`.
6. `POST /quote-upload/{key}/send` (core) with typed `lines` (may be empty if there is a photo of the quote) and, if given, the technician's `upi_id`. Nothing can change after that.

A 410 `LINK_EXPIRED` means 48 hours have passed. `asked` is the family's question when this replaces an earlier quote.

A reviewer's side needs the role `reviewer` or `admin`:

1. `GET /reviews` (core) lists what waits, the one due first at the top; `?done=true` lists finished ones.
2. `POST /reviews/{id}/claim` before judging. 409 `REVIEW_TAKEN` means someone else has it; `take_over: true` takes it from them.
3. `POST /reviews/{id}/verdict` with one judgement for every line. `added_lines` are items read from the photo. The server works out the verdict on the whole quote. 422 `ABOUT_A_PERSON` means a text accuses the technician; show its `message`.

`price_ranges` in a review has the usual price of every item that the price book knows for that city: `low_paise` to `high_paise` is the fair range, `level` and `place` say where the prices come from, and `is_low_data` means fewer than 5. Suggest `OVERPRICED` above 1.25 × `high_paise`, unless a gas rule applies.

After `APPROVED`, HomeCare's fee and the technician's money are two separate things:

1. `GET /payments/prices` (core) has the fees. `is_open: false` means that nobody can pay now; `is_test` that no real money moves.
2. `GET /homes/{id}/plan` is the home's plan or `null`. With `checks_left`, call `POST /quote-checks/{id}/use-plan`. Otherwise `POST /quote-checks/{id}/fee` with `kind` `CHECK` or `PLAN`, then send the browser to `link_url`, unless `status` is `PAID` already. These need no `Idempotency-Key`: a repeated call gives the same open link, and one fee is never taken twice.
3. The payment service sends the family back to `/payments/{payment_id}`. `POST /payments/{id}/refresh` asks it whether the link was paid. Never trust the address alone.
4. `technician_upi_id` is what came with the quote, or `null`. The family pays it themselves; HomeCare doesn't see that payment.
5. `POST /quote-checks/{id}/outcome` with `final_amount_paise` and `is_fixed`, from `PAID` on. `true` closes the check. `false` leaves it at `OUTCOME_RECORDED`, where it can be told again or ended with `POST /quote-checks/{id}/close`.

`POST /homes/{id}/plan` buys a plan without a quote; 409 `PLAN_ACTIVE` means that the home still has checks left.

### Numbers

`GET /metrics?days=30` (core) is for the role `admin`. `paid_per_day` has every day, also the empty ones. Shares are for you to work out: `changed` of `finished`, `agreed_items` of `suggested_items`.

### Price book

For the role `admin`:

1. `GET /price-book?city=` (core) returns the same ranges, the cities with prices, and how many prices are `waiting`.
2. `POST /price-book/prices` adds one. 409 `PRICE_EXISTS` means it is already there.
3. `POST /price-book/import` takes the text of a CSV file. Send `check_only: true` first and show `problems`; then send the same text with `false`. A file with problems adds nothing (422 `PRICE_FILE_HAS_PROBLEMS`). Importing a file twice adds nothing new.
4. `PATCH /price-book/prices/{id}` with `IN_USE` or `LEFT_OUT` decides whether a price counts. Prices are never deleted.

### Messages

`GET /notifications` (ai) has `unread`, the number for the bell. `POST /notifications/read` marks all as seen. The texts are in the app: `template_name` says which one, `payload_json` fills it.

### Before/after slider and "Approve & Release Escrow"

1. `GET /jobs/{job_id}`: the keys are in `proof.before_photo_keys` and `proof.after_photo_keys`.
2. `POST /media/presign-download` for both lists.
3. The button calls `POST /jobs/{job_id}/approve`. This approves the proof **and** releases the escrow, so do not call release as well.
4. The warranty is issued a moment later. Poll `GET /jobs/{job_id}` until it is `COMPLETED`, then show `warranty.certificate_code`.

| `error_code` from approve | What to do |
|---|---|
| `ESCROW_RELEASE_FAILED` (503) | The approval is saved. Offer a retry of the same call. |
| `AMOUNT_MISMATCH` (409) | The worker's final amount differs from the amount held. Offer to release the held amount with `POST /escrow/{escrow_id}/release`, or to raise a dispute. |
| `INVALID_STATE_TRANSITION` (409) | For example, the escrow is disputed or not funded. Reload it. |

Try it with the seeded job "Main board trips when the geyser is on": log in as
`+12025550143`. Run the seed again for a new one after approving it.

### Public passport

`GET /passport/{slug}` needs no login and contains no address, names or phone
numbers, so it can be rendered on the server.
