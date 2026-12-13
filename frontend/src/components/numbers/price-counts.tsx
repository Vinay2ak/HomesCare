import Link from "next/link";
import { QUOTE_ITEMS } from "@/lib/quote-items";
import type { Metrics } from "@/types/api";

/** How many real prices each city has, and for which items. */
export function PriceCounts({ counts }: { counts: Metrics["price_counts"] }) {
  const cities = [...new Set(counts.map(({ city }) => city))]
    .map((city) => {
      const items = counts
        .filter((price) => price.city === city)
        .toSorted((a, b) => b.count - a.count);
      return { city, items, total: items.reduce((sum, { count }) => sum + count, 0) };
    })
    .toSorted((a, b) => b.total - a.total);
  return (
    <section aria-labelledby="book" className="rounded-2xl border bg-card">
      <div className="px-5 pt-5 sm:px-6">
        <h2 id="book" className="text-lg">
          Price book
        </h2>
        <p className="mt-1 text-sm leading-5 text-muted-foreground">
          All prices in use, whatever the time chosen above. 5 for one item in one city make a fair
          range worth trusting.
        </p>
      </div>
      {cities.length === 0 ? (
        <p className="px-5 pt-3 pb-5 text-[15px] leading-6 sm:px-6">
          No prices yet.{" "}
          <Link href="/prices" className="font-medium underline underline-offset-4">
            Add the first ones
          </Link>
        </p>
      ) : (
        <dl className="mt-3 divide-y">
          {cities.map(({ city, items, total }) => (
            <div
              key={city}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 px-5 py-3.5 text-[15px] sm:px-6"
            >
              <dt className="font-medium">{city}</dt>
              <dd className="figure font-medium">{total}</dd>
              <dd className="col-span-2 mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-muted-foreground">
                {items.map(({ item, count }) => (
                  <span key={item} className="whitespace-nowrap">
                    {QUOTE_ITEMS.en[item]} <span className="figure text-foreground">{count}</span>
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
