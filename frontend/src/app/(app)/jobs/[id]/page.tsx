"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useState } from "react";
import { DisputeCard } from "@/components/job/dispute-card";
import { DisputeForm } from "@/components/job/dispute-form";
import { EscrowTracker } from "@/components/job/escrow-tracker";
import { MoneyCard } from "@/components/job/money-card";
import { ProofSection } from "@/components/job/proof-section";
import { ReleaseForm } from "@/components/job/release-form";
import { WarrantyCertificate } from "@/components/job/warranty-certificate";
import { JobStatusLabel } from "@/components/job-status";
import { Modal } from "@/components/modal";
import { BackLink, LoadError, NotFound } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkerLink } from "@/components/worker-link";
import { isMissing } from "@/lib/api-client";
import { formatDate, formatInr, formatPaise } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { jobEscrowQuery, jobQuery } from "@/lib/queries";
import { repairSteps } from "@/lib/repair-steps";
import { useAuthStore } from "@/stores/auth-store";
import type { EscrowDetail, EscrowStatus, JobDetail, JobStatus } from "@/types/api";

/** What a job becomes once it has heard what happened to its money. */
const SETTLED: Partial<Record<EscrowStatus, JobStatus>> = {
  RELEASED: "COMPLETED",
  DISPUTED: "DISPUTED",
  REFUNDED: "CANCELLED",
};
const CATCHING_UP = 1_000;
const WATCHING = 10_000;

/** How often to look again: the technician, or HomeCare, may act at any time. */
function refreshEvery(job?: JobDetail, detail?: EscrowDetail | null): number | false {
  if (!job || job.status === "COMPLETED" || job.status === "CANCELLED") return false;
  const settled = detail && SETTLED[detail.escrow.status];
  return settled && settled !== job.status ? CATCHING_UP : WATCHING;
}

export default function JobPage() {
  const { id } = useParams<{ id: string }>();
  const userId = useAuthStore((state) => state.user?.id);
  const client = useQueryClient();
  // Each looks at the other's latest answer.
  const job = useQuery({
    ...jobQuery(id),
    refetchInterval: ({ state }) =>
      refreshEvery(state.data, client.getQueryData(jobEscrowQuery(id).queryKey)),
  });
  const escrow = useQuery({
    ...jobEscrowQuery(id),
    refetchInterval: ({ state }) =>
      refreshEvery(client.getQueryData(jobQuery(id).queryKey), state.data),
  });

  if (isMissing(job.error)) {
    return (
      <NotFound title="We can't find this repair">
        It may belong to another account, or the link may be incomplete.
      </NotFound>
    );
  }
  // Keep showing the last answer if one look in between fails.
  const failed = [job, escrow].find(({ data, isError }) => isError && data === undefined);
  return (
    <>
      <BackLink href="/jobs">Repairs</BackLink>
      {failed?.error ? (
        <LoadError
          error={failed.error}
          onRetry={() => {
            void job.refetch();
            void escrow.refetch();
          }}
        />
      ) : job.data && escrow.data !== undefined ? (
        <JobRecord job={job.data} detail={escrow.data} userId={userId} />
      ) : (
        <JobSkeleton />
      )}
    </>
  );
}

interface JobRecordProps {
  job: JobDetail;
  detail: EscrowDetail | null;
  userId: string | undefined;
}

