"use client";

import { motion } from "framer-motion";
import { Check, CircleQuestionMark, Copy, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPaise, formatStamp } from "@/lib/format";
import { reviewerText } from "@/lib/reviewer-hindi";
import { copyLink } from "@/lib/share";
import { useNow } from "@/lib/time-left";
import { useLanguage, useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";
import { aboveFair, VERDICTS } from "@/lib/verdicts";
import type { QuoteCheckDetail } from "@/types/api";

interface VerdictCardProps {
  quote: QuoteCheckDetail;
  /** The family's answer, or the buttons for it. */
  children?: React.ReactNode;
}

/** What the reviewer says about the whole quote, and what to ask. */
export function VerdictCard({ quote, children }: VerdictCardProps) {
  const [language] = useLanguage();
  const t = useText();
  const { result, verdict } = quote;
  if (!result || !verdict) return null;
  const { label, text, fill } = VERDICTS[result];
  const Icon =
    result === "FAIR" ? Check : result === "OVERPRICED" ? TrendingUp : CircleQuestionMark;
  const extra = aboveFair(quote.lines);
  const stamp = formatStamp(verdict.created_at);
  const ask = verdict.ask && reviewerText(verdict.ask, language);
  return (
    <section aria-labelledby="verdict" className="rounded-2xl border bg-card p-5 sm:p-7">
      <div className="flex items-start gap-4">
        <motion.span
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 420, damping: 22, delay: 0.12 }}
          className={cn(
            "flex size-12 shrink-0 items-center justify-center rounded-full text-white",
            fill,
          )}
        >
          <Icon className="size-6 [stroke-width:2.25]" />
        </motion.span>
        <div className="min-w-0">
          <h2 id="verdict" className={cn("text-2xl leading-8 text-balance sm:text-[28px]", text)}>
            {t(label)}
          </h2>
          <p className="mt-1.5 max-w-2xl text-[17px] leading-7 whitespace-pre-line wrap-anywhere">
            {reviewerText(verdict.reason, language)}
          </p>
          {extra > 0 && (
            <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
              <span className="figure text-foreground">{formatPaise(extra)}</span>{" "}
              {t("of the total is above the fair range.", "कुल रकम में सही कीमत से ज़्यादा है।")}
            </p>
          )}
        </div>
      </div>
      {ask && (
        <div className="mt-5 flex flex-col gap-3 rounded-xl bg-secondary p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-5">
          <div className="min-w-0">
            <h3 className="font-sans text-sm font-normal tracking-normal text-muted-foreground">
              {t("Ask the technician", "टेक्नीशियन से पूछें")}
            </h3>
            <p className="mt-0.5 text-[17px] leading-6 font-medium wrap-anywhere">{ask}</p>
          </div>
          <Button
            variant="outline"
            className="shrink-0 self-start sm:self-auto"
            onClick={() => void copyLink(ask, t("Question copied", "सवाल कॉपी हो गया"))}
          >
            <Copy />
            {t("Copy", "कॉपी करें")}
          </Button>
        </div>
      )}
      {children && <div className="mt-6">{children}</div>}
      <p className="mt-6 border-t pt-4 text-sm leading-5 text-muted-foreground">
        {t(
          `Checked by a HomeCare reviewer on ${stamp.day} at ${stamp.time}. Quote Check gives an opinion on price based on real quotes; it is not a guarantee.`,
          `HomeCare के जाँचकर्ता ने ${stamp.day} को ${stamp.time} बजे जाँचा। कोटेशन चेक असली कोटेशन के आधार पर कीमत के बारे में एक राय है; यह गारंटी नहीं है।`,
        )}
      </p>
    </section>
  );
}

/** While nobody has judged the quote yet. */
export function WaitingForVerdict({ quote }: { quote: QuoteCheckDetail }) {
  const t = useText();
  const due = quote.review_due_at;
  const now = useNow();
  const isLate = due !== null && Date.parse(due) < now;
  const stamp = due && formatStamp(due);
  return (
    <section className="rounded-2xl border bg-card p-5 sm:p-6">
      <h2 className="text-lg">
        {quote.status === "IN_REVIEW"
          ? t("A reviewer is checking it now", "जाँचकर्ता इसे अभी देख रहा है")
          : t("Waiting for a reviewer", "जाँच का इंतज़ार है")}
      </h2>
      <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
        {isLate || !stamp ? (
          t(
            "This is taking longer than the 30 minutes we aim for. It is still in the queue.",
            "इसमें 30 मिनट से ज़्यादा लग रहे हैं। यह अभी भी क्रम में है।",
          )
        ) : (
          <>
            {t("Expected by", "इस समय तक मिलने की उम्मीद:")}{" "}
            <span className="figure whitespace-nowrap text-foreground">
              {stamp.day}, {stamp.time}
            </span>
            {t(". Reviewers work from 9am to 9pm.", "। जाँच सुबह 9 से रात 9 बजे तक होती है।")}
          </>
        )}{" "}
        {t(
          "You can close this page. The bell at the top tells you when it is ready.",
          "आप यह पेज बंद कर सकते हैं। तैयार होने पर ऊपर की घंटी बता देगी।",
        )}
      </p>
      <p className="mt-3 text-[15px] leading-6 font-medium">
        {t("Please don't pay before that.", "तब तक कृपया पैसे न दें।")}
      </p>
    </section>
  );
}
