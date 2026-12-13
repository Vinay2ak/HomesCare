"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FeeNote } from "@/components/fees/fee-note";
import { FormError } from "@/components/form";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui/button";
import { core } from "@/lib/api-client";
import { formatDate, formatPaise } from "@/lib/format";
import { quoteQuery } from "@/lib/queries";
import { acName } from "@/lib/quote-items";
import { reviewerText } from "@/lib/reviewer-hindi";
import { type Translate, useText } from "@/lib/use-language";
import { totalOf } from "@/lib/verdicts";
import type { QuoteCheckDetail, QuoteDecision } from "@/types/api";

interface Choice {
  button: string;
  title: string;
  text: string;
  confirm: string;
  busy: string;
}

function choicesFor(quote: QuoteCheckDetail, t: Translate): Record<QuoteDecision, Choice> {
  const total = formatPaise(totalOf(quote.lines));
  return {
    APPROVE: {
      button:
        quote.result === "FAIR"
          ? t("Approve the quote", "कोटेशन मंज़ूर करें")
          : t("Approve anyway", "फिर भी मंज़ूर करें"),
      title: t(`Approve ${total}?`, `${total} मंज़ूर करें?`),
      text: t(
        "You then pay the technician directly, once the work is done. HomeCare never holds that money.",
        "फिर काम पूरा होने पर आप सीधे टेक्नीशियन को पैसे देंगे। HomeCare वह पैसा कभी नहीं रखता।",
      ),
      confirm: t(`Approve ${total}`, `${total} मंज़ूर करें`),
      busy: t("Approving…", "मंज़ूर हो रहा है…"),
    },
    REVISE: {
      button: t("Ask for a new quote", "नया कोटेशन माँगें"),
      title: t("Ask for a new quote?", "नया कोटेशन माँगें?"),
      text: quote.verdict?.ask
        ? t(
            `You get a new link for the technician. It shows them this question: “${quote.verdict.ask}”`,
            `आपको टेक्नीशियन के लिए नया लिंक मिलेगा। उसमें यह सवाल दिखेगा: “${reviewerText(quote.verdict.ask, "hi")}”`,
          )
        : t("You get a new link for the technician.", "आपको टेक्नीशियन के लिए नया लिंक मिलेगा।"),
      confirm: t("Get the new link", "नया लिंक लें"),
      busy: t("Making the link…", "लिंक बन रहा है…"),
    },
    REJECT: {
      button: t("Reject it", "मना करें"),
      title: t("Reject this quote?", "इस कोटेशन को मना करें?"),
      text: t(
        "This ends the check, and you pay nothing. Tell the technician not to start the work.",
        "चेक यहीं ख़त्म हो जाएगा और आपको कुछ नहीं देना है। टेक्नीशियन से कहें कि काम शुरू न करे।",
      ),
      confirm: t("Reject the quote", "कोटेशन मना करें"),
      busy: t("Rejecting…", "मना हो रहा है…"),
    },
  };
}

/** The family's answer to a verdict. It is final, so each choice is confirmed. */
export function Decision({ quote }: { quote: QuoteCheckDetail }) {
  const t = useText();
  const [chosen, setChosen] = useState<QuoteDecision | null>(null);
  const choices = choicesFor(quote, t);
  const [first, second]: QuoteDecision[] =
    quote.result === "FAIR" ? ["APPROVE", "REVISE"] : ["REVISE", "APPROVE"];
  return (
    <>
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <Button
          size="lg"
          variant={first === "APPROVE" ? "forest" : "default"}
          onClick={() => setChosen(first)}
        >
          {choices[first].button}
        </Button>
        <Button size="lg" variant="outline" onClick={() => setChosen(second)}>
          {choices[second].button}
        </Button>
        <Button
          size="lg"
          variant="ghost"
          className="text-muted-foreground"
          onClick={() => setChosen("REJECT")}
        >
          {choices.REJECT.button}
        </Button>
      </div>
      <Modal
        open={chosen !== null}
        onOpenChange={(isOpen) => !isOpen && setChosen(null)}
        title={chosen ? choices[chosen].title : ""}
        description={chosen ? choices[chosen].text : undefined}
      >
        {chosen && (
          <Confirm
            quoteId={quote.id}
            homeId={quote.home_id}
            decision={chosen}
            choice={choices[chosen]}
            onDone={() => setChosen(null)}
          />
        )}
      </Modal>
    </>
  );
}

