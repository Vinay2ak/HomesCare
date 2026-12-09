import "server-only";
import { createHash } from "node:crypto";
import { cache } from "react";
import { core, isMissing } from "@/lib/api-client";
import type { Passport, PassportWarranty } from "@/types/api";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PassportRecord {
  passport: Passport;
  warranties: (PassportWarranty & { daysLeft: number })[];
  readAt: string;
  /** Changes whenever anything in the record does. */
  fingerprint: string;
}

/** Null when there is no such passport. Shared by the page and its metadata. */
export const getPassport = cache(async (slug: string): Promise<PassportRecord | null> => {
  let passport: Passport;
  try {
    passport = await core.get("/passport/{public_passport_slug}", {
      path: { public_passport_slug: slug },
    });
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  const now = Date.now();
  const digest = createHash("sha256").update(JSON.stringify(passport)).digest("hex");
  return {
    passport,
    warranties: passport.active_warranties.map((warranty) => ({
      ...warranty,
      daysLeft: Math.max(0, Math.ceil((Date.parse(warranty.expires_at) - now) / DAY_MS)),
    })),
    readAt: new Date(now).toISOString(),
    fingerprint: group(digest.slice(0, 16)),
  };
});

/** "7jcgfc9jttfy" becomes "HP-7JCG-FC9J-TTFY". */
export const passportId = (slug: string) => `HP-${group(slug)}`;

const group = (text: string) =>
  text
    .toUpperCase()
    .match(/.{1,4}/g)
    ?.join("-") ?? "";
