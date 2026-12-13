/** Address of the backend's gateway, without a trailing slash. */
export const API_ADDRESS = (
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000"
).replace(/\/$/, "");

/**
 * These set or read the login cookie. The browser calls them on this site's own address, which
 * passes them on (see next.config.ts): a strict cookie is never sent from one site to another.
 */
export const COOKIE_PATHS = ["verify-otp", "two-step", "refresh", "logout"];
