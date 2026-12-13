"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { Check } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { FormError, MoneyField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { core } from "@/lib/api-client";
import { formatDate, formatPaise } from "@/lib/format";
import { quoteQuery } from "@/lib/queries";
import { useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";
import { totalOf } from "@/lib/verdicts";
import type { QuoteCheckDetail } from "@/types/api";

function useSave(quoteId: string, save: () => Promise<QuoteCheckDetail>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: save,
    onSuccess: (saved) => queryClient.setQueryData(quoteQuery(quoteId).queryKey, saved),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["quotes"] }),
        // A fixed AC counts as healthy again.
        queryClient.invalidateQueries({ queryKey: ["homes"] }),
      ]),
  });
}

/** After the repair: is it fixed, and what did it cost in the end? */
export function OutcomeForm({ quote }: { quote: QuoteCheckDetail }) {
  const t = useText();
  const earlier = quote.outcome;
  const [isFixed, setIsFixed] = useState<boolean | null>(null);
  const [paid, setPaid] = useState(
    String(Math.round((earlier?.final_amount_paise ?? totalOf(quote.lines)) / 100)),
  );
  const save = useSave(quote.id, () =>
    core.post("/quote-checks/{quote_id}/outcome", {
      path: { quote_id: quote.id },
      body: { final_amount_paise: Number(paid) * 100, is_fixed: isFixed === true },
    }),
  );
  const close = useSave(quote.id, () =>
    core.post("/quote-checks/{quote_id}/close", { path: { quote_id: quote.id } }),
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!save.isPending && isFixed !== null) save.mutate();
  }

  return (
    <section aria-labelledby="outcome" className="rounded-2xl border bg-card p-5 sm:p-6">
      <h2 id="outcome" className="text-lg">
        {earlier ? t("Not fixed yet", "अभी ठीक नहीं हुआ") : t("After the repair", "मरम्मत के बाद")}
      </h2>
      <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
        {earlier
          ? t(
              `You told us so on ${formatDate(earlier.recorded_at)}. Tell us again when it changes.`,
              `आपने ${formatDate(earlier.recorded_at)} को यह बताया था। कुछ बदले तो फिर बताएँ।`,
            )
          : t(
              "Two short answers. They help us judge the next family's quote fairly.",
              "दो छोटे जवाब। इनसे अगले परिवार का कोटेशन सही जाँचने में मदद मिलती है।",
            )}
      </p>
      <form onSubmit={submit} className="mt-5 grid gap-4">
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">
            {t("Does the AC work again?", "क्या AC फिर से चल रहा है?")}
          </legend>
          <div className="grid grid-cols-2 gap-2.5">
            <Answer isChosen={isFixed === true} onChoose={() => setIsFixed(true)}>
              {t("Yes, fixed", "हाँ, ठीक है")}
            </Answer>
            <Answer isChosen={isFixed === false} onChoose={() => setIsFixed(false)}>
              {t("Not yet", "अभी नहीं")}
            </Answer>
          </div>
        </fieldset>
        <MoneyField
          label={t("Paid to the technician so far", "अब तक टेक्नीशियन को दिए")}
          hint={t(
            "Everything together, without HomeCare's fee. Write 0 if you paid nothing.",
            "सब मिलाकर, HomeCare की फ़ीस छोड़कर। कुछ नहीं दिया तो 0 लिखें।",
          )}
          value={paid}
          onChange={(event) =>
            setPaid(event.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, ""))
          }
        />
        <FormError error={save.error ?? close.error} />
        <Button
          type="submit"
          size="lg"
          variant={isFixed ? "forest" : "default"}
          disabled={isFixed === null}
          aria-disabled={save.isPending}
        >
          {save.isPending
            ? t("Saving…", "सेव हो रहा है…")
            : isFixed
              ? t("Finish the check", "चेक पूरा करें")
              : t("Save", "सेव करें")}
        </Button>
        {earlier && (
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground"
            aria-disabled={close.isPending}
            onClick={() => !close.isPending && close.mutate()}
          >
            {close.isPending
              ? t("Closing…", "बंद हो रहा है…")
              : t("It won't be fixed. Close the check", "यह ठीक नहीं होगा। चेक बंद करें")}
          </Button>
        )}
      </form>
    </section>
  );
}

interface AnswerProps {
  isChosen: boolean;
  onChoose: () => void;
  children: string;
}

