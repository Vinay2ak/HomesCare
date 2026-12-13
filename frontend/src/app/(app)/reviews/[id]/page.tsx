"use client";

import { useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { useParams } from "next/navigation";
import { BackLink, EmptyState, LoadError } from "@/components/page";
import { Due } from "@/components/reviews/due";
import { ReviewFiles } from "@/components/reviews/review-files";
import { ReviewPanel } from "@/components/reviews/review-panel";
import { Skeleton } from "@/components/ui/skeleton";
import { isMissing } from "@/lib/api-client";
import { reviewQuery } from "@/lib/queries";
import { acName } from "@/lib/quote-items";
import { FLAG_TEXT } from "@/lib/verdicts";
import type { ReviewDetail } from "@/types/api";

export default function ReviewPage() {
  const { id } = useParams<{ id: string }>();
  const review = useQuery(reviewQuery(id));
  return (
    <>
      <BackLink href="/reviews">Reviews</BackLink>
      {isMissing(review.error) ? (
        <EmptyState title="We can't find this quote">
          The link may be incomplete, or the quote has not been sent yet.
        </EmptyState>
      ) : review.data ? (
        <ReviewRecord review={review.data} />
      ) : review.error ? (
        <LoadError error={review.error} onRetry={() => void review.refetch()} />
      ) : (
        <div role="status" className="grid items-start gap-5 lg:grid-cols-2">
          <span className="sr-only">Loading</span>
          <Skeleton className="h-96 rounded-2xl" />
          <Skeleton className="h-80 rounded-2xl" />
        </div>
      )}
    </>
  );
}

function ReviewRecord({ review }: { review: ReviewDetail }) {
  return (
    <>
      <h1 className="text-[28px] leading-9 wrap-anywhere md:text-[32px] md:leading-10">
        {acName(review.asset)}
      </h1>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[15px] text-muted-foreground">
        {!review.verdict && <Due at={review.review_due_at} />}
        <span>{review.city}</span>
        {review.asset.is_inverter !== null && (
          <span>{review.asset.is_inverter ? "Inverter" : "Not an inverter"}</span>
        )}
        {review.purchase_year && <span>Bought {review.purchase_year}</span>}
      </p>
      <div className="mt-6 grid items-start gap-5 lg:grid-cols-2">
        {/* Stays in view while the items are judged beside it. */}
        <div className="grid min-w-0 gap-5 lg:sticky lg:top-21">
          {(review.flags.length > 0 || review.asked) && <KnowBefore review={review} />}
          <ReviewFiles review={review} />
        </div>
        <div className="min-w-0">
          <ReviewPanel review={review} />
        </div>
      </div>
    </>
  );
}

function KnowBefore({ review }: { review: ReviewDetail }) {
  return (
    <section
      aria-label="Know before you judge"
      className="rounded-2xl border border-terracotta/30 bg-terracotta-soft px-5 py-4 text-[15px] leading-6"
    >
      <ul className="grid gap-1.5">
        {review.flags.map((flag) => (
          <li key={flag} className="flex gap-2.5">
            <TriangleAlert className="mt-1 size-4 shrink-0 text-terracotta" />
            {FLAG_TEXT[flag]}
          </li>
        ))}
      </ul>
      {review.asked && (
        <p className="not-first:mt-2">
          This is a new quote. The family had asked: “{review.asked}”
        </p>
      )}
    </section>
  );
}
