import type { QuoteText } from "@/lib/quote-text";
import { cn } from "@/lib/utils";

interface AskedProps {
  question: string;
  text: QuoteText;
  className?: string;
}

/** What the family wants answered by this new quote. */
export function Asked({ question, text, className }: AskedProps) {
  return (
    <div
      className={cn(
        "rounded-xl border border-terracotta/30 bg-terracotta-soft px-4 py-3.5",
        className,
      )}
    >
      <p className="text-base">{text.asked}</p>
      <p className="mt-0.5 text-lg leading-7 font-medium wrap-anywhere">{question}</p>
    </div>
  );
}
