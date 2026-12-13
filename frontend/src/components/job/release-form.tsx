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
import { useText } from "@/lib/use-language";
import type { EscrowAccount, JobDetail } from "@/types/api";

interface ReleaseFormProps {
  job: JobDetail;
  /** Null when the homeowner pays their own technician. */
  escrow: EscrowAccount | null;
  onReleased: () => void;
}

export function ReleaseForm({ job, escrow, onReleased }: ReleaseFormProps) {
  const t = useText();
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
          label={t("Warranty agreed with the technician", "टेक्नीशियन से तय वारंटी")}
          value={warrantyDays}
          onChange={(event) => setWarrantyDays(event.target.value)}
        >
          <option value="30">{t("30 days", "30 दिन")}</option>
          <option value="60">{t("60 days", "60 दिन")}</option>
          <option value="90">{t("90 days", "90 दिन")}</option>
        </SelectField>
      )}
      {isMismatch && job.final_amount_inr !== null && (
        <p className="rounded-xl bg-secondary p-4 text-[15px] leading-6">
          {t(
            `The technician's final price is ${formatInr(job.final_amount_inr)}, but ${held} is held. You will release the amount held. Settle any difference with them directly.`,
            `टेक्नीशियन की आख़िरी कीमत ${formatInr(job.final_amount_inr)} है, पर ${held} रखे हैं। रखी हुई रकम ही दी जाएगी। फ़र्क़ सीधे उनसे तय करें।`,
          )}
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
            ? t("Releasing…", "भुगतान हो रहा है…")
            : t("Approving…", "मंज़ूर हो रहा है…")
          : release.isError
            ? t("Try again", "फिर कोशिश करें")
            : held
              ? t(`Release ${held}`, `${held} दें`)
              : t("Approve repair", "मरम्मत मंज़ूर करें")}
      </Button>
    </div>
  );
}
