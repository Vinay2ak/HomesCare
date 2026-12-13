import type { Language } from "@/lib/language";
import { cn } from "@/lib/utils";

interface HealthRingProps {
  score: number;
  size?: "sm" | "lg";
  /** `state` turns terracotta below 80. `forest` is for the passport's headline ring. */
  tone?: "state" | "forest";
  language?: Language;
}

/** A home's health score from 0 to 100. */
export function HealthRing({
  score,
  size = "sm",
  tone = "state",
  language = "en",
}: HealthRingProps) {
  const large = size === "lg";
  const stroke = large ? 2 : 5;
  const radius = 32 - stroke / 2;
  const length = 2 * Math.PI * radius;
  return (
    <div
      role="img"
      aria-label={
        language === "hi" ? `घर की सेहत 100 में से ${score}` : `Home health ${score} out of 100`
      }
      className={cn("relative shrink-0", large ? "size-40" : "size-16")}
    >
      <svg viewBox="0 0 64 64" fill="none" strokeWidth={stroke} className="size-full -rotate-90">
        <circle cx={32} cy={32} r={radius} className="stroke-secondary" />
        <circle
          cx={32}
          cy={32}
          r={radius}
          strokeLinecap="round"
          strokeDasharray={`${(score / 100) * length} ${length}`}
          className={cn(
            score === 0 && "hidden",
            tone === "forest" || score >= 80 ? "stroke-forest" : "stroke-terracotta",
          )}
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={cn("figure font-medium", large ? "text-[44px] leading-none" : "text-lg")}>
          {score}
        </span>
        {large && <span className="mt-1.5 text-xs text-muted-foreground">out of 100</span>}
      </span>
    </div>
  );
}
