import { AirVent, ChevronRight } from "lucide-react";
import Link from "next/link";
import { formatDate } from "@/lib/format";
import type { Text } from "@/lib/language";
import { acName } from "@/lib/quote-items";
import { useLanguage, useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";
import { VERDICTS } from "@/lib/verdicts";
import type { QuoteCheck, Verdict } from "@/types/api";

type Progress = Pick<QuoteCheck, "status" | "opened_at" | "result">;

const ANSWERS: Partial<Record<QuoteCheck["status"], Text>> = {
  APPROVED: { en: "You approved it", hi: "आपने मंज़ूर किया" },
  REVISION_REQUESTED: { en: "You asked for a new quote", hi: "आपने नया कोटेशन माँगा" },
  REJECTED: { en: "You rejected it", hi: "आपने मना किया" },
  PAID: { en: "Tell us how it went", hi: "बताएँ कैसा रहा" },
  OUTCOME_RECORDED: { en: "Not fixed yet", hi: "अभी ठीक नहीं हुआ" },
  CLOSED: { en: "Finished", hi: "पूरा हुआ" },
};

export function QuoteStatusLabel({ quote }: { quote: Progress }) {
  const t = useText();
  if (quote.result) {
    const answer = ANSWERS[quote.status];
    return (
      <>
        <VerdictLabel verdict={quote.result} />
        {answer && <span>{t(answer)}</span>}
      </>
    );
  }
  const [label, tone] =
    quote.status === "IN_REVIEW"
      ? [t("Reviewer is checking it", "जाँच हो रही है"), "bg-foreground"]
      : quote.status === "UPLOADED"
        ? [t("Waiting for a reviewer", "जाँच का इंतज़ार"), "bg-foreground"]
        : quote.opened_at
          ? [t("Technician is adding it", "टेक्नीशियन भर रहा है"), "bg-foreground"]
          : [t("Waiting for the technician", "टेक्नीशियन का इंतज़ार"), "bg-terracotta"];
  return (
    <span className="inline-flex items-center gap-1.5 text-foreground">
      <span aria-hidden className={cn("size-1.5 rounded-full", tone)} />
      {label}
    </span>
  );
}

export function VerdictLabel({ verdict }: { verdict: Verdict }) {
  const t = useText();
  const { label, text, fill } = VERDICTS[verdict];
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-medium", text)}>
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", fill)} />
      {t(label)}
    </span>
  );
}

export function QuoteRow({ quote }: { quote: QuoteCheck }) {
  const [language] = useLanguage();
  return (
    <li>
      <Link
        href={`/quotes/${quote.id}`}
        className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-secondary/60 md:px-6"
      >
        <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-secondary">
          <AirVent className="size-[22px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-sans text-[15px] font-medium tracking-normal wrap-anywhere">
            {acName(quote.asset, language)}
          </h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <QuoteStatusLabel quote={quote} />
            <span>{formatDate(quote.sent_at ?? quote.created_at)}</span>
          </p>
        </div>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  );
}
