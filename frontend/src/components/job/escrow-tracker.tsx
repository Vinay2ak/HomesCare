"use client";

import { motion } from "framer-motion";
import { Check, LockKeyhole, TriangleAlert } from "lucide-react";
import { formatStamp } from "@/lib/format";
import type { RepairStep } from "@/lib/repair-steps";
import { useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";

const EASE = [0.22, 1, 0.36, 1] as const;

export function EscrowTracker({ steps }: { steps: RepairStep[] }) {
  const t = useText();
  const current = steps.findIndex(({ at }) => at === null);
  return (
    <ol
      aria-label={t("Progress", "कहाँ तक पहुँचा")}
      className="flex rounded-2xl border bg-card px-2 py-5 sm:px-6 sm:py-6"
    >
      {steps.map((step, index) => {
        const isDone = step.at !== null;
        const isProblem = isDone && step.tone === "problem";
        const isProtected = isDone && step.tone === "protected";
        const Icon = isProblem ? TriangleAlert : isProtected ? LockKeyhole : Check;
        const stamp = step.at && formatStamp(step.at);
        return (
          <li
            key={step.label.en}
            aria-current={index === current ? "step" : undefined}
            className="relative flex min-w-0 flex-1 flex-col items-center px-1 text-center"
          >
            {index > 0 && (
              <span
                aria-hidden
                className="absolute top-3.5 right-[calc(50%+1.25rem)] left-[calc(-50%+1.25rem)] h-px bg-input"
              >
                <motion.span
                  initial={false}
                  animate={{ scaleX: isDone ? 1 : 0 }}
                  transition={{ duration: 0.35, ease: EASE }}
                  className="block h-full origin-left bg-foreground"
                />
              </span>
            )}
            <span
              aria-hidden
              className={cn(
                "flex size-7 items-center justify-center rounded-full border transition-colors duration-300",
                isProblem
                  ? "border-crimson bg-crimson text-white"
                  : isProtected
                    ? "border-forest bg-forest text-white"
                    : isDone
                      ? "border-foreground bg-foreground text-background"
                      : index === current
                        ? "border-foreground"
                        : "border-input",
              )}
            >
              {isDone ? (
                <Icon className="size-3.5" />
              ) : (
                index === current && <span className="size-2 rounded-full bg-foreground" />
              )}
            </span>
            <span
              className={cn(
                "mt-2.5 text-xs leading-4 font-medium sm:text-sm sm:leading-5",
                isProblem && "text-crimson",
                isProtected && "text-forest",
                !isDone && index !== current && "font-normal text-muted-foreground",
              )}
            >
              {t(step.label)}
              {!isDone && <span className="sr-only">{t(", not yet", ", अभी नहीं")}</span>}
            </span>
            {stamp && step.at && (
              <time
                dateTime={step.at}
                className="figure mt-1 text-[11px] leading-4 text-muted-foreground sm:text-xs"
              >
                {stamp.day}
                <span className="block sm:ml-1.5 sm:inline">{stamp.time}</span>
              </time>
            )}
          </li>
        );
      })}
    </ol>
  );
}
