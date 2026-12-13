"use client";

import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { FeeCard } from "@/components/fees/fee-card";
import { EscrowTracker } from "@/components/job/escrow-tracker";
import { BackLink, LoadError, NotFound } from "@/components/page";
import { Decision, DecisionMade } from "@/components/quotes/decision";
import { QuoteFiles, QuoteLinesCard } from "@/components/quotes/quote-evidence";
import { OutcomeForm, OutcomeSummary } from "@/components/quotes/outcome";
import { PayTechnician } from "@/components/quotes/pay-technician";
import { QuoteLink } from "@/components/quotes/quote-link";
import { QuoteStatusLabel } from "@/components/quotes/quote-row";
import { VerdictCard, WaitingForVerdict } from "@/components/quotes/verdict-card";
import { Skeleton } from "@/components/ui/skeleton";
import { isMissing } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import { quoteQuery } from "@/lib/queries";
import { acName } from "@/lib/quote-items";
import type { RepairStep } from "@/lib/repair-steps";
import { useLanguage, useText } from "@/lib/use-language";
import type { QuoteCheckDetail } from "@/types/api";

export default function QuotePage() {
  const t = useText();
  const { id } = useParams<{ id: string }>();
  const quote = useQuery(quoteQuery(id));

  if (isMissing(quote.error)) {
    return (
      <NotFound title={t("We can't find this quote check", "यह कोटेशन चेक नहीं मिला")}>
        {t(
          "It may belong to another account, or the link may be incomplete.",
          "हो सकता है यह किसी और खाते का हो, या लिंक अधूरा हो।",
        )}
      </NotFound>
    );
  }
  return (
    <>
      <BackLink href="/quotes">{t("Quote checks", "कोटेशन चेक")}</BackLink>
      {quote.data ? (
        <QuoteRecord quote={quote.data} />
      ) : quote.error ? (
        <LoadError error={quote.error} onRetry={() => void quote.refetch()} />
      ) : (
        <QuoteSkeleton />
      )}
    </>
  );
}

