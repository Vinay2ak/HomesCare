"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useId } from "react";
import { MoneyField, TextAreaField } from "@/components/form";
import { Sentences } from "@/components/reviews/sentences";
import { UsualPrice } from "@/components/reviews/usual-price";
import { Button } from "@/components/ui/button";
import { addSentence, dropStale, type Judged, rangeProblem } from "@/lib/review-draft";
import { cn } from "@/lib/utils";
import { GAS_AGAIN_REASON, LINE_REASONS, type Suggestion, VERDICTS } from "@/lib/verdicts";
import type { PriceRange, Verdict } from "@/types/api";

interface JudgementFieldsProps {
  /** What is judged, for screen readers. */
  name: string;
  value: Judged;
  amountPaise: number;
  /** From the price book. */
  usual: PriceRange | undefined;
  /** False for an item that no price book can cover. */
  canHaveUsual: boolean;
  suggestion: Suggestion | null;
  onChange: (part: Partial<Judged>) => void;
}

export function JudgementFields(props: JudgementFieldsProps) {
  const { name, value, amountPaise, usual, canHaveUsual, suggestion, onChange } = props;
  const group = useId();
  const rupees = (field: "min" | "max") => ({
    maxLength: 6,
    value: value[field],
    onChange: (event: { target: { value: string } }) =>
      onChange({ [field]: event.target.value.replace(/\D/g, "") }),
  });

  const choose = (verdict: Verdict, reason: string) =>
    onChange({
      verdict,
      reason,
      // The book's range, unless the reviewer has already typed one.
      ...(verdict === "OVERPRICED" &&
        usual &&
        amountPaise > usual.high_paise &&
        !value.min &&
        !value.max && {
          min: String(usual.low_paise / 100),
          max: String(usual.high_paise / 100),
        }),
    });

  return (
    <div className="mt-4">
      {canHaveUsual && <UsualPrice usual={usual} amountPaise={amountPaise} />}
      {suggestion && value.verdict !== suggestion.verdict && (
        <div
          className={cn(
            "mb-3 flex items-center justify-between gap-4 rounded-lg border py-2 pr-2 pl-3.5",
            suggestion.verdict === "FAIR"
              ? "bg-secondary"
              : "border-terracotta/30 bg-terracotta-soft",
          )}
        >
          <p className="text-sm leading-5">
            {suggestion.by} suggest{suggestion.by === "The price book" && "s"}:{" "}
            <span className="font-medium">{VERDICTS[suggestion.verdict].short}</span>
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => choose(suggestion.verdict, suggestion.reason)}
          >
            Use it
          </Button>
        </div>
      )}
      <fieldset>
        <legend className="sr-only">Verdict on: {name}</legend>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(VERDICTS) as Verdict[]).map((verdict) => (
            <label
              key={verdict}
              className={cn(
                "relative flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
                value.verdict === verdict
                  ? "border-foreground ring-1 ring-foreground"
                  : "border-input text-muted-foreground hover:text-foreground",
              )}
            >
              <input
                type="radio"
                required
                name={group}
                value={verdict}
                checked={value.verdict === verdict}
                onChange={() => choose(verdict, dropStale(value.reason, LINE_REASONS, verdict))}
                // Over the label, so that the browser's "choose one" message points at it.
                className="absolute inset-0 cursor-pointer appearance-none outline-none"
              />
              <span aria-hidden className={cn("size-2 rounded-full", VERDICTS[verdict].fill)} />
              {VERDICTS[verdict].short}
            </label>
          ))}
        </div>
      </fieldset>
      <AnimatePresence initial={false}>
        {value.verdict && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            // Room for the fields' focus rings, which the moving edge would cut off.
            className="-mx-1 overflow-hidden px-1"
          >
            {value.verdict === "OVERPRICED" && (
              <div className="pt-4">
                <div className="grid grid-cols-2 gap-3">
                  <MoneyField label="Fair from" {...rupees("min")} />
                  <MoneyField label="Fair up to" {...rupees("max")} />
                </div>
                <p role="alert" className="mt-1.5 text-sm text-crimson empty:hidden">
                  {rangeProblem(value, amountPaise)}
                </p>
              </div>
            )}
            <div className="pt-4 pb-1">
              <TextAreaField
                label="Reason"
                optional={value.verdict === "FAIR"}
                rows={2}
                maxLength={300}
                value={value.reason}
                onChange={(event) => onChange({ reason: event.target.value })}
              />
              <Sentences
                // The one about an earlier refill only where the records show one.
                sentences={[
                  ...(suggestion?.by === "The price book" && suggestion.verdict === value.verdict
                    ? [suggestion.reason]
                    : []),
                  ...LINE_REASONS[value.verdict].filter(
                    (reason) => reason !== GAS_AGAIN_REASON || reason === suggestion?.reason,
                  ),
                ]}
                text={value.reason}
                onAdd={(sentence) => onChange({ reason: addSentence(value.reason, sentence) })}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
