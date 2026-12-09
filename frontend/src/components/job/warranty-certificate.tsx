"use client";

import { AnimatePresence, motion } from "framer-motion";
import { LockKeyhole, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate, formatPaise } from "@/lib/format";
import { timeLeft, useNow } from "@/lib/time-left";
import type { EscrowAccount, JobDetail, Warranty } from "@/types/api";

const EASE = [0.22, 1, 0.36, 1] as const;

interface WarrantyCertificateProps {
  job: JobDetail;
  escrow: EscrowAccount | null;
  /** Approved on this visit, so the card is revealed rather than simply there. */
  isNew: boolean;
}

/** Shown from the moment the money is released. The warranty follows shortly after. */
export function WarrantyCertificate({ job, escrow, isNew }: WarrantyCertificateProps) {
  const { warranty } = job;
  return (
    <motion.section
      aria-label="Warranty certificate"
      initial={isNew ? { opacity: 0, y: 12 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: EASE }}
      className="overflow-hidden rounded-2xl border bg-card"
    >
      <div className="flex items-center gap-4 bg-forest p-5 text-white sm:px-7 sm:py-6">
        <Checkmark isNew={isNew} />
        <div className="min-w-0">
          <p className="font-heading text-xl font-semibold tracking-[-0.025em]">
            {warranty?.duration_days ?? 60}-Day Warranty Shield
          </p>
          <p role="status" className="mt-0.5 text-[15px]">
            {escrow ? (
              <>
                <span className="figure">{formatPaise(escrow.gross_amount_paise)}</span> released
              </>
            ) : (
              "Repair approved"
            )}
          </p>
        </div>
        <ShieldCheck aria-hidden className="ml-auto hidden size-10 shrink-0 sm:block" />
      </div>
      <div className="p-5 sm:p-7">
        <h2 className="text-lg wrap-anywhere">{job.title}</h2>
        <AnimatePresence mode="wait" initial={false}>
          {warranty ? (
            <motion.div
              key="warranty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3 }}
            >
              <Details warranty={warranty} />
            </motion.div>
          ) : (
            <motion.div key="pending" exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
              <dl className={grid}>
                <Fact label="Status">Issuing your certificate…</Fact>
                <Fact label="Covered until">
                  <Skeleton className="h-5 w-28" />
                </Fact>
                <Fact label="Certificate">
                  <Skeleton className="h-5 w-40" />
                </Fact>
              </dl>
            </motion.div>
          )}
        </AnimatePresence>
        <p className="mt-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-dashed border-input pt-5 text-sm text-muted-foreground">
          <span className="flex items-center gap-2">
            <LockKeyhole className="size-4 shrink-0" />
            {warranty ? "Saved in your Home Passport" : "Saving to your Home Passport"}
          </span>
          <Link
            href={`/homes/${job.home_id}?tab=warranties`}
            className="font-medium text-foreground underline underline-offset-4"
          >
            See all warranties
          </Link>
        </p>
      </div>
    </motion.section>
  );
}

const grid = "mt-5 grid gap-5 sm:grid-cols-3";

function Details({ warranty }: { warranty: Warranty }) {
  const now = useNow();
  const left = timeLeft(warranty.expires_at, now);
  return (
    <dl className={grid}>
      <Fact label="Status">
        {warranty.status === "CLAIMED" ? (
          "Claimed"
        ) : left && warranty.status === "ACTIVE" ? (
          <span className="text-forest">
            <span className="figure">{left.amount}</span> {left.unit} left
          </span>
        ) : (
          "Ended"
        )}
      </Fact>
      <Fact label="Covered until">{formatDate(warranty.expires_at)}</Fact>
      <Fact label="Certificate">
        <span className="figure">{warranty.certificate_code}</span>
      </Fact>
    </dl>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-[15px] leading-6 font-medium">{children}</dd>
    </div>
  );
}

/** A ring that closes, then a tick drawn inside it. */
function Checkmark({ isNew }: { isNew: boolean }) {
  const draw = (delay: number, duration: number) => ({
    initial: isNew ? { pathLength: 0, opacity: 0 } : (false as const),
    animate: { pathLength: 1, opacity: 1 },
    transition: {
      pathLength: { delay, duration, ease: EASE },
      opacity: { delay, duration: 0.01 },
    },
  });
  return (
    <svg
      aria-hidden
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-12 shrink-0"
    >
      <motion.circle cx={24} cy={24} r={21} transform="rotate(-90 24 24)" {...draw(0.2, 0.45)} />
      <motion.path d="M15.5 24.5l6 6 11.5-12.5" {...draw(0.55, 0.3)} />
    </svg>
  );
}
