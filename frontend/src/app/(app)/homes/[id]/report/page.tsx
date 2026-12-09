"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { BackLink, ListSkeleton, LoadError, NotFound } from "@/components/page";
import { CaptureStep } from "@/components/report/capture-step";
import { DiagnosisReport, DiagnosisSkeleton } from "@/components/report/diagnosis-report";
import { FixStep, useCreateLocalJob } from "@/components/report/fix-step";
import { Button } from "@/components/ui/button";
import { WorkerLink } from "@/components/worker-link";
import { ai, isMissing } from "@/lib/api-client";
import {
  assetIdOf,
  describe,
  EMPTY_ISSUE,
  type Issue,
  isComplete,
  type IssueSummary,
} from "@/lib/issue";
import { diagnosisQuery, homeQuery } from "@/lib/queries";
import { uploadPhoto } from "@/lib/upload";
import { usePhotoUploads } from "@/lib/use-photo-uploads";
import type { HomeDetail, Job } from "@/types/api";

const MAX_PHOTOS = 5;

export default function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const isLocal = useSearchParams().get("log") === "local";
  const home = useQuery(homeQuery(id));

  if (isMissing(home.error)) {
    return (
      <NotFound title="We can't find this home">
        It may belong to another account, or the link may be incomplete.
      </NotFound>
    );
  }
  return (
    <div className="mx-auto max-w-2xl">
      <BackLink href={`/homes/${id}`}>{home.data?.nickname ?? "Home"}</BackLink>
      {home.isPending ? (
        <ListSkeleton rows={4} />
      ) : home.isError ? (
        <LoadError error={home.error} onRetry={() => void home.refetch()} />
      ) : isLocal ? (
        <LogLocalRepair home={home.data} />
      ) : (
        <ReportIssue home={home.data} />
      )}
    </div>
  );
}

type Step = "capture" | "report" | "fix" | "linked";

const HEADINGS: Record<Step, { title: string; text: string }> = {
  capture: {
    title: "What's wrong?",
    text: "Show us the problem. You'll know the likely cause and a fair price before anyone visits.",
  },
  report: {
    title: "Before you call anyone",
    text: "Keep this open when you talk to a technician.",
  },
  fix: { title: "How do you want to fix it?", text: "Either way, it goes on your home's record." },
  linked: {
    title: "Send this to your technician",
    text: "They add before and after photos from their phone. You'll see them here to approve.",
  },
};

/**
 * The address says which step is open (?diagnosis= and &step=fix), so the phone's
 * back button steps back and a reload keeps a report that was already made.
 */
function ReportIssue({ home }: { home: HomeDetail }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const search = useSearchParams();
  const diagnosisId = search.get("diagnosis");

  const [issue, setIssue] = useState<Issue>(EMPTY_ISSUE);
  const [linkedJob, setLinkedJob] = useState<Job | null>(null);
  const uploads = usePhotoUploads(
    (file, onProgress) => uploadPhoto(file, "DIAGNOSIS", onProgress),
    MAX_PHOTOS,
  );

  const saved = useQuery({ ...diagnosisQuery(diagnosisId ?? ""), enabled: diagnosisId !== null });
  const diagnose = useMutation({
    mutationFn: (complete: Issue & { category: NonNullable<Issue["category"]> }) =>
      ai.post("/ai/diagnose", {
        body: {
          home_id: home.id,
          asset_id: assetIdOf(complete),
          category: complete.category,
          description: describe(complete, home),
          photo_keys: uploads.keys,
        },
      }),
    onSuccess: (diagnosis) => {
      queryClient.setQueryData(diagnosisQuery(diagnosis.diagnosis_id).queryKey, diagnosis);
      goTo(`?diagnosis=${diagnosis.diagnosis_id}`);
    },
  });

  // A saved report is enough to continue from. Otherwise the form must be filled in.
  let summary: IssueSummary | null = null;
  if (diagnosisId) {
    if (saved.data) {
      const { asset_id, category, user_description } = saved.data;
      summary = {
        category,
        assetId: asset_id,
        description: user_description,
        diagnosis: saved.data,
      };
    }
  } else if (isComplete(issue)) {
    summary = {
      category: issue.category,
      assetId: assetIdOf(issue),
      description: describe(issue, home),
      diagnosis: null,
    };
  }

  let step: Step = "capture";
  if (linkedJob) step = "linked";
  else if (search.get("step") === "fix" && summary) step = "fix";
  else if (diagnosisId || diagnose.isPending || diagnose.isError) step = "report";

  const goTo = (query: string) => window.history.pushState(null, "", query);

  return (
    <StepFrame step={step}>
      {step === "capture" && (
        <CaptureStep
          home={home}
          issue={issue}
          onChange={setIssue}
          uploads={uploads}
          submitLabel="Check this problem"
          onSubmit={() => isComplete(issue) && diagnose.mutate(issue)}
          onSkip={() => goTo("?step=fix")}
        />
      )}

      {step === "report" &&
        (diagnose.isPending || (diagnosisId && saved.isPending) ? (
          <DiagnosisSkeleton />
        ) : saved.data && !diagnose.isError ? (
          <>
            <DiagnosisReport diagnosis={saved.data} />
            <div className="mt-6 grid gap-3">
              <Button size="lg" onClick={() => goTo(`?diagnosis=${diagnosisId}&step=fix`)}>
                Choose how to fix it
              </Button>
              <Button asChild variant="ghost">
                <Link href={`/homes/${home.id}`}>Not now</Link>
              </Button>
            </div>
          </>
        ) : (
          <>
            <LoadError
              error={diagnose.error ?? saved.error ?? new Error()}
              onRetry={() =>
                diagnose.variables ? diagnose.mutate(diagnose.variables) : void saved.refetch()
              }
            />
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                variant="ghost"
                onClick={() => {
                  diagnose.reset();
                  goTo("?");
                }}
              >
                Change the details
              </Button>
              {isComplete(issue) && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    diagnose.reset();
                    goTo("?step=fix");
                  }}
                >
                  Continue without the check
                </Button>
              )}
            </div>
          </>
        ))}

      {step === "fix" && summary && (
        <FixStep
          homeId={home.id}
          issue={summary}
          onBooked={(job) => {
            toast.success("Booked. Your payment is held in escrow.");
            // Replaced, so that going back cannot book the same repair again.
            router.replace(`/jobs/${job.id}`);
          }}
          onLinked={setLinkedJob}
        />
      )}

      {step === "linked" && linkedJob && <Linked job={linkedJob} />}
    </StepFrame>
  );
}