function Answer({ isChosen, onChoose, children }: AnswerProps) {
  return (
    <label
      className={cn(
        "flex h-12 cursor-pointer items-center justify-center rounded-lg border px-3 text-[15px] font-medium transition-colors has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
        isChosen ? "border-foreground bg-secondary" : "border-input hover:bg-secondary/40",
      )}
    >
      <input
        type="radio"
        name="is-fixed"
        required
        checked={isChosen}
        onChange={onChoose}
        className="sr-only"
      />
      {children}
    </label>
  );
}

/** The end of a check: from the first price asked to the price paid. */
export function OutcomeSummary({ quote }: { quote: QuoteCheckDetail }) {
  const t = useText();
  const { outcome } = quote;
  if (!outcome) return null;
  const { original_amount_paise: asked, final_amount_paise: paid, is_fixed, recorded_at } = outcome;
  if (!is_fixed) {
    return (
      <section className="rounded-2xl border bg-card p-5 sm:p-6">
        <h2 className="text-lg">{t("Closed without a repair", "बिना मरम्मत के बंद")}</h2>
        <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
          {t(
            `You told us on ${formatDate(recorded_at)} that it was not fixed. You had paid ${formatPaise(paid)}.`,
            `आपने ${formatDate(recorded_at)} को बताया कि यह ठीक नहीं हुआ। आपने ${formatPaise(paid)} दिए थे।`,
          )}
        </p>
      </section>
    );
  }
  const saved = asked - paid;
  return (
    <section aria-labelledby="summary" className="rounded-2xl border bg-card p-5 sm:p-7">
      <div className="flex items-start gap-4">
        <motion.span
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 420, damping: 22, delay: 0.12 }}
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-forest text-white"
        >
          <Check className="size-6 [stroke-width:2.25]" />
        </motion.span>
        <div className="min-w-0">
          <h2 id="summary" className="text-2xl leading-8 text-balance sm:text-[28px]">
            {saved > 0 ? (
              <>
                {t("Fixed, for", "ठीक हो गया,")} <CountUp paise={saved} /> {t("less", "कम में")}
              </>
            ) : (
              t("Fixed and finished", "ठीक हो गया, चेक पूरा")
            )}
          </h2>
          <p className="mt-1.5 text-[17px] leading-7 text-muted-foreground">
            {saved > 0
              ? t("Compared with the first quote for this repair.", "इस मरम्मत के पहले कोटेशन के मुकाबले।")
              : saved < 0
                ? t(
                    "It cost more than the first quote in the end.",
                    "आख़िर में पहले कोटेशन से ज़्यादा लगा।",
                  )
                : t(
                    "You paid exactly what was first asked.",
                    "आपने उतना ही दिया जितना पहले माँगा गया था।",
                  )}
          </p>
        </div>
      </div>
      <dl className="mt-6 grid max-w-md gap-3 text-[15px]">
        <PriceBar label={t("First asked", "पहले माँगा")} paise={asked} most={Math.max(asked, paid)} />
        <PriceBar
          label={t("Paid in the end", "आख़िर में दिया")}
          paise={paid}
          most={Math.max(asked, paid)}
          isFinal
        />
      </dl>
    </section>
  );
}

interface PriceBarProps {
  label: string;
  paise: number;
  most: number;
  isFinal?: boolean;
}

function PriceBar({ label, paise, most, isFinal }: PriceBarProps) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <dt className={cn(!isFinal && "text-muted-foreground")}>{label}</dt>
        <dd className="figure font-medium">{formatPaise(paise)}</dd>
      </div>
      <div aria-hidden className="mt-1.5 h-2 rounded-r">
        <motion.div
          initial={{ width: "0%" }}
          animate={{ width: `${(paise / most) * 100}%` }}
          transition={{ duration: 0.6, delay: isFinal ? 0.45 : 0.15, ease: [0.22, 1, 0.36, 1] }}
          className={cn("h-full rounded-r", isFinal ? "bg-forest" : "bg-input")}
        />
      </div>
    </div>
  );
}

/** Counts up once. Screen readers get only the final amount. */
function CountUp({ paise }: { paise: number }) {
  const isStill = useReducedMotion();
  const value = useMotionValue(isStill ? paise : 0);
  const text = useTransform(value, (now) => formatPaise(Math.round(now / 100) * 100));
  useEffect(() => {
    if (isStill) return;
    const counting = animate(value, paise, { duration: 0.8, delay: 0.3, ease: "easeOut" });
    return () => counting.stop();
  }, [isStill, paise, value]);
  return (
    <span className="whitespace-nowrap text-forest">
      <span className="sr-only">{formatPaise(paise)}</span>
      <motion.span aria-hidden className="tabular-nums">
        {text}
      </motion.span>
    </span>
  );
}
