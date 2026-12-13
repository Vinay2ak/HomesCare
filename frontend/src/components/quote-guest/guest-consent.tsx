import { HandHelping } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { BackButton } from "@/components/auth/step";
import { ConsentBox } from "@/components/privacy/consent-box";
import { Button } from "@/components/ui/button";
import type { QuoteText } from "@/lib/quote-text";

interface GuestConsentProps {
  text: QuoteText;
  error: string | null;
  isStarting: boolean;
  onAgree: () => void;
  onBack: () => void;
}

/** The parent's own yes, not their child's: nothing is photographed in a home before it. */
export function GuestConsent({ text, error, isStarting, onAgree, onBack }: GuestConsentProps) {
  const [isTicked, setTicked] = useState(false);
  return (
    <section className="pt-4">
      <BackButton onClick={onBack}>{text.back}</BackButton>
      <p className="mb-6 flex items-start gap-3 rounded-xl border border-terracotta/30 bg-terracotta-soft px-4 py-3.5 text-base leading-6 font-medium">
        <HandHelping className="mt-0.5 size-5 shrink-0" />
        {text.consentHandOver}
      </p>
      <h1 className="text-[34px] leading-[1.15] text-balance">{text.consentTitle}</h1>
      <p className="mt-3 text-lg leading-7">{text.consentText}</p>
      <ul className="mt-5 grid list-disc gap-2.5 border-t pt-5 pl-5 text-lg leading-7 marker:text-muted-foreground">
        {text.consentPoints.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      <form
        className="mt-6 grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isStarting) onAgree();
        }}
      >
        <ConsentBox checked={isTicked} onChange={setTicked}>
          <span className="text-lg leading-7">{text.consentBox}</span>
        </ConsentBox>
        <p role="alert" className="text-base font-medium text-crimson empty:hidden">
          {error}
        </p>
        <Button type="submit" className="h-14 w-full text-[17px]" aria-disabled={isStarting}>
          {isStarting ? text.starting : text.consentYes}
        </Button>
      </form>
      <Link
        href="/privacy"
        target="_blank"
        className="mt-5 inline-block rounded-md py-1 text-base font-medium underline underline-offset-4"
      >
        {text.fullNotice}
      </Link>
    </section>
  );
}
