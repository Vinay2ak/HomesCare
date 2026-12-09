import { core, refreshAccessToken } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import type { TokenResponse } from "@/types/api";

// Says only that this browser has logged in, so that first-time visitors do
// not trigger a refresh that must fail. It is not a credential.
const SESSION_HINT = "homecare.session";

export function startSession(session: TokenResponse) {
  localStorage.setItem(SESSION_HINT, "1");
  useAuthStore.getState().signIn(session);
}

export async function restoreSession() {
  const { setStatus, signOut } = useAuthStore.getState();
  if (!localStorage.getItem(SESSION_HINT)) return signOut();
  setStatus("restoring");
  try {
    const token = await refreshAccessToken();
    if (!token) localStorage.removeItem(SESSION_HINT);
  } catch {
    setStatus("unreachable");
  }
}

/** Throws, and stays logged in, if the server could not end the session. */
export async function logOut() {
  await core.post("/auth/logout");
  localStorage.removeItem(SESSION_HINT);
  useAuthStore.getState().signOut();
}

/** Follow a login or logout made in another tab. Returns the cleanup function. */
export function watchOtherTabs() {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== SESSION_HINT) return;
    if (event.newValue) void restoreSession();
    else useAuthStore.getState().signOut();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

/** The `next` parameter of /login, if it leads to a page of this site. */
export function destinationAfterLogin(): string {
  const next = new URLSearchParams(window.location.search).get("next");
  if (!next) return "/dashboard";
  const url = new URL(next, window.location.origin);
  return url.origin === window.location.origin && url.pathname !== "/login"
    ? url.pathname + url.search
    : "/dashboard";
}
