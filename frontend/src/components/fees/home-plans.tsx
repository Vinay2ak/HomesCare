"use client";

import { useQuery } from "@tanstack/react-query";
import { TestMode } from "@/components/fees/test-mode";
import { usePay } from "@/components/fees/use-pay";
import { FormError } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate, formatPaise } from "@/lib/format";
import { feesQuery, homePlanQuery, homesQuery } from "@/lib/queries";
import { useText } from "@/lib/use-language";
import type { Home, Prices } from "@/types/api";

/** The yearly plan of each home. Hidden while HomeCare can't take payments. */
export function HomePlans() {
  const t = useText();
  const fees = useQuery(feesQuery).data;
  const homes = useQuery(homesQuery).data;
  if (!fees?.is_open || !homes?.length) return null;
  return (
    <section aria-labelledby="plans" className="mt-10 max-w-xl">
      <h2 id="plans" className="text-xl">
        {t("Parent Home Plan", "पैरेंट होम प्लान")}
      </h2>
      <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
        {t(
          `${formatPaise(fees.plan_paise)} for one year and up to ${fees.plan_checks} Quote Checks on one home. Without it, each check costs ${formatPaise(fees.check_paise)}, and only if you approve the quote. The plan does not renew by itself.`,
          `${formatPaise(fees.plan_paise)} में एक साल, एक घर के लिए ${fees.plan_checks} कोटेशन चेक तक। इसके बिना हर चेक ${formatPaise(fees.check_paise)} का है, और तभी जब आप कोटेशन मंज़ूर करें। प्लान अपने आप दोबारा चालू नहीं होता।`,
        )}
      </p>
      <ul className="mt-4 divide-y rounded-xl border bg-card">
        {homes.map((home) => (
          <PlanRow key={home.id} home={home} fees={fees} />
        ))}
      </ul>
      {fees.is_test && (
        <div className="mt-3">
          <TestMode />
        </div>
      )}
    </section>
  );
}

function PlanRow({ home, fees }: { home: Home; fees: Prices }) {
  const t = useText();
  const plan = useQuery(homePlanQuery(home.id));
  const { pay, isBusy } = usePay();
  if (plan.isPending) return <Skeleton className="m-5 h-10" />;
  const current = plan.data;
  const hasChecks = current && current.checks_left > 0;
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h3 className="font-sans text-[15px] font-medium tracking-normal wrap-anywhere">
            {home.nickname}
          </h3>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {current
              ? t(
                  `${current.checks_left} of ${current.checks_total} checks left until ${formatDate(current.ends_at)}`,
                  `${formatDate(current.ends_at)} तक ${current.checks_total} में से ${current.checks_left} चेक बाकी`,
                )
              : t("No plan", "प्लान नहीं है")}
          </p>
        </div>
        {!hasChecks && !plan.isError && (
          <Button
            variant="outline"
            aria-label={t(`Get the plan for ${home.nickname}`, `${home.nickname} के लिए प्लान लें`)}
            aria-disabled={isBusy}
            onClick={() => !isBusy && pay.mutate({ homeId: home.id })}
          >
            {isBusy
              ? t("Opening…", "खुल रहा है…")
              : t(
                  `Get it for ${formatPaise(fees.plan_paise)}`,
                  `${formatPaise(fees.plan_paise)} में लें`,
                )}
          </Button>
        )}
      </div>
      <FormError error={pay.error ?? plan.error} />
    </li>
  );
}