interface ConfirmProps {
  quoteId: string;
  homeId: string;
  decision: QuoteDecision;
  choice: Choice;
  onDone: () => void;
}

function Confirm({ quoteId, homeId, decision, choice, onDone }: ConfirmProps) {
  const t = useText();
  const router = useRouter();
  const queryClient = useQueryClient();
  const decide = useMutation({
    mutationFn: () =>
      core.post("/quote-checks/{quote_id}/decision", {
        path: { quote_id: quoteId },
        body: { decision },
      }),
    onSuccess: (answered) => {
      queryClient.setQueryData(quoteQuery(quoteId).queryKey, answered);
      onDone();
      if (answered.next_version_id) router.push(`/quotes/${answered.next_version_id}`);
    },
    // Also after an error: if only the answer was lost, the page now shows the decision.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["quotes"] }),
  });
  const isBusy = decide.isPending || decide.isSuccess;
  return (
    <div className="grid gap-3">
      {decision === "APPROVE" && <FeeNote homeId={homeId} isApproving />}
      <FormError error={decide.error} />
      <Button
        size="lg"
        variant={decision === "APPROVE" ? "forest" : "default"}
        aria-disabled={isBusy}
        onClick={() => !isBusy && decide.mutate()}
      >
        {isBusy ? choice.busy : choice.confirm}
      </Button>
      <Button size="lg" variant="outline" onClick={onDone}>
        {t("Go back", "वापस")}
      </Button>
    </div>
  );
}

/** After the decision: what was chosen, and what to do next. */
export function DecisionMade({ quote }: { quote: QuoteCheckDetail }) {
  const t = useText();
  const day = quote.decided_at ? formatDate(quote.decided_at) : "";
  if (quote.status === "REVISION_REQUESTED") {
    return (
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <p className="text-[15px] leading-6">
          {t(`You asked for a new quote on ${day}.`, `आपने ${day} को नया कोटेशन माँगा।`)}
        </p>
        {quote.next_version_id && (
          <Button asChild>
            <Link href={`/quotes/${quote.next_version_id}`}>
              {t("Open the new quote", "नया कोटेशन खोलें")}
            </Link>
          </Button>
        )}
      </div>
    );
  }
  if (quote.status === "REJECTED") {
    return (
      <p className="text-[15px] leading-6">
        {t(
          `You rejected this quote on ${day}. Tell the technician not to start the work.`,
          `आपने ${day} को यह कोटेशन मना किया। टेक्नीशियन से कहें कि काम शुरू न करे।`,
        )}
      </p>
    );
  }
  const total = formatPaise(totalOf(quote.lines));
  const message = t(
    `Your quote for the ${acName(quote.asset)} is approved: ${total}. Please go ahead with the work as quoted.`,
    `${acName(quote.asset, "hi")} का आपका कोटेशन मंज़ूर है: ${total}। कृपया कोटेशन के अनुसार काम करें।`,
  );
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <p className="text-[15px] leading-6">
        {t(`You approved ${total} on ${day}.`, `आपने ${day} को ${total} मंज़ूर किए।`)}
      </p>
      {quote.status !== "CLOSED" && (
        <Button asChild variant="outline">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noreferrer"
          >
            <MessageCircle />
            {t("Tell the technician", "टेक्नीशियन को बताएँ")}
          </a>
        </Button>
      )}
    </div>
  );
}
