import { ApiError, core, escrow as escrowApi } from "@/lib/api-client";
import type { EscrowAccount, JobDetail } from "@/types/api";

/** The approval is saved, but the money has not moved. */
const APPROVED_NOT_RELEASED = ["AMOUNT_MISMATCH", "ESCROW_RELEASE_FAILED"];

interface Release {
  job: JobDetail;
  escrow: EscrowAccount | null;
  /** For the homeowner's own technician. Platform repairs always get 60 days. */
  warrantyDays: 30 | 60 | 90;
  /** The same for every retry. */
  idempotencyKey: string;
}

/**
 * Approve the work and pay the technician what is held.
 *
 * Approving also releases the escrow, so release is only called when that part
 * did not happen: the final price differs from the amount held, which the
 * homeowner has been shown, or escrow-service could not be reached.
 */
export async function approveAndRelease({ job, escrow, warrantyDays, idempotencyKey }: Release) {
  try {
    await core.post("/jobs/{job_id}/approve", {
      path: { job_id: job.id },
      body: { warranty_days: warrantyDays },
    });
    return;
  } catch (error) {
    const canRelease =
      escrow && error instanceof ApiError && APPROVED_NOT_RELEASED.includes(error.errorCode);
    if (!canRelease) throw error;
  }
  try {
    await escrowApi.post("/escrow/{escrow_id}/release", {
      path: { escrow_id: escrow.id },
      idempotencyKey,
    });
  } catch (error) {
    // The first attempt may have gone through although its answer was lost.
    const current = await escrowApi
      .get("/escrow/job/{job_id}", { path: { job_id: job.id } })
      .catch(() => null);
    if (current?.escrow.status !== "RELEASED") throw error;
  }
}
