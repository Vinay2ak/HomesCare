"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { FormError, TextAreaField } from "@/components/form";
import { Modal } from "@/components/modal";
import { VerdictLabel } from "@/components/quotes/quote-row";
import { ReviewItems } from "@/components/reviews/review-items";
import { Sentences } from "@/components/reviews/sentences";
import { Button } from "@/components/ui/button";
import { core } from "@/lib/api-client";
import { reviewQuery } from "@/lib/queries";
import {
  addSentence,
  overallOf,
  rangeProblem,
  readDraft,
  type ReviewDraft,
  saveDraft,
  toVerdict,
  withFreshSummary,
} from "@/lib/review-draft";
import { QUESTIONS, QUOTE_REASONS, VERDICTS } from "@/lib/verdicts";
import type { ReviewDetail } from "@/types/api";

export function ReviewForm({ review }: { review: ReviewDetail }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => readDraft(review));
  const [problem, setProblem] = useState<string | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const overall = overallOf(draft, review.lines);

  function change(part: Partial<ReviewDraft>) {
    const next = withFreshSummary({ ...draft, ...part }, review.lines);
    setDraft(next);
    setProblem(null);
    saveDraft(review.id, next);
  }

  const send = useMutation({
    mutationFn: () =>
      core.post("/reviews/{quote_id}/verdict", {
        path: { quote_id: review.id },
        body: toVerdict(draft, review.lines),
      }),
    onSuccess: (judged) => {
      saveDraft(review.id, null);
      queryClient.setQueryData(reviewQuery(review.id).queryKey, judged);
      toast.success("Verdict sent to the family");
      window.scrollTo(0, 0);
    },
    onError: () => setIsConfirming(false),
    // Also after an error: another reviewer may have taken over.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["reviews"] }),
  });
  const isBusy = send.isPending || send.isSuccess;

  function submit(event: FormEvent) {
    event.preventDefault();
    const hasBadRange =
      review.lines.some((line) => rangeProblem(draft.lines[line.id], line.amount_paise)) ||
      draft.added.some((row) => rangeProblem(row, Number(row.amount) * 100));
    if (hasBadRange) {
      setProblem("First correct the fair range that is marked above.");
      return;
    }
    send.reset();
    setIsConfirming(true);
  }

  return (
    <form onSubmit={submit}>
      <ReviewItems review={review} draft={draft} onChange={change} />
      <section className="mt-4 rounded-2xl border bg-card p-5">
        <h2 className="text-lg">For the family</h2>
        <p className="mt-1 text-[15px] leading-6 text-muted-foreground">
          {overall ? (
            <VerdictLabel verdict={overall} />
          ) : (
            "Judge every item. The verdict on the whole quote follows from them."
          )}
        </p>
        <div className="mt-4 grid gap-4">
          <div>
            <TextAreaField
              label="Why, in plain words"
              rows={3}
              maxLength={600}
              value={draft.reason}
              onChange={(event) => change({ reason: event.target.value })}
            />
            {overall && (
              <Sentences
                sentences={QUOTE_REASONS[overall]}
                text={draft.reason}
                onAdd={(sentence) => change({ reason: addSentence(draft.reason, sentence) })}
              />
            )}
          </div>
          {overall !== "FAIR" && (
            <div>
              <TextAreaField
                label="What to ask the technician"
                rows={2}
                maxLength={300}
                value={draft.ask}
                onChange={(event) => change({ ask: event.target.value })}
              />
              {overall && (
                <Sentences
                  sentences={QUESTIONS[overall]}
                  text={draft.ask}
                  onAdd={(sentence) => change({ ask: addSentence(draft.ask, sentence) })}
                />
              )}
            </div>
          )}
          <TextAreaField
            label="Note for other reviewers"
            optional
            rows={2}
            maxLength={1000}
            value={draft.note}
            onChange={(event) => change({ note: event.target.value })}
          />
          <p role="alert" className="text-sm text-crimson empty:hidden">
            {problem}
          </p>
          <FormError error={send.error} />
          <Button type="submit" size="lg">
            Send the verdict
          </Button>
        </div>
      </section>
      <Modal
        open={isConfirming}
        onOpenChange={(open) => !isBusy && setIsConfirming(open)}
        title={overall ? `Send “${VERDICTS[overall].label}”?` : ""}
        description="The family sees it at once. It can't be changed afterwards."
      >
        <div className="grid gap-3">
          <Button
            type="button"
            size="lg"
            aria-disabled={isBusy}
            onClick={() => !isBusy && send.mutate()}
          >
            {isBusy ? "Sending…" : "Send to the family"}
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            onClick={() => !isBusy && setIsConfirming(false)}
          >
            Go back
          </Button>
        </div>
      </Modal>
    </form>
  );
}
