import { AirVent, ChevronRight } from "lucide-react";
import Link from "next/link";
import { VerdictLabel } from "@/components/quotes/quote-row";
import { Due } from "@/components/reviews/due";
import { formatDate } from "@/lib/format";
import { acName } from "@/lib/quote-items";
import type { Review } from "@/types/api";

export function ReviewRow({ review }: { review: Review }) {
  const starter = review.is_mine ? "You" : (review.reviewer_name ?? "Someone");
  return (
    <li>
      <Link
        href={`/reviews/${review.id}`}
        className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-secondary/60 md:px-6"
      >
        <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-secondary">
          <AirVent className="size-[22px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-sans text-[15px] font-medium tracking-normal wrap-anywhere">
            {acName(review.asset)}
          </h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            {review.result ? (
              <VerdictLabel verdict={review.result} />
            ) : (
              <Due at={review.review_due_at} />
            )}
            <span>{review.city}</span>
            {review.result && <span>{formatDate(review.sent_at)}</span>}
            {review.status === "IN_REVIEW" && <span>{starter} started</span>}
          </p>
        </div>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  );
}
