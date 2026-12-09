"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, Clock } from "lucide-react";
import { useEffect } from "react";
import { BrandMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ProofForm } from "@/components/worker/proof-form";
import { ApiError, isMissing } from "@/lib/api-client";
import { clearDraft, forgetJob, rememberJob } from "@/lib/proof-draft";
import { workerCardQuery } from "@/lib/queries";
import { type Language, useLanguage } from "@/lib/use-language";
import { cn } from "@/lib/utils";
import { WORKER_TEXT, type WorkerText, workerError } from "@/lib/worker-text";
import type { WorkerJobCard } from "@/types/api";

/** The technician's side, for one thumb and a slow network. Their link is their login. */
export function WorkerShell({ children }: { children: (text: WorkerText) => React.ReactNode }) {
  const [language, setLanguage] = useLanguage();
  return (
    <div
      lang={language}
      // Tight letter spacing breaks the line that joins Hindi letters.
      className="mx-auto min-h-dvh max-w-[480px] px-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))] lang-hi:[&_h1]:tracking-normal lang-hi:[&_h2]:tracking-normal"
    >
      <header className="flex h-[72px] items-center justify-between gap-4">
        <BrandMark className="size-8" />
        <LanguageToggle language={language} onChange={setLanguage} />
      </header>
      <main>{children(WORKER_TEXT[language])}</main>
    </div>
  );
}

interface LanguageToggleProps {
  language: Language;
  onChange: (language: Language) => void;
}

function LanguageToggle({ language, onChange }: LanguageToggleProps) {
  return (
    <div role="group" aria-label="Language / भाषा" className="flex rounded-full border bg-card p-1">
      {(["en", "hi"] as const).map((option) => (
        <button
          key={option}
          type="button"
          lang={option}
          aria-pressed={language === option}
          onClick={() => onChange(option)}
          className={cn(
            "h-11 rounded-full px-4 text-base font-medium transition-colors",
            language === option && "bg-primary text-primary-foreground",
          )}
        >
          {option === "en" ? "English" : "हिंदी"}
        </button>
      ))}
    </div>
  );
}

export function WorkerPage({ token }: { token: string }) {
  return <WorkerShell>{(text) => <WorkerJob token={token} text={text} />}</WorkerShell>;
}

function WorkerJob({ token, text }: { token: string; text: WorkerText }) {
  const card = useQuery(workerCardQuery(token));
  const isClosed = card.error instanceof ApiError && card.error.status === 410;
  const isOver = isClosed || isMissing(card.error);
  const isSent = card.data?.status === "PROOF_SUBMITTED";

  useEffect(() => {
    if (isOver) forgetJob(token);
    else if (card.data) rememberJob(token);
    if (isOver || isSent) clearDraft(token);
  }, [card.data, isOver, isSent, token]);

  if (isClosed) return <Notice title={text.closedTitle}>{text.closed}</Notice>;
  if (isOver) return <Notice title={text.badLinkTitle}>{text.badLink}</Notice>;
  if (card.isPending) return <JobSkeleton label={text.loading} />;
  // A failed refresh must not throw away a form that is half filled in.
  if (!card.data) {
    return (
      <Notice title={workerError(card.error, text)}>
        <Button
          className="mt-3 h-14 w-full text-[17px]"
          aria-disabled={card.isFetching}
          onClick={() => void card.refetch()}
        >
          {card.isFetching ? text.loading : text.tryAgain}
        </Button>
      </Notice>
    );
  }

  const job = card.data;
  return (
    <>
      {isSent && <Sent job={job} text={text} />}
      <JobSummary job={job} />
      {job.can_submit_proof ? (
        <ProofForm token={token} job={job} text={text} />
      ) : (
        !isSent && <Notice title={text.notReadyTitle}>{text.notReady}</Notice>
      )}
    </>
  );
}

function JobSummary({ job }: { job: WorkerJobCard }) {
  const place = [job.flat_number, job.society_name, job.city].filter(Boolean).join(", ");
  const appliance = [job.asset_brand, job.asset_model_number].filter(Boolean).join(" ");
  return (
    <section className="mb-8 rounded-2xl border bg-card p-5">
      <p className="text-lg leading-6 font-semibold wrap-anywhere">{job.home_nickname}</p>
      <p className="mt-1 text-base wrap-anywhere">{place}</p>
      <div className="mt-4 border-t pt-4">
        <h1 className="text-xl leading-7 wrap-anywhere">{job.title}</h1>
        {appliance && <p className="mt-1 text-base wrap-anywhere">{appliance}</p>}
        {job.description !== job.title && (
          <p className="mt-2 text-base leading-6 wrap-anywhere whitespace-pre-line">
            {job.description}
          </p>
        )}
      </div>
    </section>
  );
}

function Sent({ job, text }: { job: WorkerJobCard; text: WorkerText }) {
  return (
    <section
      role="status"
      className="mb-5 animate-in rounded-2xl bg-forest p-6 text-white duration-300 fade-in-0"
    >
      <span className="flex size-14 items-center justify-center rounded-full bg-white text-forest">
        <Check className="size-8 [stroke-width:2.5]" />
      </span>
      <h2 className="mt-5 text-[28px] leading-9">{text.sentTitle}</h2>
      <p className="mt-2 text-lg leading-7">
        {job.job_source === "PLATFORM_BOOKED" ? text.sentPaid : text.sentLocal}
      </p>
      <p className="mt-5 inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-base font-medium text-foreground">
        <Clock className="size-5" />
        {text.sentBadge}
      </p>
      <p className="mt-4 text-base">{text.closeHint}</p>
    </section>
  );
}

export function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border bg-card p-6">
      <h2 className="text-2xl leading-8">{title}</h2>
      <div className="mt-2 text-lg leading-7">{children}</div>
    </section>
  );
}

function JobSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className="grid gap-8">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-44 rounded-2xl" />
      {[1, 2, 3].map((step) => (
        <div key={step} className="grid grid-cols-[2.25rem_1fr] gap-3">
          <Skeleton className="size-9 rounded-full" />
          <div>
            <Skeleton className="h-7 w-48" />
            <Skeleton className="mt-4 h-14" />
          </div>
        </div>
      ))}
    </div>
  );
}
