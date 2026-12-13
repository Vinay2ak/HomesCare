"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { BadgeCheck, ChevronRight, ShieldCheck, UserRound } from "lucide-react";
import Link from "next/link";
import { EmptyState, ListSkeleton, LoadError } from "@/components/page";
import { Button } from "@/components/ui/button";
import { formatInr, formatLedgerDate } from "@/lib/format";
import type { Text } from "@/lib/language";
import { timelineQuery } from "@/lib/queries";
import { useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";
import type { TimelineEntry } from "@/types/api";

const EVENT: Record<TimelineEntry["event_type"], Text> = {
  JOB_CREATED: { en: "Reported", hi: "बताया गया" },
  PROOF_SUBMITTED: { en: "Repaired, with photo proof", hi: "ठीक हुआ, फ़ोटो के साथ" },
  WARRANTY_ISSUED: { en: "Warranty issued", hi: "वारंटी मिली" },
};

export function TimelineTab({ homeId }: { homeId: string }) {
  const t = useText();
  const timeline = useInfiniteQuery(timelineQuery(homeId));
  const entries = timeline.data?.pages.flatMap((page) => page.items) ?? [];

  if (timeline.isPending) return <ListSkeleton rows={4} />;
  if (entries.length === 0 && timeline.isError) {
    return <LoadError error={timeline.error} onRetry={() => void timeline.refetch()} />;
  }
  if (entries.length === 0) {
    return (
      <EmptyState title={t("Nothing has happened yet", "अभी कुछ नहीं हुआ")}>
        {t(
          "Each repair adds a dated entry here: what was wrong, who fixed it, what it cost and what is still under warranty.",
          "हर मरम्मत यहाँ तारीख़ के साथ जुड़ती है: क्या ख़राब था, किसने ठीक किया, कितना लगा और क्या अब भी वारंटी में है।",
        )}
      </EmptyState>
    );
  }
  return (
    <>
      <ol>
        {entries.map((entry, index) => (
          <Entry
            key={`${entry.event_type}-${entry.entity_id}`}
            entry={entry}
            // A day is written once, at its first entry.
            showDate={
              formatLedgerDate(entry.occurred_at) !==
              (entries[index - 1] && formatLedgerDate(entries[index - 1].occurred_at))
            }
            last={index === entries.length - 1 && !timeline.hasNextPage}
          />
        ))}
      </ol>
      {timeline.hasNextPage && (
        <Button
          variant="outline"
          className="mt-6 md:ml-[9.5rem]"
          aria-disabled={timeline.isFetchingNextPage}
          onClick={() => !timeline.isFetchingNextPage && void timeline.fetchNextPage()}
        >
          {timeline.isFetchingNextPage
            ? t("Loading…", "लोड हो रहा है…")
            : t("Show earlier", "पहले वाली दिखाएँ")}
        </Button>
      )}
    </>
  );
}

interface EntryProps {
  entry: TimelineEntry;
  showDate: boolean;
  last: boolean;
}

function Entry({ entry, showDate, last }: EntryProps) {
  const t = useText();
  const date = (
    <time dateTime={entry.occurred_at} className="figure text-[13px] text-muted-foreground">
      {formatLedgerDate(entry.occurred_at)}
    </time>
  );
  const isReport = entry.event_type === "JOB_CREATED";
  const isProof = entry.event_type === "PROOF_SUBMITTED";
  return (
    <li className="grid grid-cols-[0.75rem_1fr] gap-x-4 md:grid-cols-[6.5rem_0.75rem_1fr] md:gap-x-6">
      <div className="hidden pt-4 text-right md:block">{showDate && date}</div>
      <div aria-hidden className="relative">
        <span className={cn("absolute left-1/2 w-px bg-input", last ? "h-6" : "h-full")} />
        <span
          className={cn(
            "absolute top-[18px] left-1/2 size-2.5 -translate-x-1/2 rounded-full border-2 border-background",
            entry.event_type === "WARRANTY_ISSUED"
              ? "bg-forest"
              : isProof
                ? "bg-foreground"
                : "bg-muted-foreground",
          )}
        />
      </div>
      <Link
        href={`/jobs/${entry.job_id}`}
        className="group mb-1 flex items-start justify-between gap-4 rounded-xl px-3 py-3.5 transition-colors hover:bg-secondary"
      >
        <div className="min-w-0">
          {showDate && <p className="mb-1.5 md:hidden">{date}</p>}
          <p className="text-sm text-muted-foreground">{t(EVENT[entry.event_type])}</p>
          <h3 className="mt-0.5 font-sans text-[15px] font-medium tracking-normal wrap-anywhere">
            {entry.title}
          </h3>
          {!isReport && (
            <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
              <WorkerBadge source={entry.job_source} />
              {entry.certificate_code && (
                <span className="inline-flex items-center gap-1.5 text-forest">
                  <ShieldCheck className="size-4" />
                  <span className="figure">{entry.certificate_code}</span>
                </span>
              )}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isProof && entry.final_amount_inr !== null && (
            <span className="figure text-[15px]">{formatInr(entry.final_amount_inr)}</span>
          )}
          <ChevronRight className="size-4 text-muted-foreground" />
        </div>
      </Link>
    </li>
  );
}

function WorkerBadge({ source }: { source: TimelineEntry["job_source"] }) {
  const t = useText();
  const Icon = source === "PLATFORM_BOOKED" ? BadgeCheck : UserRound;
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon className="size-4" />
      {source === "PLATFORM_BOOKED"
        ? t("Platform Verified", "HomeCare का जाँचा हुआ")
        : t("Local Technician Logged", "अपना टेक्नीशियन")}
    </span>
  );
}
