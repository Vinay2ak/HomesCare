/**
 * What the app reads, in one place. Everything about homes is under ["homes"],
 * about repairs under ["jobs"], about quote checks under ["quotes"], about a
 * reviewer's work under ["reviews"], about the price book under ["prices"] and about
 * HomeCare's own fees under ["fees"], so each can be refreshed whole.
 */
import {
  infiniteQueryOptions,
  keepPreviousData,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import { ai, ApiError, core, escrow } from "@/lib/api-client";
import type { AssetCategory, JobStatus, PriceStatus } from "@/types/api";

const PAGE_SIZE = 20;
const nextOffset = (page: { offset: number; limit: number; total: number }) =>
  page.offset + page.limit < page.total ? page.offset + page.limit : undefined;

export const homesQuery = queryOptions({
  queryKey: ["homes"],
  queryFn: ({ signal }) => core.get("/homes", { signal }),
});

export const homeQuery = (home_id: string) =>
  queryOptions({
    queryKey: ["homes", home_id],
    queryFn: ({ signal }) => core.get("/homes/{home_id}", { path: { home_id }, signal }),
  });

export const homeSummaryQuery = (home_id: string) =>
  queryOptions({
    queryKey: ["homes", home_id, "summary"],
    queryFn: ({ signal }) => core.get("/homes/{home_id}/summary", { path: { home_id }, signal }),
  });

export const homeWarrantiesQuery = (home_id: string) =>
  queryOptions({
    queryKey: ["homes", home_id, "warranties"],
    queryFn: ({ signal }) => core.get("/homes/{home_id}/warranties", { path: { home_id }, signal }),
  });

export const timelineQuery = (home_id: string) =>
  infiniteQueryOptions({
    queryKey: ["homes", home_id, "timeline"],
    queryFn: ({ pageParam, signal }) =>
      core.get("/homes/{home_id}/timeline", {
        path: { home_id },
        query: { limit: PAGE_SIZE, offset: pageParam },
        signal,
      }),
    initialPageParam: 0,
    getNextPageParam: nextOffset,
  });

export const jobsQuery = infiniteQueryOptions({
  queryKey: ["jobs", "all"],
  queryFn: ({ pageParam, signal }) =>
    core.get("/jobs", { query: { limit: PAGE_SIZE, offset: pageParam }, signal }),
  initialPageParam: 0,
  getNextPageParam: nextOffset,
});

export const jobsByStatusQuery = (status: JobStatus) =>
  queryOptions({
    queryKey: ["jobs", "status", status],
    queryFn: ({ signal }) => core.get("/jobs", { query: { status, limit: 100 }, signal }),
  });

export const jobQuery = (job_id: string) =>
  queryOptions({
    queryKey: ["jobs", "detail", job_id],
    queryFn: ({ signal }) => core.get("/jobs/{job_id}", { path: { job_id }, signal }),
  });

/** The escrow with its ledger and disputes. Null when the job has none. */
export const jobEscrowQuery = (job_id: string) =>
  queryOptions({
    queryKey: ["jobs", "escrow", job_id],
    queryFn: async ({ signal }) => {
      try {
        return await escrow.get("/escrow/job/{job_id}", { path: { job_id }, signal });
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  });

/** Verified technicians, best rated first. */
export const workersQuery = (skill: AssetCategory | null) =>
  queryOptions({
    queryKey: ["workers", skill],
    queryFn: ({ signal }) => core.get("/workers", { query: { skill, limit: 10 }, signal }),
  });

export const diagnosisQuery = (diagnosis_id: string) =>
  queryOptions({
    queryKey: ["diagnoses", diagnosis_id],
    queryFn: ({ signal }) =>
      ai.get("/ai/diagnoses/{diagnosis_id}", { path: { diagnosis_id }, signal }),
    staleTime: Infinity, // A report never changes.
  });

/** A repair as its technician sees it, through their link. */
export const workerCardQuery = (worker_magic_token: string) =>
  queryOptions({
    queryKey: ["worker-link", worker_magic_token],
    queryFn: ({ signal }) =>
      core.get("/worker-link/{worker_magic_token}", { path: { worker_magic_token }, signal }),
  });

export const quotesQuery = infiniteQueryOptions({
  queryKey: ["quotes", "all"],
  queryFn: ({ pageParam, signal }) =>
    core.get("/quote-checks", { query: { limit: PAGE_SIZE, offset: pageParam }, signal }),
  initialPageParam: 0,
  getNextPageParam: nextOffset,
});

/** The newest few, for a home's dashboard. */
export const recentQuotesQuery = (home_id: string) =>
  queryOptions({
    queryKey: ["quotes", "home", home_id],
    queryFn: ({ signal }) => core.get("/quote-checks", { query: { home_id, limit: 3 }, signal }),
  });

const QUOTE_REFRESH: Record<string, number> = {
  LINK_SENT: 8_000,
  UPLOADED: 20_000,
  IN_REVIEW: 20_000,
};

export const quoteQuery = (quote_id: string) =>
  queryOptions({
    queryKey: ["quotes", "one", quote_id],
    queryFn: ({ signal }) => core.get("/quote-checks/{quote_id}", { path: { quote_id }, signal }),
    // The technician may send the quote, and the reviewer the verdict, at any moment.
    refetchInterval: ({ state }) => QUOTE_REFRESH[state.data?.status ?? "CLOSED"] ?? false,
  });

/** Open ones in the order they are due, finished ones newest first. */
export const reviewsQuery = (done: boolean) =>
  infiniteQueryOptions({
    queryKey: ["reviews", "all", done],
    queryFn: ({ pageParam, signal }) =>
      core.get("/reviews", { query: { done, limit: PAGE_SIZE, offset: pageParam }, signal }),
    initialPageParam: 0,
    getNextPageParam: nextOffset,
    refetchInterval: done ? false : 30_000,
  });

export const reviewQuery = (quote_id: string) =>
  queryOptions({
    queryKey: ["reviews", "one", quote_id],
    queryFn: ({ signal }) => core.get("/reviews/{quote_id}", { path: { quote_id }, signal }),
  });

/** Fair ranges in a city, or in all of India without one. */
export const priceBookQuery = (city: string | null) =>
  queryOptions({
    queryKey: ["prices", "book", city],
    queryFn: ({ signal }) => core.get("/price-book", { query: { city }, signal }),
    placeholderData: keepPreviousData,
  });

/** Single prices, the last added first. */
export const pricesQuery = (status: PriceStatus | null) =>
  infiniteQueryOptions({
    queryKey: ["prices", "all", status],
    queryFn: ({ pageParam, signal }) =>
      core.get("/price-book/prices", {
        query: { status, limit: PAGE_SIZE, offset: pageParam },
        signal,
      }),
    initialPageParam: 0,
    getNextPageParam: nextOffset,
  });

/** What HomeCare charges, and whether it can take payments. */
export const feesQuery = queryOptions({
  queryKey: ["fees", "prices"],
  queryFn: ({ signal }) => core.get("/payments/prices", { signal }),
  staleTime: 10 * 60_000,
});

/** The home's yearly plan. Null without one. */
export const homePlanQuery = (home_id: string) =>
  queryOptions({
    queryKey: ["fees", "plan", home_id],
    queryFn: ({ signal }) => core.get("/homes/{home_id}/plan", { path: { home_id }, signal }),
  });

/** Asks the payment service each time, because the family comes back before its message does. */
export const paymentQuery = (payment_id: string) =>
  queryOptions({
    queryKey: ["fees", "payment", payment_id],
    queryFn: ({ signal }) =>
      core.post("/payments/{payment_id}/refresh", { path: { payment_id }, signal }),
    refetchInterval: ({ state }) =>
      state.data?.status === "PENDING" && state.dataUpdateCount < 10 ? 3_000 : false,
  });

/** How Quote Check is doing, over the last days. */
export const metricsQuery = (days: number) =>
  queryOptions({
    queryKey: ["metrics", days],
    queryFn: ({ signal }) => core.get("/metrics", { query: { days }, signal }),
    placeholderData: keepPreviousData,
  });

export const notificationsQuery = queryOptions({
  queryKey: ["notifications"],
  queryFn: ({ signal }) => ai.get("/notifications", { query: { limit: PAGE_SIZE }, signal }),
  refetchInterval: 60_000,
});

/** Signed addresses of a quote's files by ID. They last 5 minutes. */
export const quoteFilesQuery = (quote_check_id: string, file_ids: string[]) =>
  queryOptions({
    queryKey: ["quote-files", quote_check_id, file_ids],
    queryFn: async ({ signal }) => {
      const { files } = await ai.get("/media/quote-checks/{quote_check_id}/files", {
        path: { quote_check_id },
        signal,
      });
      return new Map(files.map((file) => [file.id, file]));
    },
    enabled: file_ids.length > 0,
    staleTime: 4 * 60_000,
  });

/** Signed addresses by object key. They last 5 minutes. */
export const mediaQuery = (object_keys: string[]) =>
  queryOptions({
    queryKey: ["media", object_keys],
    queryFn: async ({ signal }) => {
      const { downloads } = await ai.post("/media/presign-download", {
        body: { object_keys },
        signal,
      });
      return new Map(downloads.map((item) => [item.object_key, item.download_url]));
    },
    enabled: object_keys.length > 0,
    staleTime: 4 * 60_000,
  });

/** After anything that moves a repair forward: homes show totals made from repairs. */
export function refreshRepairs(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ["jobs"] }),
    client.invalidateQueries({ queryKey: ["homes"] }),
  ]);
}
