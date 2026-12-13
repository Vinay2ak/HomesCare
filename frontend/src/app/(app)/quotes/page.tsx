"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState, ListSkeleton, LoadError, PageHeading } from "@/components/page";
import { QuoteRow } from "@/components/quotes/quote-row";
import { StartQuote } from "@/components/quotes/start-quote";
import { Button } from "@/components/ui/button";
import { quotesQuery } from "@/lib/queries";
import { useText } from "@/lib/use-language";

export default function QuotesPage() {
  const t = useText();
  const [starting, setStarting] = useState(false);
  const quotes = useInfiniteQuery(quotesQuery);
  const items = quotes.data?.pages.flatMap((page) => page.items) ?? [];
  const start = (
    <Button onClick={() => setStarting(true)}>
      <Plus />
      {t("Start a Quote Check", "कोटेशन चेक शुरू करें")}
    </Button>
  );

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-4">
        <PageHeading title={t("Quote checks", "कोटेशन चेक")} />
        {items.length > 0 && <div className="mb-6">{start}</div>}
      </div>
      {quotes.isPending ? (
        <ListSkeleton rows={4} />
      ) : quotes.isError && items.length === 0 ? (
        <LoadError error={quotes.error} onRetry={() => void quotes.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState title={t("No quotes checked yet", "अभी तक कोई कोटेशन नहीं जाँचा")} action={start}>
          {t(
            "When a technician quotes for an AC repair, send them a link. Their quote and photos arrive here, and a reviewer tells you whether the price is fair before anyone pays.",
            "जब टेक्नीशियन AC मरम्मत का कोटेशन दे, उसे लिंक भेजें। कोटेशन और फ़ोटो यहाँ आएँगे, और पैसे देने से पहले जाँचकर्ता बताएगा कि कीमत सही है या नहीं।",
          )}
        </EmptyState>
      ) : (
        <>
          <ul className="divide-y rounded-xl border bg-card [&>li:first-child>a]:rounded-t-xl [&>li:last-child>a]:rounded-b-xl">
            {items.map((quote) => (
              <QuoteRow key={quote.id} quote={quote} />
            ))}
          </ul>
          {quotes.hasNextPage && (
            <Button
              variant="outline"
              className="mt-5"
              disabled={quotes.isFetchingNextPage}
              onClick={() => void quotes.fetchNextPage()}
            >
              {quotes.isFetchingNextPage
                ? t("Loading", "लोड हो रहा है")
                : t("Show more", "और दिखाएँ")}
            </Button>
          )}
        </>
      )}
      <StartQuote open={starting} onOpenChange={setStarting} />
    </>
  );
}
