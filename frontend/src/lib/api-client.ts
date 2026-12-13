/**
 * Typed access to the three backend services:
 *
 *   const job = await core.get("/jobs/{job_id}", { path: { job_id } });
 *
 * Paths, parameters, bodies and results are checked against the generated
 * OpenAPI types. Failures are thrown as ApiError.
 */
import { API_ADDRESS, COOKIE_PATHS } from "@/lib/api-address";
import { errorText } from "@/lib/error-text";
import { useAuthStore } from "@/stores/auth-store";
import type { ErrorBody, TokenResponse } from "@/types/api";
import type { paths as AiPaths } from "@/types/generated/ai";
import type { paths as CorePaths } from "@/types/generated/core";
import type { paths as EscrowPaths } from "@/types/generated/escrow";

export class ApiError extends Error {
  constructor(
    /** 0 when the server could not be reached. */
    readonly status: number,
    readonly errorCode: string,
    message: string,
    readonly details: unknown = null,
    readonly requestId: string | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }

  get isClientError() {
    return this.status >= 400 && this.status < 500;
  }
}

/** The record does not exist, is someone else's, or its ID is malformed. */
export const isMissing = (error: unknown) =>
  error instanceof ApiError && (error.status === 404 || error.status === 422);

/** Text that is safe to show for any thrown value, in the language of the page. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiError
    ? errorText(error.errorCode, error.message)
    : errorText("UNKNOWN", "Something went wrong. Please try again.");
}

/**
 * One key per user action. Create it when the button is pressed and pass the
 * same key to every retry, so that a payment happens once.
 */
export function createIdempotencyKey(): string {
  return crypto.randomUUID();
}

// --- Types derived from the OpenAPI paths -----------------------------------

type Method = "get" | "post" | "patch" | "delete";
type Operation = { responses: object };
type PathsWith<Paths, M extends Method> = {
  [P in keyof Paths]: Paths[P] extends Record<M, Operation> ? P : never;
}[keyof Paths] &
  string;

type Json<T> = T extends { content: { "application/json": infer Body } } ? Body : undefined;
type Success<Op> = Op extends { responses: infer R }
  ? Json<R[Extract<keyof R, 200 | 201 | 202 | 204>]>
  : never;

type Params<Op, Kind extends string> = Op extends { parameters: infer P }
  ? Kind extends keyof P
    ? NonNullable<P[Kind]>
    : never
  : never;
type PathOption<Op> = [Params<Op, "path">] extends [never]
  ? { path?: never }
  : { path: Params<Op, "path"> };
type QueryOption<Op> = [Params<Op, "query">] extends [never]
  ? { query?: never }
  : { query?: Params<Op, "query"> };
type BodyOption<Op> = Op extends { requestBody: infer B }
  ? { body: Json<B> }
  : Op extends { requestBody?: infer B }
    ? { body?: Json<NonNullable<B>> }
    : { body?: never };
// In tuples because a bare `never` would satisfy any condition.
type IdempotencyOption<Op> = [Params<Op, "header">] extends [never]
  ? { idempotencyKey?: never }
  : [Params<Op, "header">] extends [{ "Idempotency-Key": string }]
    ? { idempotencyKey: string }
    : { idempotencyKey?: never };

type Options<Op> = PathOption<Op> &
  QueryOption<Op> &
  BodyOption<Op> &
  IdempotencyOption<Op> & { signal?: AbortSignal };
type Args<Op> = object extends Options<Op> ? [options?: Options<Op>] : [options: Options<Op>];

interface RawOptions {
  path?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

// --- Requests ---------------------------------------------------------------

const needsCookie = (service: string, template: string) =>
  service === "core" && COOKIE_PATHS.some((name) => template === `/auth/${name}`);

function buildUrl(service: string, template: string, { path = {}, query = {} }: RawOptions) {
  const pathname = template.replace(/\{(\w+)\}/g, (_, name: string) =>
    encodeURIComponent(String(path[name])),
  );
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) search.set(name, String(value));
  }
  const address = needsCookie(service, template) ? "" : API_ADDRESS;
  return `${address}/api/${service}${pathname}${search.size ? `?${search}` : ""}`;
}

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "We can't reach HomeCare right now. Check your connection and try again.",
    );
  }
}

async function parseError(response: Response): Promise<ApiError> {
  const body = (await response.json().catch(() => null)) as Partial<ErrorBody> | null;
  return new ApiError(
    response.status,
    body?.error_code ?? `HTTP_${response.status}`,
    body?.message ?? "Something went wrong. Please try again.",
    body?.details ?? null,
    body?.request_id ?? response.headers.get("X-Request-ID"),
  );
}

async function request(
  service: string,
  method: Method,
  template: string,
  options: RawOptions = {},
): Promise<unknown> {
  const url = buildUrl(service, template, options);
  // These work without an access token.
  const isAuth = service === "core" && /^\/auth\/(?!me$)/.test(template);

  const attempt = (token: string | null) => {
    const headers = new Headers();
    if (options.body !== undefined) headers.set("Content-Type", "application/json");
    if (options.idempotencyKey) headers.set("Idempotency-Key", options.idempotencyKey);
    if (token && !isAuth) headers.set("Authorization", `Bearer ${token}`);
    return send(url, {
      method: method.toUpperCase(),
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: needsCookie(service, template) ? "same-origin" : "omit",
      signal: options.signal,
    });
  };

  const token = useAuthStore.getState().accessToken;
  let response = await attempt(token);
  if (response.status === 401 && token && !isAuth) {
    // Another request may have refreshed the token while this one was away.
    const current = useAuthStore.getState().accessToken;
    const fresh = current && current !== token ? current : await refreshAccessToken();
    if (fresh) response = await attempt(fresh);
  }
  if (!response.ok) throw await parseError(response);
  return response.status === 204 ? undefined : response.json();
}

let refreshing: Promise<string | null> | null = null;

/**
 * Exchange the refresh cookie for a new access token. Simultaneous callers
 * share one request. Returns null, and signs out, if the session has ended;
 * throws if the server could not answer, which leaves the session alone.
 */
export function refreshAccessToken(): Promise<string | null> {
  refreshing ??= (async () => {
    try {
      const session = (await request("core", "post", "/auth/refresh")) as TokenResponse;
      useAuthStore.getState().signIn(session);
      return session.access_token;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        useAuthStore.getState().signOut();
        return null;
      }
      throw error;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

function createClient<Paths>(service: string) {
  const method =
    <M extends Method>(name: M) =>
    <P extends PathsWith<Paths, M>>(
      path: P,
      ...[options]: Args<Paths[P][M & keyof Paths[P]]>
    ): Promise<Success<Paths[P][M & keyof Paths[P]]>> =>
      request(service, name, path, options as RawOptions | undefined) as Promise<
        Success<Paths[P][M & keyof Paths[P]]>
      >;
  return {
    get: method("get"),
    post: method("post"),
    patch: method("patch"),
    delete: method("delete"),
  };
}

export const core = createClient<CorePaths>("core");
export const escrow = createClient<EscrowPaths>("escrow");
export const ai = createClient<AiPaths>("ai");
