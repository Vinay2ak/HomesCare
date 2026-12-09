import type { EscrowDetail, JobDetail } from "@/types/api";

export interface RepairStep {
  label: string;
  /** When it happened. Null while it is still to come. */
  at: string | null;
  tone?: "problem" | "protected";
}

/** The path of a repair's money, or of the repair itself when none is held. */
export function repairSteps(job: JobDetail, detail: EscrowDetail | null): RepairStep[] {
  const proof = { label: "Proof Uploaded", at: job.proof?.submitted_at ?? null };
  const approvedAt = job.proof?.approved_at ?? null;
  if (job.job_source === "EXTERNAL_LOCAL_WORKER") {
    return [
      { label: "Reported", at: job.created_at },
      proof,
      { label: "Approved", at: approvedAt },
      { label: "Protected", at: job.warranty?.starts_at ?? null, tone: "protected" },
    ];
  }

  const timeOf = (event: string) =>
    detail?.ledger.find(({ event_type }) => event_type === event)?.created_at ?? null;
  const funded = { label: "Escrow Funded", at: timeOf("ESCROW_FUNDED") };
  const released: RepairStep = {
    label: "Released & Protected",
    at: timeOf("ESCROW_RELEASED"),
    tone: "protected",
  };
  const disputedAt = timeOf("ESCROW_DISPUTED");
  if (!disputedAt) return [funded, proof, { label: "Approved", at: approvedAt }, released];

  const refundedAt = timeOf("ESCROW_REFUNDED");
  return [
    funded,
    ...(proof.at ? [proof] : []),
    { label: "Disputed", at: disputedAt, tone: "problem" },
    refundedAt
      ? { label: "Refunded", at: refundedAt }
      : released.at
        ? released
        : { label: "HomeCare Decides", at: null },
  ];
}
