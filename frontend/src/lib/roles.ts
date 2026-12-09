import type { User } from "@/types/api";

/** Technicians and admins have no homes of their own in the app. */
export const ownsHomes = (user: User) => user.role === "homeowner" || user.role === "tenant";
