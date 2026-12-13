"use client";

import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { AirVent, BadgeCheck, MessageCircle, ReceiptIndianRupee } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { QuoteRow } from "@/components/quotes/quote-row";
import { StartQuote } from "@/components/quotes/start-quote";
import { Button } from "@/components/ui/button";
import { recentQuotesQuery } from "@/lib/queries";
import { useText } from "@/lib/use-language";
import type { Home } from "@/types/api";

const PATH = [
  { icon: AirVent, label: { en: "You choose the AC", hi: "आप AC चुनते हैं" } },
  { icon: MessageCircle, label: { en: "Technician sends the quote", hi: "टेक्नीशियन कोटेशन भेजता है" } },
  { icon: BadgeCheck, label: { en: "You get a price verdict", hi: "कीमत पर राय मिलती है" } },
];

/** The dashboard's way into Quote Check, with the home's latest checks. */
export function QuoteCard({ home }: { home: Home }) {
  const t = useText();
  const [starting, setStarting] = useState(false);
  const quotes = useQuery(recentQuotesQuery(home.id)).data?.items ?? [];
  return (
    <section aria-labelledby="quote-check" className="mb-6 rounded-2xl border bg-card">
      <div className="grid gap-6 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-10">
        <div>
          <h2 id="quote-check" className="text-xl leading-7 text-balance md:text-2xl md:leading-8">
            {t("AC repair quote? Check it before you pay", "AC मरम्मत का कोटेशन? पैसे देने से पहले जाँचें")}
          </h2>
          <p className="mt-2 max-w-md text-[15px] leading-6 text-muted-foreground">
            {t(
              "A HomeCare reviewer tells you whether the price is fair and what to ask. You also see the written quote, the gas pressure and the fault yourself, even from another city.",
              "HomeCare का जाँचकर्ता बताता है कि कीमत सही है या नहीं, और क्या पूछना है। लिखा हुआ कोटेशन, गैस का प्रेशर और ख़राबी आप ख़ुद भी देखते हैं, चाहे दूसरे शहर में हों।",
            )}
          </p>
          <Button size="lg" className="mt-5 w-full sm:w-auto" onClick={() => setStarting(true)}>
            <ReceiptIndianRupee />
            {t("Start a Quote Check", "कोटेशन चेक शुरू करें")}
          </Button>
        </div>
        <QuotePath />
      </div>
      {quotes.length > 0 && (
        <div className="border-t">
          <div className="flex items-center justify-between gap-4 px-5 pt-4 pb-1 sm:px-6">
            <p className="text-sm text-muted-foreground">{t("Latest checks", "पिछले चेक")}</p>
            <Link
              href="/quotes"
              className="-mx-1 rounded-md px-1 text-sm font-medium underline-offset-4 hover:underline"
            >
              {t("See all", "सब देखें")}
            </Link>
          </div>
          <ul className="divide-y [&>li:last-child>a]:rounded-b-2xl">
            {quotes.map((quote) => (
              <QuoteRow key={quote.id} quote={quote} />
            ))}
          </ul>
        </div>
      )}
      <StartQuote open={starting} onOpenChange={setStarting} />
    </section>
  );
}

/** Draws itself once, from the family to the technician and back. */
function QuotePath() {
  const t = useText();
  return (
    <ol className="flex md:w-[340px]">
      {PATH.map(({ icon: Icon, label }, index) => (
        <li key={label.en} className="relative flex flex-1 flex-col items-center px-1 text-center">
          {index > 0 && (
            <motion.span
              aria-hidden
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.4, delay: 0.1 + index * 0.35, ease: "easeOut" }}
              className="absolute top-[22px] right-[calc(50%+1.75rem)] left-[calc(-50%+1.75rem)] h-px origin-left bg-foreground"
            />
          )}
          <motion.span
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.25, delay: index * 0.35, ease: "easeOut" }}
            className="flex size-11 items-center justify-center rounded-full border border-foreground"
          >
            <Icon className="size-5" />
          </motion.span>
          <span className="mt-2.5 text-[13px] leading-[18px] text-balance">{t(label)}</span>
        </li>
      ))}
    </ol>
  );
}
