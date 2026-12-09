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
