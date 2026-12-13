"use client";

import { motion } from "framer-motion";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { Metrics } from "@/types/api";

type Days = Metrics["paid_per_day"];
interface Bar {
  from: string;
  to: string;
  count: number;
}

const WEEK = 7;
const shortDay = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const nameOf = ({ from, to }: Bar) => {
  const [first, last] = [from, to].map((day) => shortDay.format(new Date(day)));
  return from === to ? first : `${first} to ${last}`;
};

/** One bar per day, or per week when there would be too many. The last week ends today. */
function toBars(days: Days): Bar[] {
  const size = days.length > 31 ? WEEK : 1;
  const bars: Bar[] = [];
  for (let end = days.length; end > 0; end -= size) {
    const part = days.slice(Math.max(end - size, 0), end);
    bars.unshift({
      from: part[0].day,
      to: part[part.length - 1].day,
      count: part.reduce((sum, { count }) => sum + count, 0),
    });
  }
  return bars;
}

/** The top of the scale and its middle, always whole checks. */
const topOf = (most: number) => {
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((size) => size * 2 >= most);
  return (step ?? Math.ceil(most / 2)) * 2;
};

export function PaidChart({ days }: { days: Days }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [isTable, setIsTable] = useState(false);
  const bars = toBars(days);
  const top = topOf(Math.max(...bars.map(({ count }) => count)));
  const unit = bars[0].from === bars[0].to && bars.length === days.length ? "day" : "week";
  const open = openIndex === null ? undefined : bars[openIndex];
  return (
    <section aria-labelledby="paid" className="rounded-2xl border bg-card p-5 sm:p-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="paid" className="text-lg">
          Paid checks per {unit}
        </h2>
        <button
          type="button"
          onClick={() => setIsTable(!isTable)}
          className="shrink-0 rounded-md text-sm font-medium underline-offset-4 hover:underline"
        >
          {isTable ? "Show the chart" : "Show as a table"}
        </button>
      </div>
      {isTable ? (
        <table className="mt-4 w-full max-w-sm text-[15px]">
          <thead className="text-left text-sm text-muted-foreground">
            <tr className="border-b">
              <th className="py-2 font-normal">{unit === "day" ? "Day" : "Week"}</th>
              <th className="py-2 text-right font-normal">Paid checks</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {bars.toReversed().map((bar) => (
              <tr key={bar.from}>
                <td className="py-2">{nameOf(bar)}</td>
                <td className="figure py-2 text-right">{bar.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="mt-6 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
          <div
            aria-hidden
            className="figure flex h-44 flex-col justify-between text-right text-xs leading-none text-muted-foreground"
          >
            {[top, top / 2, 0].map((tick) => (
              <span key={tick}>{tick}</span>
            ))}
          </div>
          <div className="relative h-44 py-1.5" onPointerLeave={() => setOpenIndex(null)}>
            <div aria-hidden className="absolute inset-x-0 inset-y-1.5">
              {["top-0", "top-1/2", "top-full"].map((place) => (
                <span key={place} className={cn("absolute inset-x-0 h-px bg-border", place)} />
              ))}
            </div>
            <ul className="relative flex h-full">
              {bars.map((bar, index) => (
                <li key={bar.from} className="h-full min-w-0 flex-1">
                  {/* The whole column answers, because most bars are thin or empty. */}
                  <button
                    type="button"
                    aria-label={`${nameOf(bar)}: ${bar.count}`}
                    onPointerEnter={() => setOpenIndex(index)}
                    onFocus={() => setOpenIndex(index)}
                    onBlur={() => setOpenIndex(null)}
                    className="flex h-full w-full items-end justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <motion.span
                      initial={{ scaleY: 0 }}
                      animate={{ scaleY: 1 }}
                      transition={{ duration: 0.4, delay: index * 0.012, ease: "easeOut" }}
                      style={{ height: `${(bar.count / top) * 100}%` }}
                      className={cn(
                        "w-[70%] max-w-6 origin-bottom rounded-t bg-forest transition-opacity",
                        openIndex !== null && openIndex !== index && "opacity-50",
                      )}
                    />
                  </button>
                </li>
              ))}
            </ul>
            {open && openIndex !== null && (
              <div
                aria-hidden
                style={{ left: `${((openIndex + 0.5) / bars.length) * 100}%` }}
                className={cn(
                  "pointer-events-none absolute -top-3 z-10 rounded-lg bg-foreground px-3 py-2 text-sm whitespace-nowrap text-background",
                  openIndex < bars.length / 2 ? "-ml-4" : "ml-4 -translate-x-full",
                )}
              >
                <span className="figure font-medium">{open.count}</span>{" "}
                <span className="opacity-80">paid, {nameOf(open)}</span>
              </div>
            )}
          </div>
          <div
            aria-hidden
            className="col-start-2 mt-2 flex justify-between text-xs text-muted-foreground"
          >
            <span>{nameOf(bars[0])}</span>
            <span>{unit === "day" ? "Today" : "This week"}</span>
          </div>
        </div>
      )}
    </section>
  );
}
