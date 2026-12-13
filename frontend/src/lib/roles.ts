import type { User } from "@/types/api";

/** Technicians, reviewers and admins have no homes of their own in the app. */
export const ownsHomes = (user: User) => user.role === "homeowner" || user.role === "tenant";

/** Who may add to the price book, and decide which prices count. */
export const keepsPrices = (user: User) => user.role === "admin";

/** Who may see how Quote Check is doing as a whole. */
export const seesNumbers = (user: User) => user.role === "admin";

/** Who may judge the prices of other families' quotes. */
export const reviewsQuotes = (user: User) => user.role === "reviewer" || user.role === "admin";
