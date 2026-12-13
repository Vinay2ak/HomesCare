"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { AnimatePresence } from "framer-motion";
import { EmptyState, ListSkeleton, LoadError } from "@/components/page";
import { PriceRow } from "@/components/prices/price-row";
import { Button } from "@/components/ui/button";
import { pricesQuery } from "@/lib/queries";

/** Single prices: all of them, or those from approved quotes that nobody has looked at yet. */
export function PriceList({ onlyWaiting }: { onlyWaiting: boolean }) {
  const prices = useInfiniteQuery(pricesQuery(onlyWaiting ? "WAITING" : null));
  const items = prices.data?.pages.flatMap((page) => page.items) ?? [];
  if (prices.isPending) return <ListSkeleton rows={4} />;
  if (prices.isError && items.length === 0) {
    return <LoadError error={prices.error} onRetry={() => void prices.refetch()} />;
  }
  if (items.length === 0) {
    return onlyWaiting ? (
      <EmptyState title="Nothing to check">
        When a family approves a quote, its prices come here first. Use the ones that look right.
      </EmptyState>
    ) : (
      <EmptyState title="No prices yet">Every price that is added is listed here.</EmptyState>
    );
  }
  return (
    <>
      <ul className="divide-y rounded-xl border bg-card">
        <AnimatePresence initial={false}>
          {items.map((price) => (
            <PriceRow key={price.id} price={price} />
          ))}
        </AnimatePresence>
      </ul>
      {prices.hasNextPage && (
        <Button
          variant="outline"
          className="mt-5"
          disabled={prices.isFetchingNextPage}
          onClick={() => void prices.fetchNextPage()}
        >
          {prices.isFetchingNextPage ? "Loading" : "Show more"}
        </Button>
      )}
    </>
  );
}