function QuoteRecord({ quote }: { quote: QuoteCheckDetail }) {
  const t = useText();
  const [language] = useLanguage();
  const isExpired = useIsPast(quote.link_expires_at);
  const stage = quote.verdict ? "verdict" : quote.status === "LINK_SENT" ? "link" : "waiting";
  return (
    <>
      <h1 className="text-[28px] leading-9 wrap-anywhere md:text-[32px] md:leading-10">
        {acName(quote.asset, language)}
      </h1>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[15px] text-muted-foreground">
        <QuoteStatusLabel quote={quote} />
        <span>
          {t("Started", "शुरू")} {formatDate(quote.created_at)}
        </span>
        {quote.revision_of_id && (
          <Link
            href={`/quotes/${quote.revision_of_id}`}
            className="rounded-md font-medium text-foreground underline underline-offset-4"
          >
            {t("See the earlier quote", "पहले वाला कोटेशन देखें")}
          </Link>
        )}
      </p>

      <div className="mt-6 grid gap-5">
        <EscrowTracker steps={stepsOf(quote)} />
        {/* The page may be open while others work on the quote, so each change is shown. */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={stage}
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="grid min-w-0 gap-5"
          >
            <AfterApproval quote={quote} />
            {stage === "verdict" ? (
              <VerdictCard quote={quote}>
                {quote.status === "VERDICT_READY" ? (
                  <Decision quote={quote} />
                ) : (
                  <DecisionMade quote={quote} />
                )}
              </VerdictCard>
            ) : (
              stage === "waiting" && <WaitingForVerdict quote={quote} />
            )}
            <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
              {stage === "link" ? (
                <>
                  <section className="rounded-2xl border bg-card p-5 sm:p-6">
                    <h2 className="mb-4 text-lg">
                      {t("Link for the technician", "टेक्नीशियन के लिए लिंक")}
                    </h2>
                    <QuoteLink quote={quote} isExpired={isExpired} />
                  </section>
                  <WhatArrives />
                </>
              ) : (
                <>
                  <QuoteFiles quote={quote} />
                  <QuoteLinesCard lines={quote.lines} />
                </>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </>
  );
}

const PLAN_USED = { en: "Plan used", hi: "प्लान लगा" };
const FEE_PAID = { en: "Fee paid", hi: "फ़ीस दी" };
const REPAIRED = { en: "Repaired", hi: "ठीक हुआ" };
const NOT_REPAIRED = { en: "Not repaired", hi: "ठीक नहीं हुआ" };

/** Once the family has agreed, the way from there matters more than how it began. */
function stepsOf(quote: QuoteCheckDetail): RepairStep[] {
  const { status, outcome } = quote;
  const middle = [
    { label: { en: "Quote received", hi: "कोटेशन मिला" }, at: quote.sent_at },
    { label: { en: "Verdict ready", hi: "नतीजा तैयार" }, at: quote.verdict?.created_at ?? null },
  ];
  if (!AGREED.includes(status)) {
    return [
      { label: { en: "Link made", hi: "लिंक बना" }, at: quote.created_at },
      ...middle,
      { label: { en: "Your decision", hi: "आपका फ़ैसला" }, at: quote.decided_at },
    ];
  }
  const isOver = status === "CLOSED" && outcome !== null;
  return [
    ...middle,
    { label: { en: "You approved", hi: "आपने मंज़ूर किया" }, at: quote.decided_at },
    { label: quote.is_paid_by_plan ? PLAN_USED : FEE_PAID, at: quote.paid_at },
    {
      label: isOver && !outcome.is_fixed ? NOT_REPAIRED : REPAIRED,
      at: isOver ? outcome.recorded_at : null,
      tone: isOver && !outcome.is_fixed ? "problem" : undefined,
    },
  ];
}

const AGREED: QuoteCheckDetail["status"][] = ["APPROVED", "PAID", "OUTCOME_RECORDED", "CLOSED"];

/** What is left to do after a yes: the fee, the technician, and how it went. */
function AfterApproval({ quote }: { quote: QuoteCheckDetail }) {
  if (quote.status === "CLOSED") return <OutcomeSummary quote={quote} />;
  if (!AGREED.includes(quote.status)) return null;
  return (
    <div className="grid min-w-0 items-start gap-5 lg:grid-cols-2">
      {quote.status === "APPROVED" && <FeeCard quote={quote} />}
      <PayTechnician quote={quote} />
      {quote.status !== "APPROVED" && <OutcomeForm quote={quote} />}
    </div>
  );
}

function useIsPast(iso: string): boolean {
  const [isPast, setIsPast] = useState(() => Date.parse(iso) <= Date.now());
  useEffect(() => {
    const check = () => setIsPast(Date.parse(iso) <= Date.now());
    check();
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [iso]);
  return isPast;
}

function WhatArrives() {
  const t = useText();
  const items = [
    [
      t("The quote", "कोटेशन"),
      t("A photo of it, or its items typed in", "उसकी फ़ोटो, या टाइप की हुई चीज़ें"),
    ],
    [
      t("The pressure gauge", "प्रेशर गेज"),
      t("Shows whether the gas is really low", "दिखाता है कि गैस सच में कम है या नहीं"),
    ],
    [
      t("A short video", "एक छोटा वीडियो"),
      t("The fault itself, with its sound", "ख़राबी, उसकी आवाज़ के साथ"),
    ],
    [
      t("The verdict", "नतीजा"),
      t(
        "From a reviewer, usually within 30 minutes between 9am and 9pm",
        "जाँचकर्ता से, आमतौर पर 30 मिनट में, सुबह 9 से रात 9 के बीच",
      ),
    ],
  ];
  return (
    <section className="rounded-2xl border bg-card">
      <h2 className="px-5 pt-5 text-lg sm:px-6 sm:pt-6">
        {t("What will arrive here", "यहाँ क्या आएगा")}
      </h2>
      <dl className="mt-3 divide-y text-[15px]">
        {items.map(([title, note]) => (
          <div key={title} className="px-5 py-3.5 sm:px-6">
            <dt className="font-medium">{title}</dt>
            <dd className="mt-0.5 text-sm text-muted-foreground">{note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function QuoteSkeleton() {
  const t = useText();
  return (
    <div role="status">
      <span className="sr-only">{t("Loading", "लोड हो रहा है")}</span>
      <Skeleton className="h-10 w-72 max-w-full" />
      <Skeleton className="mt-3 h-5 w-48" />
      <Skeleton className="mt-6 h-32 rounded-2xl" />
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Skeleton className="h-80 rounded-2xl" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    </div>
  );
}
