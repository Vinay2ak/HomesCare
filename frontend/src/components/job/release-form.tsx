"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LockKeyhole } from "lucide-react";
import { useState } from "react";
import { FormError, SelectField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { createIdempotencyKey } from "@/lib/api-client";
import { formatInr, formatPaise } from "@/lib/format";
import { refreshRepairs } from "@/lib/queries";
import { approveAndRelease } from "@/lib/release";
import type { EscrowAccount, JobDetail } from "@/types/api";

interface ReleaseFormProps {
  job: JobDetail;
  /** Null when the homeowner pays their own technician. */
  escrow: EscrowAccount | null;
  onReleased: () => void;
}

export function ReleaseForm({ job, escrow, onReleased }: ReleaseFormProps) {
  const queryClient = useQueryClient();
  const [warrantyDays, setWarrantyDays] = useState("60");
  const [idempotencyKey] = useState(createIdempotencyKey);
  const release = useMutation({
    mutationFn: () =>
      approveAndRelease({
        job,
        escrow,
        warrantyDays: Number(warrantyDays) as 30 | 60 | 90,
        idempotencyKey,
      }),
    onSuccess: onReleased,
    // Also after an error, because the approval itself may have been saved.
    onSettled: () => refreshRepairs(queryClient),
  });
  const held = escrow && formatPaise(escrow.gross_amount_paise);
  const isMismatch =
    escrow !== null &&
    job.final_amount_inr !== null &&
    job.final_amount_inr * 100 !== escrow.gross_amount_paise;

  return (
    <div className="grid gap-4">
      {!escrow && (
        <SelectField
          label="Warranty agreed with the technician"
          value={warrantyDays}
          onChange={(event) => setWarrantyDays(event.target.value)}
        >
          <option value="30">30 days</option>
          <option value="60">60 days</option>
          <option value="90">90 days</option>
        </SelectField>
      )}
      {isMismatch && job.final_amount_inr !== null && (
        <p className="rounded-xl bg-secondary p-4 text-[15px] leading-6">
          The technician&apos;s final price is{" "}
          <span className="figure">{formatInr(job.final_amount_inr)}</span>, but{" "}
          <span className="figure">{held}</span> is held. You will release the amount held. Settle
          any difference with them directly.
        </p>
      )}
      <FormError error={release.error} />
      <Button
        size="lg"
        variant="forest"
        aria-disabled={release.isPending}
        onClick={() => !release.isPending && release.mutate()}
      >
        {held && <LockKeyhole />}
        {release.isPending
          ? held
            ? "Releasing…"
            : "Approving…"
          : release.isError
            ? "Try again"
            : held
              ? `Release ${held}`
              : "Approve repair"}
      </Button>
    </div>
  );
}
