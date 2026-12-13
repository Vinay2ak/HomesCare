/** Marks a range that rests on too few prices to lean on. */
export function FewPrices() {
  return (
    <span className="rounded-md bg-terracotta-soft px-2 py-0.5 text-sm whitespace-nowrap text-terracotta">
      Few prices
    </span>
  );
}
