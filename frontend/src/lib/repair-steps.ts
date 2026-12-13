import type { Text } from "@/lib/language";
import type { EscrowDetail, JobDetail } from "@/types/api";

export interface RepairStep {
  label: Text;
  /** When it happened. Null while it is still to come. */
  at: string | null;
  tone?: "problem" | "protected";
}

/** The path of a repair's money, or of the repair itself when none is held. */
export function repairSteps(job: JobDetail, detail: EscrowDetail | null): RepairStep[] {
  const proof = {
    label: { en: "Proof Uploaded", hi: "सबूत आ गया" },
    at: job.proof?.submitted_at ?? null,
  };
  const approvedAt = job.proof?.approved_at ?? null;
  if (job.job_source === "EXTERNAL_LOCAL_WORKER") {
    return [
      { label: { en: "Reported", hi: "बताया गया" }, at: job.created_at },
      proof,
      { label: { en: "Approved", hi: "मंज़ूर" }, at: approvedAt },
      {
        label: { en: "Protected", hi: "वारंटी चालू" },
        at: job.warranty?.starts_at ?? null,
        tone: "protected",
      },
    ];
  }

  const timeOf = (event: string) =>
    detail?.ledger.find(({ event_type }) => event_type === event)?.created_at ?? null;
  const funded = { label: { en: "Escrow Funded", hi: "पैसा सुरक्षित" }, at: timeOf("ESCROW_FUNDED") };
  const released: RepairStep = {
    label: { en: "Released & Protected", hi: "भुगतान और वारंटी" },
    at: timeOf("ESCROW_RELEASED"),
    tone: "protected",
  };
  const disputedAt = timeOf("ESCROW_DISPUTED");
  if (!disputedAt)
    return [funded, proof, { label: { en: "Approved", hi: "मंज़ूर" }, at: approvedAt }, released];

  const refundedAt = timeOf("ESCROW_REFUNDED");
  return [
    funded,
    ...(proof.at ? [proof] : []),
    { label: { en: "Disputed", hi: "विवाद" }, at: disputedAt, tone: "problem" },
    refundedAt
      ? { label: { en: "Refunded", hi: "पैसा वापस" }, at: refundedAt }
      : released.at
        ? released
        : { label: { en: "HomeCare Decides", hi: "HomeCare का फ़ैसला" }, at: null },
  ];
}
