"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { TestMode } from "@/components/fees/test-mode";
import { FormError } from "@/components/form";
import { ListSkeleton, LoadError } from "@/components/page";
import { Button } from "@/components/ui/button";
import { core } from "@/lib/api-client";
import { formatPaise } from "@/lib/format";
import { paymentQuery } from "@/lib/queries";
import { useText } from "@/lib/use-language";

/** Stands in for Razorpay's page until there are keys. The backend refuses it otherwise. */
export default function TestPaymentPage() {
  const t = useText();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const payment = useQuery({ ...paymentQuery(id), refetchInterval: false });
  const pay = useMutation({
    mutationFn: () => core.post("/payments/{payment_id}/simulate", { path: { payment_id: id } }),
    onSuccess: (paid) => {
      queryClient.setQueryData(paymentQuery(id).queryKey, paid);
      router.replace(`/payments/${id}`);
    },
  });
  const isBusy = pay.isPending || pay.isSuccess;

  if (payment.error) {
    return <LoadError error={payment.error} onRetry={() => void payment.refetch()} />;
  }
  if (!payment.data) return <ListSkeleton rows={2} />;
  const price = formatPaise(payment.data.amount_paise);
  return (
    <section className="mx-auto max-w-lg rounded-2xl border bg-card p-6 sm:p-8">
      <TestMode />
      <h1 className="mt-5 text-[28px] leading-9">{t("Pretend payment page", "नकली भुगतान पेज")}</h1>
      <p className="mt-2 text-[15px] leading-6 text-muted-foreground">
        {t(
          "On the real website, Razorpay's page opens here and the family pays by UPI.",
          "असली वेबसाइट पर यहाँ Razorpay का पेज खुलता है और परिवार UPI से भुगतान करता है।",
        )}
      </p>
      <p className="mt-6 flex items-baseline justify-between gap-4 border-y py-4">
        <span>
          {payment.data.kind === "PLAN"
            ? t("Parent Home Plan", "पैरेंट होम प्लान")
            : t("Quote Check fee", "कोटेशन चेक की फ़ीस")}
        </span>
        <span className="figure text-2xl font-medium">{price}</span>
      </p>
      <div className="mt-6 grid gap-2.5">
        <FormError error={pay.error} />
        <Button
          size="lg"
          variant="forest"
          aria-disabled={isBusy}
          onClick={() => !isBusy && pay.mutate()}
        >
          {isBusy
            ? t("Paying…", "भुगतान हो रहा है…")
            : t(`Pretend to pay ${price}`, `${price} का नकली भुगतान करें`)}
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link href={`/payments/${id}`}>{t("Leave without paying", "बिना भुगतान के वापस")}</Link>
        </Button>
      </div>
    </section>
  );
}
