"use client";

import { useQuery } from "@tanstack/react-query";
import { PhotoStrip } from "@/components/job/photo-strip";
import { formatPaise } from "@/lib/format";
import { mediaQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import type { Dispute, EscrowAccount } from "@/types/api";

export function DisputeCard({ dispute, escrow }: { dispute: Dispute; escrow: EscrowAccount }) {
  const media = useQuery(mediaQuery(dispute.evidence_keys));
  const isOpen = escrow.status === "DISPUTED";
  const held = <span className="figure">{formatPaise(escrow.gross_amount_paise)}</span>;
  return (
    <section className={cn("rounded-2xl border bg-card p-5 sm:p-6", isOpen && "border-crimson/40")}>
      <h2 className={cn("text-lg", isOpen && "text-crimson")}>
        {isOpen ? "Payment on hold" : "Dispute settled"}
      </h2>
      <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
        {isOpen ? (
          <>{held} stays in escrow. Nobody is paid until HomeCare has looked at both sides.</>
        ) : escrow.status === "REFUNDED" ? (
          <>{held} was refunded to the homeowner.</>
        ) : (
          <>The payment was released to the technician.</>
        )}
      </p>
      {dispute.resolution_notes && (
        <p className="mt-3 text-[15px] leading-6 wrap-anywhere whitespace-pre-line">
          {dispute.resolution_notes}
        </p>
      )}
      <div className="mt-5 border-t pt-5">
        <h3 className="font-sans text-sm font-normal tracking-normal text-muted-foreground">
          What was reported
        </h3>
        <p className="mt-1.5 mb-4 text-[15px] leading-6 wrap-anywhere whitespace-pre-line">
          {dispute.reason}
        </p>
        {media.data && (
          <PhotoStrip
            files={dispute.evidence_keys.map((key, index) => ({
              key,
              label: `Evidence ${index + 1}`,
              url: media.data.get(key) ?? "",
            }))}
          />
        )}
      </div>
    </section>
  );
}
