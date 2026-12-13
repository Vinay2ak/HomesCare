"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { TestMode } from "@/components/fees/test-mode";
import { usePay } from "@/components/fees/use-pay";
import { FormError } from "@/components/form";
import { LoadError } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { core } from "@/lib/api-client";
import { formatDate, formatPaise } from "@/lib/format";
import { feesQuery, homePlanQuery, quoteQuery } from "@/lib/queries";
import { useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";
import type { HomePlan, PaymentKind, Prices, QuoteCheckDetail } from "@/types/api";

/** HomeCare's own fee for an approved quote: by plan, for this check, or for a year. */
export function FeeCard({ quote }: { quote: QuoteCheckDetail }) {
  const t = useText();
  const fees = useQuery(feesQuery);
  const plan = useQuery(homePlanQuery(quote.home_id));
  const error = fees.error ?? plan.error;
  if (error && (!fees.data || plan.data === undefined)) {
    return (
      <LoadError error={error} onRetry={() => void Promise.all([fees.refetch(), plan.refetch()])} />
    );
  }
  if (!fees.data || plan.data === undefined) return <Skeleton className="h-72 rounded-2xl" />;
  return (
    <section aria-labelledby="fee" className="rounded-2xl border bg-card p-5 sm:p-6">
      <h2 id="fee" className="text-lg">
        {t("Quote Check fee", "कोटेशन चेक की फ़ीस")}
      </h2>
      {plan.data && plan.data.checks_left > 0 ? (
        <UsePlan quote={quote} plan={plan.data} />
      ) : fees.data.is_open ? (
        <ChooseFee quote={quote} fees={fees.data} />
      ) : (
        <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
          {t(
            "Nothing to pay HomeCare yet: fees can't be paid online for now.",
            "HomeCare को अभी कुछ नहीं देना है: फ़ीस अभी ऑनलाइन नहीं दी जा सकती।",
          )}
        </p>
      )}
    </section>
  );
}

function UsePlan({ quote, plan }: { quote: QuoteCheckDetail; plan: HomePlan }) {
  const t = useText();
  const queryClient = useQueryClient();
  const use = useMutation({
    mutationFn: () =>
      core.post("/quote-checks/{quote_id}/use-plan", { path: { quote_id: quote.id } }),
    onSuccess: (paid) => queryClient.setQueryData(quoteQuery(quote.id).queryKey, paid),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["quotes"] }),
        queryClient.invalidateQueries({ queryKey: ["fees"] }),
      ]),
  });
  const isBusy = use.isPending || use.isSuccess;
  return (
    <>
      <p className="mt-1.5 text-[15px] leading-6">
        {t(
          `Your Parent Home Plan covers this. It has ${plan.checks_left} of ${plan.checks_total} checks left until ${formatDate(plan.ends_at)}.`,
          `यह आपके पैरेंट होम प्लान में शामिल है। ${formatDate(plan.ends_at)} तक ${plan.checks_total} में से ${plan.checks_left} चेक बाकी हैं।`,
        )}
      </p>
      <div className="mt-5 grid gap-3">
        <FormError error={use.error} />
        <Button size="lg" aria-disabled={isBusy} onClick={() => !isBusy && use.mutate()}>
          {isBusy ? t("One moment…", "एक पल…") : t("Use one check", "एक चेक इस्तेमाल करें")}
        </Button>
      </div>
    </>
  );
}

function ChooseFee({ quote, fees }: { quote: QuoteCheckDetail; fees: Prices }) {
  const t = useText();
  const [kind, setKind] = useState<PaymentKind>("CHECK");
  const { pay, isBusy } = usePay();
  const price = formatPaise(kind === "PLAN" ? fees.plan_paise : fees.check_paise);
  return (
    <>
      <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
        {t(
          "For checking the price. It is separate from what the technician gets.",
          "कीमत जाँचने के लिए। यह टेक्नीशियन के पैसों से अलग है।",
        )}
      </p>
      <fieldset className="mt-4 grid gap-2.5">
        <legend className="sr-only">
          {t("What would you like to pay for?", "आप किसके लिए भुगतान करना चाहते हैं?")}
        </legend>
        <Option
          title={t("This check", "यह चेक")}
          price={formatPaise(fees.check_paise)}
          note={t("Paid once, for this quote.", "एक बार, इसी कोटेशन के लिए।")}
          isChosen={kind === "CHECK"}
          onChoose={() => setKind("CHECK")}
        />
        <Option
          title={t("Parent Home Plan", "पैरेंट होम प्लान")}
          price={formatPaise(fees.plan_paise)}
          note={t(
            `Up to ${fees.plan_checks} checks for this home in one year. This one is the first. It does not renew by itself.`,
            `इस घर के लिए एक साल में ${fees.plan_checks} चेक तक। यह पहला होगा। यह अपने आप दोबारा चालू नहीं होता।`,
          )}
          isChosen={kind === "PLAN"}
          onChoose={() => setKind("PLAN")}
        />
      </fieldset>
      <div className="mt-5 grid gap-3">
        <FormError error={pay.error} />
        <Button
          size="lg"
          aria-disabled={isBusy}
          onClick={() => !isBusy && pay.mutate({ quoteId: quote.id, kind })}
        >
          {isBusy
            ? t("Opening the payment page…", "भुगतान का पेज खुल रहा है…")
            : t(`Pay ${price} to HomeCare`, `HomeCare को ${price} दें`)}
        </Button>
        <p className="text-sm leading-5 text-muted-foreground">
          {t(
            "By UPI, card or net banking, on Razorpay's page.",
            "UPI, कार्ड या नेट बैंकिंग से, Razorpay के पेज पर।",
          )}
        </p>
        {fees.is_test && <TestMode />}
      </div>
    </>
  );
}

interface OptionProps {
  title: string;
  price: string;
  note: string;
  isChosen: boolean;
  onChoose: () => void;
}

function Option({ title, price, note, isChosen, onChoose }: OptionProps) {
  const id = useId();
  return (
    <label
      className={cn(
        "grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-3 rounded-xl border px-4 py-3.5 transition-colors has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
        isChosen ? "border-foreground bg-secondary/60" : "border-input hover:bg-secondary/40",
      )}
    >
      <input
        type="radio"
        name="fee"
        checked={isChosen}
        onChange={onChoose}
        aria-describedby={id}
        className="size-4 translate-y-0.5 accent-foreground outline-none"
      />
      <span className="text-[15px] font-medium">{title}</span>
      <span className="figure text-[17px] font-medium">{price}</span>
      <span id={id} className="col-start-2 mt-0.5 text-sm leading-5 text-muted-foreground">
        {note}
      </span>
    </label>
  );
}
