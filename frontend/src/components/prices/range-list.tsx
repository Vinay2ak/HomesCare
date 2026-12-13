"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { SelectField } from "@/components/form";
import { EmptyState, ListSkeleton, LoadError } from "@/components/page";
import { FewPrices } from "@/components/prices/few-prices";
import { formatPaise } from "@/lib/format";
import { PRICED_ITEMS } from "@/lib/price-file";
import { priceBookQuery } from "@/lib/queries";
import { QUOTE_ITEMS } from "@/lib/quote-items";
import { formatRange } from "@/lib/verdicts";
import type { PriceRange } from "@/types/api";

/** What every item usually costs in one place. */
export function RangeList() {
  const [city, setCity] = useState<string | null>(null);
  const book = useQuery(priceBookQuery(city));
  if (book.isPending) return <ListSkeleton rows={4} />;
  if (book.isError) return <LoadError error={book.error} onRetry={() => void book.refetch()} />;

  const { ranges, cities } = book.data;
  if (ranges.length === 0) {
    return (
      <EmptyState title="The price book is empty">
        HomeCare comes without any prices. Add real ones from bills and quotes: one at a time, or
        many from a file. Reviewers then see a fair range beside every quote.
      </EmptyState>
    );
  }
  const missing = PRICED_ITEMS.filter((item) => !ranges.some((range) => range.item === item));
  return (
    <>
      <SelectField
        label="Place"
        className="mb-5 max-w-xs"
        value={city ?? ""}
        onChange={(event) => setCity(event.target.value || null)}
      >
        <option value="">All of India</option>
        {cities.map(({ city: name, count }) => (
          <option key={name} value={name}>
            {name} ({count})
          </option>
        ))}
      </SelectField>
      <ul
        aria-busy={book.isPlaceholderData}
        className="divide-y rounded-xl border bg-card transition-opacity aria-busy:opacity-60"
      >
        {ranges.map((range) => (
          <RangeRow key={range.item} range={range} />
        ))}
      </ul>
      <p className="mt-4 max-w-2xl text-sm leading-6 text-muted-foreground">
        The fair range is the middle half of the prices. Reviewers are told that a quote is
        overpriced when it is more than a quarter above the top.
        {missing.length > 0 &&
          ` No prices yet for: ${missing.map((item) => QUOTE_ITEMS.en[item]).join("; ")}.`}
      </p>
    </>
  );
}

function RangeRow({ range }: { range: PriceRange }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-4 md:px-6">
      <div className="min-w-0">
        <h2 className="font-sans text-[15px] font-medium tracking-normal">
          {QUOTE_ITEMS.en[range.item]}
        </h2>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span>
            {range.count === 1 ? "1 price" : `${range.count} prices`} in {range.place}
          </span>
          {range.is_low_data && <FewPrices />}
        </p>
      </div>
      <div className="sm:text-right">
        <p className="figure text-lg whitespace-nowrap">{formatRange(range)}</p>
        {range.count > 1 && (
          <p className="mt-0.5 text-sm text-muted-foreground">
            In the middle <span className="figure">{formatPaise(range.median_paise)}</span>
          </p>
        )}
      </div>
    </li>
  );
}