function JobRecord({ job, detail, userId }: JobRecordProps) {
  const [sheet, setSheet] = useState<"release" | "dispute" | null>(null);
  const [isNew, setIsNew] = useState(false);

  const escrow = detail?.escrow ?? null;
  const isExternal = job.job_source === "EXTERNAL_LOCAL_WORKER";
  const isHomeowner = job.worker_id !== userId;
  const isHeld = escrow?.status === "FUNDED" || escrow?.status === "PROOF_LOCKED";
  // An approved job whose money is still held needs its payment released again.
  const canDecide =
    isHomeowner &&
    (isExternal
      ? job.status === "PROOF_SUBMITTED"
      : isHeld && (job.status === "PROOF_SUBMITTED" || job.status === "APPROVED"));
  // A booked technician gets this link too, but it helps to be able to send it again.
  const isWaitingForProof =
    isHomeowner &&
    (isExternal
      ? job.status === "OPEN"
      : isHeld && (job.status === "ASSIGNED" || job.status === "IN_PROGRESS"));
  const held = escrow && formatPaise(escrow.gross_amount_paise);
  const dispute = detail?.disputes.at(-1);
  const close = (open: boolean) => !open && setSheet(null);

  return (
    <>
      <h1 className="text-[28px] leading-9 wrap-anywhere md:text-[32px] md:leading-10">
        {job.title}
      </h1>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[15px] text-muted-foreground">
        <JobStatusLabel status={job.status} source={job.job_source} />
        <span>Reported {formatDate(job.created_at)}</span>
      </p>

      <div className="mt-6 grid gap-5">
        <EscrowTracker steps={repairSteps(job, detail)} />
        {(job.warranty || escrow?.status === "RELEASED") && (
          <WarrantyCertificate job={job} escrow={escrow} isNew={isNew} />
        )}
        {dispute && escrow && <DisputeCard dispute={dispute} escrow={escrow} />}
      </div>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 gap-5">
          {job.proof ? (
            <ProofSection proof={job.proof} subject={job.title} />
          ) : (
            <p className="rounded-2xl border bg-card p-5 text-[15px] text-muted-foreground sm:p-6">
              The technician has not added photos yet.
            </p>
          )}
          {isWaitingForProof && (
            <section className="rounded-2xl border bg-card p-5 sm:p-6">
              <h2 className="mb-4 text-lg">Your technician&apos;s link</h2>
              <WorkerLink title={job.title} token={job.worker_magic_token} />
            </section>
          )}
        </div>
        <div className="grid min-w-0 gap-5">
          {detail && <MoneyCard detail={detail} finalAmountInr={job.final_amount_inr} />}
          <Facts job={job} hasEscrow={detail !== null} />
        </div>
      </div>

      {canDecide && (
        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-5 mt-8 border-t bg-background px-5 py-4 md:bottom-0 md:mx-0 md:px-0">
          <div className="flex flex-col gap-2 sm:flex-row-reverse sm:items-center sm:justify-between">
            <Button
              size="lg"
              variant="forest"
              className="active:scale-[0.985]"
              onClick={() => setSheet("release")}
            >
              {held ? (
                <>
                  Approve Work &amp; Release <span className="figure">{held}</span>
                </>
              ) : (
                "Approve repair"
              )}
            </Button>
            {held && (
              <Button
                variant="ghost"
                className="text-muted-foreground"
                onClick={() => setSheet("dispute")}
              >
                Report an Issue / Hold Payment
              </Button>
            )}
          </div>
        </div>
      )}

      <Modal
        open={sheet === "release" && canDecide}
        onOpenChange={close}
        title={held ? `Release ${held}?` : "Approve this repair?"}
        description={
          held
            ? "The technician is paid and your 60-day warranty starts. This can't be undone, so check the photos first."
            : "The repair is added to your home's record and its warranty starts today."
        }
      >
        <ReleaseForm
          job={job}
          escrow={escrow}
          onReleased={() => {
            setSheet(null);
            setIsNew(true);
            // The certificate appears at the top of the page.
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      </Modal>
      <Modal
        open={sheet === "dispute" && canDecide && escrow !== null}
        onOpenChange={close}
        title="Hold this payment?"
        description={`${held} stays in escrow while HomeCare looks at what went wrong.`}
      >
        {escrow && (
          <DisputeForm
            escrowId={escrow.id}
            onRaised={() => {
              setSheet(null);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        )}
      </Modal>
    </>
  );
}

function Facts({ job, hasEscrow }: { job: JobDetail; hasEscrow: boolean }) {
  return (
    <dl className="divide-y rounded-2xl border bg-card text-[15px]">
      <Fact label="Problem">{job.description}</Fact>
      <Fact label="Technician">
        {job.job_source === "PLATFORM_BOOKED"
          ? job.worker_id
            ? "Platform Verified"
            : "Not assigned yet"
          : job.proof?.external_worker_name
            ? `${job.proof.external_worker_name}, local technician`
            : "Local technician"}
        {job.proof?.external_worker_phone && (
          <span className="figure block text-sm text-muted-foreground">
            {formatPhone(job.proof.external_worker_phone)}
          </span>
        )}
      </Fact>
      {!hasEscrow && job.final_amount_inr !== null && (
        <Fact label="Final price">
          <span className="figure">{formatInr(job.final_amount_inr)}</span>
        </Fact>
      )}
    </dl>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="px-5 py-4 sm:px-6">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 leading-6 wrap-anywhere whitespace-pre-line">{children}</dd>
    </div>
  );
}

function JobSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-10 w-72 max-w-full" />
      <Skeleton className="mt-3 h-5 w-48" />
      <Skeleton className="mt-6 h-32 rounded-2xl" />
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Skeleton className="aspect-[4/3] rounded-2xl" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    </div>
  );
}