/** For a technician who is already chosen: no photos, no AI check, just the link. */
function LogLocalRepair({ home }: { home: HomeDetail }) {
  const [issue, setIssue] = useState<Issue>(EMPTY_ISSUE);
  const [job, setJob] = useState<Job | null>(null);
  const create = useCreateLocalJob(home.id, setJob);
  if (job) {
    return (
      <StepFrame step="linked" isShort>
        <Linked job={job} />
      </StepFrame>
    );
  }
  return (
    <StepFrame
      step="capture"
      isShort
      heading={{
        title: "Log a local repair",
        text: "Say what is being fixed and get a link for your technician's photos.",
      }}
    >
      <CaptureStep
        home={home}
        issue={issue}
        onChange={setIssue}
        submitLabel={create.isPending ? "Creating link…" : "Get the technician's link"}
        isPending={create.isPending}
        error={create.error}
        onSubmit={() =>
          isComplete(issue) &&
          create.mutate({
            category: issue.category,
            assetId: assetIdOf(issue),
            description: describe(issue, home),
            diagnosis: null,
          })
        }
      />
    </StepFrame>
  );
}

function Linked({ job }: { job: Job }) {
  return (
    <div className="rounded-2xl border bg-card p-5 sm:p-8">
      <h2 className="mb-5 text-lg wrap-anywhere">{job.title}</h2>
      <WorkerLink title={job.title} token={job.worker_magic_token} />
      <Button asChild variant="ghost" className="mt-4 w-full">
        <Link href={`/jobs/${job.id}`} replace>
          Go to the repair
        </Link>
      </Button>
    </div>
  );
}

interface StepFrameProps {
  step: Step;
  heading?: { title: string; text: string };
  /** Without the three numbered steps. */
  isShort?: boolean;
  children: React.ReactNode;
}

const NUMBERS: Record<Step, number> = { capture: 1, report: 2, fix: 3, linked: 3 };

function StepFrame({ step, heading = HEADINGS[step], isShort, children }: StepFrameProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const shown = useRef(step);

  // A new step starts at its top, for the eyes and for screen readers.
  function onEnter() {
    if (shown.current === step) return;
    shown.current = step;
    title.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (shown.current !== step) window.scrollTo({ top: 0 });
  }, [step]);

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={step}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -8 }}
        transition={{ duration: 0.22, ease: "easeOut" }}
        onAnimationComplete={onEnter}
      >
        {!isShort && (
          <p className="figure mb-2 text-[13px] text-muted-foreground">
            {NUMBERS[step]}/3
            <span className="sr-only"> steps</span>
          </p>
        )}
        <h1
          ref={title}
          tabIndex={-1}
          className="text-[28px] leading-9 outline-none md:text-[32px] md:leading-10"
        >
          {heading.title}
        </h1>
        <p className="mt-2 mb-8 text-[15px] leading-6 text-muted-foreground">{heading.text}</p>
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
