"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FormError } from "@/components/form";
import { QuoteLinesCard } from "@/components/quotes/quote-evidence";
import { VerdictLabel } from "@/components/quotes/quote-row";
import { ReviewForm } from "@/components/reviews/review-form";
import { Button } from "@/components/ui/button";
import { core } from "@/lib/api-client";
import { reviewQuery } from "@/lib/queries";
import type { ReviewDetail } from "@/types/api";

/** The right-hand side of a review: start it, judge it, or read what was decided. */
export function ReviewPanel({ review }: { review: ReviewDetail }) {
  if (review.verdict) return <GivenVerdict review={review} />;
  if (review.status === "IN_REVIEW" && review.is_mine) return <ReviewForm review={review} />;
  return (
    <div className="grid gap-5">
      <Claim review={review} />
      <QuoteLinesCard lines={review.lines} />
    </div>
  );
}

function Claim({ review }: { review: ReviewDetail }) {
  const queryClient = useQueryClient();
  const isTaken = review.status === "IN_REVIEW";
  const claim = useMutation({
    mutationFn: () =>
      core.post("/reviews/{quote_id}/claim", {
        path: { quote_id: review.id },
        body: { take_over: isTaken },
      }),
    onSuccess: (claimed) => queryClient.setQueryData(reviewQuery(review.id).queryKey, claimed),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["reviews"] }),
  });
  return (
    <section className="grid gap-4 rounded-2xl border bg-card p-5 sm:p-6">
      <p className="text-[15px] leading-6">
        {isTaken
          ? `${review.reviewer_name ?? "Another reviewer"} is checking this quote. Take over only if they can't finish it.`
          : "Once you start, the family sees that their quote is being checked, and other reviewers leave it to you."}
      </p>
      <FormError error={claim.error} />
      <Button
        size="lg"
        variant={isTaken ? "outline" : "default"}
        aria-disabled={claim.isPending}
        onClick={() => !claim.isPending && claim.mutate()}
      >
        {claim.isPending ? "Opening…" : isTaken ? "Take over" : "Start checking"}
      </Button>
    </section>
  );
}

function GivenVerdict({ review }: { review: ReviewDetail }) {
  const { verdict, result } = review;
  if (!verdict || !result) return null;
  const rows = [
    ["Reason", verdict.reason],
    ["Question for the technician", verdict.ask],
    ["Note for reviewers", verdict.note],
    ["Decided by", review.reviewer_name],
  ].filter(([, value]) => value);
  return (
    <div className="grid gap-5">
      <section className="rounded-2xl border bg-card p-5 sm:p-6">
        <h2 className="text-lg">Verdict sent</h2>
        <p className="mt-1 text-[15px] leading-6">
          <VerdictLabel verdict={result} />
        </p>
        <dl className="mt-4 grid gap-3.5 text-[15px] leading-6">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="whitespace-pre-line wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <QuoteLinesCard lines={review.lines} />
    </div>
  );
}
