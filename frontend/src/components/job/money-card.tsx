"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { formatInr, formatPaise, formatStamp } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { EscrowDetail, EscrowStatus, LedgerEntry } from "@/types/api";

const PAYOUT_NOTE: Record<EscrowStatus, string> = {
  CREATED: "Nothing has been paid yet",
  FUNDED: "Held safely until you approve",
  PROOF_LOCKED: "Held safely until you approve",
  RELEASED: "Paid to the technician",
  DISPUTED: "On hold until the dispute is decided",
  REFUNDED: "Not paid. The full amount went back to you",
};

interface MoneyCardProps {
  detail: EscrowDetail;
  finalAmountInr: number | null;
}

export function MoneyCard({ detail, finalAmountInr }: MoneyCardProps) {
  const { escrow, ledger } = detail;
  const isFinalPrice =
    finalAmountInr !== null && finalAmountInr * 100 === escrow.gross_amount_paise;
  return (
    <section aria-labelledby="money" className="rounded-2xl border bg-card">
      <div className="p-5 sm:p-6">
        <h2 id="money" className="text-lg">
          Where your money goes
        </h2>
        <dl className="mt-4 text-[15px]">
          {finalAmountInr !== null && !isFinalPrice && (
            <Line
              label="Technician's final price"
              amount={formatInr(finalAmountInr)}
              note="Different from the amount you put in escrow"
            />
          )}
          <Line
            label={isFinalPrice ? "Final job amount" : "Amount in escrow"}
            amount={formatPaise(escrow.gross_amount_paise)}
          />
          <Line
            label="Platform & 60-day warranty protection"
            amount={`−${formatPaise(escrow.platform_fee_paise + escrow.warranty_reserve_paise)}`}
            note={
              <>
                <span className="figure">{formatPaise(escrow.platform_fee_paise)}</span> platform
                fee, <span className="figure">{formatPaise(escrow.warranty_reserve_paise)}</span>{" "}
                warranty reserve
              </>
            }
          />
          <Line
            label="Worker payout"
            amount={formatPaise(escrow.worker_payout_paise)}
            note={PAYOUT_NOTE[escrow.status]}
            isTotal
          />
        </dl>
      </div>
      <AuditLedger entries={ledger} />
    </section>
  );
}

interface LineProps {
  label: string;
  amount: string;
  note?: React.ReactNode;
  isTotal?: boolean;
}

function Line({ label, amount, note, isTotal }: LineProps) {
  return (
    <div
      className={cn(
        "grid grid-cols-[1fr_auto] items-baseline gap-x-4 border-t py-3 first:border-t-0 last:pb-0",
        isTotal && "border-foreground font-medium",
      )}
    >
      <dt>{label}</dt>
      <dd className="figure text-right">{amount}</dd>
      {note && <dd className="mt-0.5 text-sm font-normal text-muted-foreground">{note}</dd>}
    </div>
  );
}

const EVENT: Record<string, string> = {
  ESCROW_CREATED: "Escrow created",
  ESCROW_FUNDED: "Payment held",
  PROOF_LOCKED: "Proof locked",
  ESCROW_RELEASED: "Payment released",
  ESCROW_DISPUTED: "Dispute raised",
  ESCROW_REFUNDED: "Payment refunded",
};
const ACTOR: Record<string, string> = {
  homeowner: "Homeowner",
  technician: "Technician",
  admin: "HomeCare support",
  service: "HomeCare system",
};

function AuditLedger({ entries }: { entries: LedgerEntry[] }) {
  const [isOpen, setIsOpen] = useState(false);
  const id = useId();
  return (
    <div className="border-t">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={id}
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full items-center justify-between gap-3 rounded-b-2xl px-5 py-4 text-left text-sm font-medium transition-colors hover:bg-secondary/60 sm:px-6"
      >
        {isOpen ? "Hide" : "View"} Immutable Escrow Audit Ledger
        <ChevronDown
          className={cn(
            "size-4 shrink-0 transition-transform duration-200",
            isOpen && "rotate-180",
          )}
        />
      </button>
      <div id={id}>
        <AnimatePresence initial={false}>
          {isOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <ol className="divide-y border-t px-5 sm:px-6">
                {entries.map((entry) => (
                  <Entry key={entry.id} entry={entry} />
                ))}
              </ol>
              <p className="border-t px-5 py-4 text-sm leading-5 text-muted-foreground sm:px-6">
                Entries are only ever added. None can be edited or removed. Times are Indian time.
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function Entry({ entry }: { entry: LedgerEntry }) {
  const stamp = formatStamp(entry.created_at);
  return (
    <li className="py-3.5">
      <p className="flex items-baseline justify-between gap-4 text-sm">
        <span className="font-medium">{EVENT[entry.event_type] ?? entry.event_type}</span>
        <span className="figure">{formatPaise(entry.amount_paise)}</span>
      </p>
      <p className="figure mt-1.5 text-xs leading-4 wrap-anywhere">
        {entry.from_state && `${entry.from_state} → `}
        {entry.to_state}
      </p>
      <p className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-xs leading-4 text-muted-foreground">
        <span>{ACTOR[entry.actor_role] ?? entry.actor_role}</span>
        <time dateTime={entry.created_at} className="figure">
          {stamp.day} {stamp.preciseTime}
        </time>
      </p>
    </li>
  );
}
