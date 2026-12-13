"use client";

import { motion } from "framer-motion";
import { FewPrices } from "@/components/prices/few-prices";
import { formatDate, formatPaise } from "@/lib/format";
import { cn } from "@/lib/utils";
import { formatRange, isOverpriced } from "@/lib/verdicts";
import type { PriceRange } from "@/types/api";

interface UsualPriceProps {
  usual: PriceRange | undefined;
  amountPaise: number;
}

/** Where the quoted amount falls beside the real prices in the price book. */
export function UsualPrice({ usual, amountPaise }: UsualPriceProps) {
  if (!usual) {
    return (
      <p className="mb-4 text-sm text-muted-foreground">
        The price book has no price for this item yet.
      </p>
    );
  }
  const { low_paise, median_paise, high_paise, count, place, latest_on } = usual;
  const end = Math.max(amountPaise, high_paise * 1.25) * 1.06;
  const at = (paise: number) => `${(paise / end) * 100}%`;
  const isOver = isOverpriced(amountPaise, usual);
  const above = amountPaise - high_paise;
  return (
    <div className="mb-4">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px]">
        <span>
          {count === 1 ? "The only price so far" : "Fair range"}{" "}
          <span className="figure whitespace-nowrap">{formatRange(usual)}</span>
        </span>
        {usual.is_low_data && <FewPrices />}
      </p>
      <div aria-hidden className="relative mt-3 mb-2.5 h-2 rounded-full bg-secondary">
        <span
          className="absolute inset-y-0 min-w-1 rounded-full bg-forest/35"
          style={{ left: at(low_paise), width: at(high_paise - low_paise) }}
        />
        <span
          className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 bg-forest"
          style={{ left: at(median_paise) }}
        />
        {amountPaise > 0 && (
          <motion.span
            initial={false}
            animate={{ left: at(amountPaise) }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            className={cn(
              "absolute -top-1 size-4 -translate-x-1/2 rounded-full border-[3px] border-card",
              isOver ? "bg-crimson" : "bg-foreground",
            )}
          />
        )}
      </div>
      <p className="text-sm leading-5 text-muted-foreground">
        From {count === 1 ? "1 price" : `${count} prices`} in {place}, latest{" "}
        {formatDate(latest_on)}.
        {above > 0 && (
          <>
            {" "}
            <span className={isOver ? "text-crimson" : "text-foreground"}>
              This quote is <span className="figure">{formatPaise(above)}</span> above it.
            </span>
          </>
        )}
      </p>
    </div>
  );
}
