"use client";

import { useQuery } from "@tanstack/react-query";
import { PhotoStrip } from "@/components/job/photo-strip";
import { formatPaise } from "@/lib/format";
import { mediaQuery } from "@/lib/queries";
import { useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";
import type { Dispute, EscrowAccount } from "@/types/api";

export function DisputeCard({ dispute, escrow }: { dispute: Dispute; escrow: EscrowAccount }) {
  const t = useText();
  const media = useQuery(mediaQuery(dispute.evidence_keys));
  const isOpen = escrow.status === "DISPUTED";
  const held = formatPaise(escrow.gross_amount_paise);
  return (
    <section className={cn("rounded-2xl border bg-card p-5 sm:p-6", isOpen && "border-crimson/40")}>
      <h2 className={cn("text-lg", isOpen && "text-crimson")}>
        {isOpen ? t("Payment on hold", "भुगतान रुका है") : t("Dispute settled", "विवाद सुलझ गया")}
      </h2>
      <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
        {isOpen
          ? t(
              `${held} stays in escrow. Nobody is paid until HomeCare has looked at both sides.`,
              `${held} सुरक्षित रखे हैं। जब तक HomeCare दोनों पक्ष नहीं देख लेता, किसी को पैसा नहीं मिलेगा।`,
            )
          : escrow.status === "REFUNDED"
            ? t(`${held} was refunded to the homeowner.`, `${held} घर के मालिक को वापस हुए।`)
            : t("The payment was released to the technician.", "पैसा टेक्नीशियन को दे दिया गया।")}
      </p>
      {dispute.resolution_notes && (
        <p className="mt-3 text-[15px] leading-6 wrap-anywhere whitespace-pre-line">
          {dispute.resolution_notes}
        </p>
      )}
      <div className="mt-5 border-t pt-5">
        <h3 className="font-sans text-sm font-normal tracking-normal text-muted-foreground">
          {t("What was reported", "क्या शिकायत थी")}
        </h3>
        <p className="mt-1.5 mb-4 text-[15px] leading-6 wrap-anywhere whitespace-pre-line">
          {dispute.reason}
        </p>
        {media.data && (
          <PhotoStrip
            files={dispute.evidence_keys.map((key, index) => ({
              key,
              label: t(`Evidence ${index + 1}`, `सबूत ${index + 1}`),
              url: media.data.get(key) ?? "",
            }))}
          />
        )}
      </div>
    </section>
  );
}
