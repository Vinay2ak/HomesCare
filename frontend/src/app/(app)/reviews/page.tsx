"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { EmptyState, ListSkeleton, LoadError, PageHeading } from "@/components/page";
import { ReviewRow } from "@/components/reviews/review-row";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { reviewsQuery } from "@/lib/queries";

const VIEWS = [
  { value: false, label: "Waiting" },
  { value: true, label: "Finished" },
];

export default function ReviewsPage() {
  const [done, setDone] = useState(false);
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-4">
        <PageHeading title="Reviews" />
        <Segmented label="Which quotes" options={VIEWS} value={done} onChange={setDone} />
      </div>
      <ReviewList key={String(done)} done={done} />
    </>
  );
}

function ReviewList({ done }: { done: boolean }) {
  const reviews = useInfiniteQuery(reviewsQuery(done));
  const items = reviews.data?.pages.flatMap((page) => page.items) ?? [];
  if (reviews.isPending) return <ListSkeleton rows={4} />;
  if (reviews.isError && items.length === 0) {
    return <LoadError error={reviews.error} onRetry={() => void reviews.refetch()} />;
  }
  if (items.length === 0) {
    return done ? (
      <EmptyState title="No verdicts yet">Every finished quote is listed here.</EmptyState>
    ) : (
      <EmptyState title="Nothing is waiting">
        New quotes appear here by themselves. The one that is due first is at the top.
      </EmptyState>
    );
  }
  return (
    <>
      <ul className="divide-y rounded-xl border bg-card [&>li:first-child>a]:rounded-t-xl [&>li:last-child>a]:rounded-b-xl">
        {items.map((review) => (
          <ReviewRow key={review.id} review={review} />
        ))}
      </ul>
      {reviews.hasNextPage && (
        <Button
          variant="outline"
          className="mt-5"
          disabled={reviews.isFetchingNextPage}
          onClick={() => void reviews.fetchNextPage()}
        >
          {reviews.isFetchingNextPage ? "Loading" : "Show more"}
        </Button>
      )}
    </>
  );
}
