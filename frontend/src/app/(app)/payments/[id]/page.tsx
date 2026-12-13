"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect } from "react";
import { ListSkeleton, LoadError, NotFound } from "@/components/page";
import { Button } from "@/components/ui/button";
import { isMissing } from "@/lib/api-client";
import { formatPaise } from "@/lib/format";
import { feesQuery, paymentQuery } from "@/lib/queries";
import { useText } from "@/lib/use-language";
import type { Payment } from "@/types/api";

/** Where the payment service sends the family back to, whether they paid or not. */
export default function PaymentPage() {
  const t = useText();
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const payment = useQuery(paymentQuery(id));
  const isPaid = payment.data?.status === "PAID";

  useEffect(() => {
    if (!isPaid) return;
    void queryClient.invalidateQueries({ queryKey: ["quotes"] });
    void queryClient.invalidateQueries({ queryKey: ["fees", "plan"] });
  }, [isPaid, queryClient]);

  if (isMissing(payment.error)) {
    return (
      <NotFound title={t("We can't find this payment", "यह भुगतान नहीं मिला")}>
        {t(
          "It may belong to another account, or the link may be incomplete.",
          "हो सकता है यह किसी और खाते का हो, या लिंक अधूरा हो।",
        )}
      </NotFound>
    );
  }
  if (!payment.data) {
    return payment.error ? (
      <LoadError error={payment.error} onRetry={() => void payment.refetch()} />
    ) : (
      <ListSkeleton rows={2} />
    );
  }
  return (
    <div className="mx-auto max-w-lg">
      {isPaid ? (
        <Paid payment={payment.data} />
      ) : (
        <NotPaid
          payment={payment.data}
          isChecking={payment.isFetching}
          onCheck={() => void payment.refetch()}
        />
      )}
    </div>
  );
}

const nextPage = ({ quote_check_id }: Payment) =>
  quote_check_id ? `/quotes/${quote_check_id}` : "/account";

function Paid({ payment }: { payment: Payment }) {
  const t = useText();
  const isPlan = payment.kind === "PLAN";
  const planChecks = useQuery(feesQuery).data?.plan_checks;
  return (
    <section role="status" className="rounded-2xl border bg-card p-6 sm:p-8">
      <span className="relative flex size-16 items-center justify-center">
        <motion.span
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 380, damping: 20 }}
          className="absolute inset-0 rounded-full bg-forest"
        />
        <motion.span
          initial={{ clipPath: "inset(0 100% 0 0)" }}
          animate={{ clipPath: "inset(0 0% 0 0)" }}
          transition={{ duration: 0.3, delay: 0.2, ease: "easeOut" }}
          className="relative text-white"
        >
          <Check className="size-8 [stroke-width:2.5]" />
        </motion.span>
      </span>
      <h1 className="mt-5 text-[28px] leading-9">
        {isPlan ? t("Your plan has started", "आपका प्लान शुरू हो गया") : t("Fee paid", "फ़ीस मिल गई")}
      </h1>
      <p className="mt-2 text-[17px] leading-7 text-muted-foreground">
        {t(
          `We received ${formatPaise(payment.amount_paise)}.`,
          `हमें ${formatPaise(payment.amount_paise)} मिले।`,
        )}{" "}
        {!isPlan
          ? t(
              "Now only the technician is left to pay, directly and once the work is done.",
              "अब सिर्फ़ टेक्नीशियन को देना बाकी है, सीधे, काम पूरा होने पर।",
            )
          : planChecks &&
            t(
              `The next year has up to ${planChecks} Quote Checks for this home.`,
              `इस घर के लिए अगले एक साल में ${planChecks} कोटेशन चेक तक मिलेंगे।`,
            )}{" "}
        {isPlan && payment.quote_check_id && t("This one is the first.", "यह पहला है।")}
      </p>
      <Button asChild size="lg" className="mt-6 w-full sm:w-auto">
        <Link href={nextPage(payment)}>
          {payment.quote_check_id
            ? t("Back to the quote", "कोटेशन पर वापस")
            : t("See your plan", "अपना प्लान देखें")}
        </Link>
      </Button>
    </section>
  );
}

interface NotPaidProps {
  payment: Payment;
  isChecking: boolean;
  onCheck: () => void;
}

function NotPaid({ payment, isChecking, onCheck }: NotPaidProps) {
  const t = useText();
  const isClosed = payment.status === "CLOSED";
  return (
    <section className="rounded-2xl border bg-card p-6 sm:p-8">
      <h1 className="text-[28px] leading-9">
        {isClosed
          ? t("This payment link is closed", "यह भुगतान लिंक बंद है")
          : t("No payment yet", "अभी भुगतान नहीं मिला")}
      </h1>
      <p className="mt-2 text-[17px] leading-7 text-muted-foreground">
        {isClosed
          ? t(
              "It was replaced or ran out. Go back to choose again.",
              "यह बदल गया या इसका समय निकल गया। वापस जाकर फिर चुनें।",
            )
          : t(
              "If you have just paid, it can take a minute to arrive. Don't pay twice: this page keeps looking.",
              "अभी-अभी भुगतान किया है तो पहुँचने में एक मिनट लग सकता है। दो बार न दें: यह पेज देखता रहेगा।",
            )}
      </p>
      <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
        {!isClosed && (
          <>
            <Button size="lg" aria-disabled={isChecking} onClick={() => !isChecking && onCheck()}>
              {isChecking ? t("Looking…", "देख रहे हैं…") : t("Look again", "फिर देखें")}
            </Button>
            <Button asChild size="lg" variant="outline">
              <a href={payment.link_url}>{t("Open the payment page", "भुगतान का पेज खोलें")}</a>
            </Button>
          </>
        )}
        <Button asChild size="lg" variant={isClosed ? "default" : "ghost"}>
          <Link href={nextPage(payment)}>{t("Go back", "वापस")}</Link>
        </Button>
      </div>
    </section>
  );
}
