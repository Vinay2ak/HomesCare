/**
 * What the app reads, in one place. Everything about homes is under ["homes"]
 * and everything about repairs under ["jobs"], so each can be refreshed whole.
 */
import { infiniteQueryOptions, type QueryClient, queryOptions } from "@tanstack/react-query";
import { ai, ApiError, core, escrow } from "@/lib/api-client";
import type { AssetCategory, JobStatus } from "@/types/api";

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
