"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import Link from "next/link";
import { JobStatusLabel } from "@/components/job-status";
import { EmptyState, ListSkeleton, LoadError, PageHeading } from "@/components/page";
import { Button } from "@/components/ui/button";
import { formatDate, formatInr } from "@/lib/format";
import { jobsQuery } from "@/lib/queries";
import { useText } from "@/lib/use-language";
import type { Job } from "@/types/api";

export default function JobsPage() {
  const t = useText();
  const jobs = useInfiniteQuery(jobsQuery);
  const items = jobs.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <PageHeading title={t("Repairs", "मरम्मत")} />
      {jobs.isPending ? (
        <ListSkeleton rows={4} />
      ) : jobs.isError && items.length === 0 ? (
        <LoadError error={jobs.error} onRetry={() => void jobs.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState title={t("No repairs yet", "अभी कोई मरम्मत नहीं")}>
          {t(
            "Every repair is listed here with its price, photos and warranty.",
            "हर मरम्मत कीमत, फ़ोटो और वारंटी के साथ यहाँ दिखती है।",
          )}
        </EmptyState>
      ) : (
        <>
          <ul className="divide-y rounded-xl border bg-card">
            {items.map((job) => (
              <JobRow key={job.id} job={job} />
            ))}
          </ul>
          {jobs.hasNextPage && (
            <Button
              variant="outline"
              className="mt-5"
              disabled={jobs.isFetchingNextPage}
              onClick={() => void jobs.fetchNextPage()}
            >
              {jobs.isFetchingNextPage ? t("Loading", "लोड हो रहा है") : t("Show more", "और दिखाएँ")}
            </Button>
          )}
        </>
      )}
    </>
  );
}

function JobRow({ job }: { job: Job }) {
  return (
    <li className="first:[&>a]:rounded-t-xl last:[&>a]:rounded-b-xl">
      <Link
        href={`/jobs/${job.id}`}
        className="flex items-start justify-between gap-4 px-5 py-4 transition-colors hover:bg-secondary/60 md:px-6"
      >
        <div className="min-w-0">
          <h2 className="font-sans text-[15px] font-medium tracking-normal">{job.title}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <JobStatusLabel status={job.status} source={job.job_source} />
            <span>{formatDate(job.created_at)}</span>
          </p>
        </div>
        <Price job={job} />
      </Link>
    </li>
  );
}

function Price({ job }: { job: Job }) {
  const t = useText();
  if (job.final_amount_inr !== null) {
    return <p className="figure shrink-0 text-[15px]">{formatInr(job.final_amount_inr)}</p>;
  }
  if (job.estimated_max_inr === 0) return null;
  return (
    <p className="shrink-0 text-right text-sm text-muted-foreground">
      <span className="figure block">
        {formatInr(job.estimated_min_inr)}–{formatInr(job.estimated_max_inr)}
      </span>
      {t("estimate", "अनुमान")}
    </p>
  );
}
