import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface StepProps {
  number: number;
  title: string;
  hint: string;
  isDone: boolean;
  isLast?: boolean;
  text: { done: string };
  children: React.ReactNode;
}

/** One numbered step of a page that opens by link. */
export function Step({ number, title, hint, isDone, isLast, text, children }: StepProps) {
  return (
    <li className={cn("relative pl-12", !isLast && "pb-9")}>
      {!isLast && (
        <span
          aria-hidden
          className={cn(
            "absolute top-11 bottom-2 left-[17.5px] w-px",
            isDone ? "bg-forest" : "bg-input",
          )}
        />
      )}
      <span
        className={cn(
          "absolute top-0 left-0 flex size-9 items-center justify-center rounded-full border text-lg font-semibold transition-colors duration-200",
          isDone ? "border-forest bg-forest text-white" : "border-foreground bg-card",
        )}
      >
        {isDone ? (
          <Check aria-label={text.done} className="size-5 [stroke-width:2.5]" />
        ) : (
          <span className="figure">{number}</span>
        )}
      </span>
      <h2 className="pt-1 text-xl leading-7">{title}</h2>
      <p className="mt-0.5 text-base">{hint}</p>
      <div className="mt-4 grid gap-3">{children}</div>
    </li>
  );
}
