"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PaidChart } from "@/components/numbers/paid-chart";
import { PriceCounts } from "@/components/numbers/price-counts";
import { ListSkeleton, LoadError, PageHeading } from "@/components/page";
import { Segmented } from "@/components/segmented";
import { formatPaise } from "@/lib/format";
import { metricsQuery } from "@/lib/queries";
import type { Metrics } from "@/types/api";

type Period = "7" | "30" | "91";

const share = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)}%` : "None yet";
const outOf = (part: number, whole: number, what: string) =>
  whole ? `${part} of ${whole} ${what}` : `No ${what} in this time`;

export default function NumbersPage() {
  const [period, setPeriod] = useState<Period>("30");
  const metrics = useQuery(metricsQuery(Number(period)));
  return (
    <>
      <PageHeading title="Numbers" />
      <Segmented<Period>
        label="Time"
        options={[
          { value: "7", label: "7 days" },
          { value: "30", label: "30 days" },
          { value: "91", label: "13 weeks" },
        ]}
        value={period}
        onChange={setPeriod}
      />
      {metrics.data ? (
        <div
          aria-busy={metrics.isPlaceholderData}
          className="grid gap-5 transition-opacity aria-busy:opacity-60"
        >
          <Headline metrics={metrics.data} />
          <PaidChart key={metrics.data.since} days={metrics.data.paid_per_day} />
          <div className="grid items-start gap-5 md:grid-cols-2">
            <Checking metrics={metrics.data} />
            <Money metrics={metrics.data} />
          </div>
          <PriceCounts counts={metrics.data.price_counts} />
        </div>
      ) : metrics.error ? (
        <LoadError error={metrics.error} onRetry={() => void metrics.refetch()} />
      ) : (
        <ListSkeleton rows={4} />
      )}
    </>
  );
}

/** The three that decide whether Quote Check is worth building further. */
function Headline({ metrics }: { metrics: Metrics }) {
  const { paid_per_day, finished, changed, saved_paise } = metrics;
  const paid = paid_per_day.reduce((sum, { count }) => sum + count, 0);
  const each = finished ? Math.round(saved_paise / finished / 100) * 100 : 0;
  return (
    <dl className="grid divide-y rounded-2xl border bg-card sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      <Figure
        label="Paid checks"
        value={String(paid)}
        note={metrics.paid_by_plan ? `${metrics.paid_by_plan} of them by a plan` : "By fee or plan"}
      />
      <Figure
        label="Quotes that changed"
        value={share(changed, finished)}
        note={outOf(changed, finished, "finished repairs")}
      />
      <Figure
        label={each < 0 ? "Paid extra per repair" : "Saved per repair"}
        value={finished ? formatPaise(Math.abs(each)) : "None yet"}
        note={
          finished
            ? `${formatPaise(Math.abs(saved_paise))} in all, against the first quotes`
            : "First quote minus final price"
        }
      />
    </dl>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex flex-col px-5 py-5 sm:px-6">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-heading text-[32px] leading-10 font-semibold tracking-tight">
        {value}
      </dd>
      <dd className="mt-1 text-sm leading-5 text-muted-foreground">{note}</dd>
    </div>
  );
}

function Checking({ metrics }: { metrics: Metrics }) {
  const { verdicts, verdicts_on_time, median_verdict_minutes: wait } = metrics;
  return (
    <Facts title="Checking">
      <Fact label="Verdicts within 30 minutes" note={outOf(verdicts_on_time, verdicts, "verdicts")}>
        {share(verdicts_on_time, verdicts)}
      </Fact>
      <Fact label="Usual wait for a verdict" note="Nights are counted too">
        {wait === null ? "None yet" : formatMinutes(wait)}
      </Fact>
      <Fact
        label="Reviewer agreed with the suggestion"
        note={outOf(metrics.agreed_items, metrics.suggested_items, "items")}
      >
        {share(metrics.agreed_items, metrics.suggested_items)}
      </Fact>
    </Facts>
  );
}

function Money({ metrics }: { metrics: Metrics }) {
  return (
    <Facts title="Answers and income">
      <Fact label="Quotes approved">{metrics.approved}</Fact>
      <Fact label="New quote asked for">{metrics.revised}</Fact>
      <Fact label="Quotes rejected">{metrics.rejected}</Fact>
      <Fact label="Plans sold">{metrics.plans_sold}</Fact>
      <Fact label="HomeCare's fees">{formatPaise(metrics.income_paise)}</Fact>
    </Facts>
  );
}

function formatMinutes(minutes: number) {
  if (minutes < 1) return "Under 1 min";
  return minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} hours`;
}

function Facts({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card">
      <h2 className="px-5 pt-5 text-lg sm:px-6">{title}</h2>
      <dl className="mt-2 divide-y">{children}</dl>
    </section>
  );
}

interface FactProps {
  label: string;
  note?: string;
  children: React.ReactNode;
}

function Fact({ label, note, children }: FactProps) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 px-5 py-3.5 text-[15px] sm:px-6">
      <dt>{label}</dt>
      <dd className="figure font-medium">{children}</dd>
      {note && <dd className="col-span-2 mt-0.5 text-sm text-muted-foreground">{note}</dd>}
    </div>
  );
}
