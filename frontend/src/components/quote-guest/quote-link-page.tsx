"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { GuestConsent } from "@/components/quote-guest/guest-consent";
import { QuoteForm } from "@/components/quote-guest/quote-form";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { LinkShell } from "@/components/worker/link-shell";
import { Notice } from "@/components/worker/worker-page";
import { ApiError } from "@/lib/api-client";
import type { Language } from "@/lib/language";
import { acName } from "@/lib/quote-items";
import { quoteLinkQuery, startQuoteLink } from "@/lib/quote-link";
import { errorCodeOf, QUOTE_TEXT, quoteErrorText, type QuoteText } from "@/lib/quote-text";
import type { QuoteAppliance } from "@/types/api";

/** What a technician or parent opens from the family's message. No account, no app. */
export function QuoteLinkPage({ token }: { token: string }) {
  return (
    <LinkShell>
      {(language) => <QuoteLink token={token} text={QUOTE_TEXT[language]} language={language} />}
    </LinkShell>
  );
}

interface QuoteLinkProps {
  token: string;
  text: QuoteText;
  language: Language;
}

function QuoteLink({ token, text, language }: QuoteLinkProps) {
  const queryClient = useQueryClient();
  const link = useQuery(quoteLinkQuery(token));
  const [isAsking, setAsking] = useState(false);
  const start = useMutation({
    mutationFn: () => startQuoteLink(token, language),
    onSuccess: (opened) => {
      queryClient.setQueryData(quoteLinkQuery(token).queryKey, opened);
      window.scrollTo(0, 0);
    },
  });

  useEffect(() => {
    document.title = text.title;
  }, [text]);

  const errorCode = link.error && errorCodeOf(link.error);
  // A refusal is final. Any other failure must not throw away a half-filled page.
  const isRefused =
    link.error instanceof ApiError && link.error.isClientError && link.error.status !== 429;
  if (errorCode && isRefused) {
    return <Notice title={text.brokenTitle}>{quoteErrorText(errorCode, text)}</Notice>;
  }
  if (!link.data) {
    if (!errorCode) return <LinkSkeleton label={text.loading} />;
    return (
      <Notice title={quoteErrorText(errorCode, text)}>
        <Button
          className="mt-3 h-14 w-full text-[17px]"
          aria-disabled={link.isFetching}
          onClick={() => void link.refetch()}
        >
          {link.isFetching ? text.loading : text.tryAgain}
        </Button>
      </Notice>
    );
  }

  const state = link.data;
  const step =
    state.key === null
      ? isAsking
        ? "consent"
        : "intro"
      : state.quote.status === "LINK_SENT"
        ? "form"
        : "sent";
  return (
    // The same slide as between the two steps of signing in.
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={step}
        initial={{ opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -16 }}
        transition={{ duration: 0.16, ease: "easeOut" }}
      >
        {state.key === null && isAsking ? (
          <GuestConsent
            text={text}
            error={start.error && quoteErrorText(errorCodeOf(start.error), text)}
            isStarting={start.isPending}
            onAgree={() => start.mutate()}
            onBack={() => setAsking(false)}
          />
        ) : state.key === null ? (
          <Intro
            asset={state.asset}
            text={text}
            language={language}
            onStart={() => {
              setAsking(true);
              window.scrollTo(0, 0);
            }}
          />
        ) : step === "form" ? (
          <QuoteForm
            token={token}
            deviceKey={state.key}
            asset={state.asset}
            asked={state.quote.asked}
            text={text}
            language={language}
          />
        ) : (
          <Sent text={text} />
        )}
      </motion.div>
    </AnimatePresence>
  );
}

interface IntroProps {
  asset: QuoteAppliance;
  text: QuoteText;
  language: Language;
  onStart: () => void;
}

function Intro({ asset, text, language, onStart }: IntroProps) {
  return (
    <section className="pt-4">
      <h1 className="text-[34px] leading-[1.15] text-balance">{text.title}</h1>
      <p className="mt-3 text-lg font-medium wrap-anywhere">{acName(asset, language)}</p>
      <p className="mt-6 border-t pt-6 text-lg leading-7">{text.intro}</p>
      <ol className="mt-6 grid grid-cols-3 gap-3">
        {text.introSteps.map((label, index) => (
          <li key={label} className="rounded-xl border bg-card p-3.5">
            <span className="figure flex size-8 items-center justify-center rounded-full border border-foreground text-base font-semibold">
              {index + 1}
            </span>
            <p className="mt-3 text-[15px] leading-5 font-medium">{label}</p>
          </li>
        ))}
      </ol>
      <Button className="mt-6 h-14 w-full text-[17px]" onClick={onStart}>
        {text.start}
      </Button>
      <p className="mt-4 text-[15px] leading-6 text-muted-foreground">{text.privacy}</p>
    </section>
  );
}

function Sent({ text }: { text: QuoteText }) {
  return (
    <section role="status" className="rounded-2xl bg-forest p-6 text-white">
      <motion.span
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 420, damping: 22, delay: 0.12 }}
        className="flex size-14 items-center justify-center rounded-full bg-white text-forest"
      >
        <Check className="size-8 [stroke-width:2.5]" />
      </motion.span>
      <h1 className="mt-5 text-[28px] leading-9">{text.sentTitle}</h1>
      <p className="mt-2 text-lg leading-7">{text.sentText}</p>
    </section>
  );
}

function LinkSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className="grid gap-5 pt-4">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-20 rounded-xl" />
      <Skeleton className="h-28 rounded-xl" />
      <Skeleton className="h-14 rounded-xl" />
    </div>
  );
}
