import { create } from "zustand";
import type { TokenResponse, User } from "@/types/api";

/**
 * - `restoring`: the page just loaded and we are asking for a token
 * - `unreachable`: a session may exist, but the server did not answer
 */
export type AuthStatus = "restoring" | "authenticated" | "anonymous" | "unreachable";

interface AuthState {
  status: AuthStatus;
  user: User | null;
  /** Held in memory only. The httpOnly refresh cookie survives a reload. */
  accessToken: string | null;
  signIn: (session: TokenResponse) => void;
  signOut: () => void;
  setUser: (user: User) => void;
  setStatus: (status: "restoring" | "unreachable") => void;
}

export const useAuthStore = create<AuthState>()((set) => ({
  status: "restoring",
  user: null,
  accessToken: null,
  signIn: ({ access_token, user }) =>
    set({ status: "authenticated", accessToken: access_token, user }),
  signOut: () => set({ status: "anonymous", accessToken: null, user: null }),
  setUser: (user) => set({ user }),
  setStatus: (status) => set({ status }),
}));
