"use client";

import { formatStamp } from "@/lib/format";
import { useNow } from "@/lib/time-left";
import { cn } from "@/lib/utils";

const MINUTE = 60_000;
const SOON = 10;

/** How long a reviewer still has, or how late the verdict is. */
export function Due({ at }: { at: string }) {
  const minutes = Math.ceil((Date.parse(at) - useNow()) / MINUTE);
  const stamp = formatStamp(at);
  const moment = `${stamp.day}, ${stamp.time}`;
  const label =
    minutes > 60
      ? `Due ${moment}`
      : minutes > 0
        ? `${minutes} min left`
        : minutes > -60
          ? `${-minutes} min late`
          : `Late since ${moment}`;
  return (
    <span
      className={cn(
        "figure whitespace-nowrap",
        minutes <= 0 ? "text-crimson" : minutes <= SOON ? "text-terracotta" : "text-foreground",
      )}
    >
      {label}
    </span>
  );
}
