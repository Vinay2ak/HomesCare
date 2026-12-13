/** The technician's or parent's side of a quote check: one link, tied to one phone. */
import { queryOptions } from "@tanstack/react-query";
import { ai, ApiError, core } from "@/lib/api-client";
import type { Language } from "@/lib/language";
import { agreedText } from "@/lib/privacy-text";
import type { GuestQuote, QuoteAppliance } from "@/types/api";

const storageKey = (token: string) => `homecare.quote.${token}`;
// For browsers that refuse storage: the link then lasts until the page is closed.
const inMemory = new Map<string, string>();

function readDeviceKey(token: string): string | null {
  try {
    return localStorage.getItem(storageKey(token)) ?? inMemory.get(token) ?? null;
  } catch {
    return inMemory.get(token) ?? null;
  }
}

function saveDeviceKey(token: string, key: string) {
  inMemory.set(token, key);
  try {
    localStorage.setItem(storageKey(token), key);
  } catch {
    // Kept in memory above.
  }
}

/** 32 random bytes in URL-safe base64, as the backend expects. */
function newDeviceKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace("=", "");
}

/** Before "Start" there is only the appliance; after it, the quote and this phone's key. */
export type LinkState =
  { key: null; asset: QuoteAppliance } | { key: string; asset: QuoteAppliance; quote: GuestQuote };

const opened = (key: string, quote: GuestQuote): LinkState => ({ key, asset: quote.asset, quote });

export const quoteLinkQuery = (link_token: string) =>
  queryOptions({
    queryKey: ["quote-link", link_token],
    queryFn: async ({ signal }): Promise<LinkState> => {
      const device_key = readDeviceKey(link_token);
      if (device_key) {
        try {
          return opened(
            device_key,
            await core.get("/quote-upload/{device_key}", { path: { device_key }, signal }),
          );
        } catch (error) {
          // "Start" never arrived, so the link is still free for this phone.
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        }
      }
      const asset = await core.get("/quote-link/{link_token}", { path: { link_token }, signal });
      return { key: null, asset };
    },
  });

/**
 * Called when the person who lives there has agreed to photos, in the language they read it in.
 * Saves the key before sending it, so a lost answer does not lock this phone out.
 */
export async function startQuoteLink(link_token: string, language: Language): Promise<LinkState> {
  const device_key = readDeviceKey(link_token) ?? newDeviceKey();
  saveDeviceKey(link_token, device_key);
  return opened(
    device_key,
    await core.post("/quote-link/{link_token}/start", {
      path: { link_token },
      body: { device_key, consent: agreedText(language) },
    }),
  );
}

export const quoteUploadsQuery = (device_key: string) =>
  queryOptions({
    queryKey: ["quote-uploads", device_key],
    queryFn: ({ signal }) =>
      ai.get("/media/quote-upload/{device_key}/files", { path: { device_key }, signal }),
    refetchInterval: ({ state }) =>
      state.data?.some(({ status }) => status === "PROCESSING") ? 1_500 : false,
  });
