"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { formatInr, formatPaise, formatStamp } from "@/lib/format";
import type { Text } from "@/lib/language";
import { useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";
import type { EscrowDetail, EscrowStatus, LedgerEntry } from "@/types/api";

const PAYOUT_NOTE: Record<EscrowStatus, Text> = {
  CREATED: { en: "Nothing has been paid yet", hi: "अभी कुछ नहीं दिया गया" },
  FUNDED: { en: "Held safely until you approve", hi: "आपकी मंज़ूरी तक सुरक्षित" },
  PROOF_LOCKED: { en: "Held safely until you approve", hi: "आपकी मंज़ूरी तक सुरक्षित" },
  RELEASED: { en: "Paid to the technician", hi: "टेक्नीशियन को दे दिया" },
  DISPUTED: { en: "On hold until the dispute is decided", hi: "विवाद के फ़ैसले तक रुका है" },
  REFUNDED: {
    en: "Not paid. The full amount went back to you",
    hi: "नहीं दिया गया। पूरी रकम आपको वापस मिली",
  },
};

interface MoneyCardProps {
  detail: EscrowDetail;
  finalAmountInr: number | null;
}

export function MoneyCard({ detail, finalAmountInr }: MoneyCardProps) {
  const t = useText();
  const { escrow, ledger } = detail;
  const isFinalPrice =
    finalAmountInr !== null && finalAmountInr * 100 === escrow.gross_amount_paise;
  return (
    <section aria-labelledby="money" className="rounded-2xl border bg-card">
      <div className="p-5 sm:p-6">
        <h2 id="money" className="text-lg">
          {t("Where your money goes", "आपका पैसा कहाँ जाता है")}
        </h2>
        <dl className="mt-4 text-[15px]">
          {finalAmountInr !== null && !isFinalPrice && (
            <Line
              label={t("Technician's final price", "टेक्नीशियन की आख़िरी कीमत")}
              amount={formatInr(finalAmountInr)}
              note={t("Different from the amount you put in escrow", "आपकी रखी रकम से अलग")}
            />
          )}
          <Line
            label={
              isFinalPrice
                ? t("Final job amount", "काम की आख़िरी रकम")
                : t("Amount in escrow", "सुरक्षित रखी रकम")
            }
            amount={formatPaise(escrow.gross_amount_paise)}
          />
          <Line
            label={t("Platform & 60-day warranty protection", "प्लेटफ़ॉर्म और 60 दिन की वारंटी")}
            amount={`−${formatPaise(escrow.platform_fee_paise + escrow.warranty_reserve_paise)}`}
            note={
              <>
                <span className="figure">{formatPaise(escrow.platform_fee_paise)}</span>{" "}
                {t("platform fee,", "प्लेटफ़ॉर्म फ़ीस,")}{" "}
                <span className="figure">{formatPaise(escrow.warranty_reserve_paise)}</span>{" "}
                {t("warranty reserve", "वारंटी के लिए")}
              </>
            }
          />
          <Line
            label={t("Worker payout", "टेक्नीशियन को मिलेगा")}
            amount={formatPaise(escrow.worker_payout_paise)}
            note={t(PAYOUT_NOTE[escrow.status])}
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

const EVENT: Record<string, Text> = {
  ESCROW_CREATED: { en: "Escrow created", hi: "खाता बना" },
  ESCROW_FUNDED: { en: "Payment held", hi: "पैसा सुरक्षित रखा" },
  PROOF_LOCKED: { en: "Proof locked", hi: "सबूत पक्का हुआ" },
  ESCROW_RELEASED: { en: "Payment released", hi: "पैसा दिया गया" },
  ESCROW_DISPUTED: { en: "Dispute raised", hi: "विवाद दर्ज" },
  ESCROW_REFUNDED: { en: "Payment refunded", hi: "पैसा वापस" },
};
const ACTOR: Record<string, Text> = {
  homeowner: { en: "Homeowner", hi: "घर का मालिक" },
  technician: { en: "Technician", hi: "टेक्नीशियन" },
  admin: { en: "HomeCare support", hi: "HomeCare सपोर्ट" },
  service: { en: "HomeCare system", hi: "HomeCare सिस्टम" },
};

function AuditLedger({ entries }: { entries: LedgerEntry[] }) {
  const t = useText();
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
        {isOpen
          ? t("Hide Immutable Escrow Audit Ledger", "पैसे का पक्का हिसाब छिपाएँ")
          : t("View Immutable Escrow Audit Ledger", "पैसे का पक्का हिसाब देखें")}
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
                {t(
                  "Entries are only ever added. None can be edited or removed. Times are Indian time.",
                  "यहाँ सिर्फ़ नई एंट्री जुड़ती है। कोई बदली या हटाई नहीं जा सकती। समय भारतीय है।",
                )}
              </p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function Entry({ entry }: { entry: LedgerEntry }) {
  const t = useText();
  const stamp = formatStamp(entry.created_at);
  const event = EVENT[entry.event_type];
  const actor = ACTOR[entry.actor_role];
  return (
    <li className="py-3.5">
      <p className="flex items-baseline justify-between gap-4 text-sm">
        <span className="font-medium">{event ? t(event) : entry.event_type}</span>
        <span className="figure">{formatPaise(entry.amount_paise)}</span>
      </p>
      <p className="figure mt-1.5 text-xs leading-4 wrap-anywhere">
        {entry.from_state && `${entry.from_state} → `}
        {entry.to_state}
      </p>
      <p className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-xs leading-4 text-muted-foreground">
        <span>{actor ? t(actor) : entry.actor_role}</span>
        <time dateTime={entry.created_at} className="figure">
          {stamp.day} {stamp.preciseTime}
        </time>
      </p>
    </li>
  );
}
