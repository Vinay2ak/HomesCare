import { QUOTE_ITEMS } from "@/lib/quote-items";
import { saveFile } from "@/lib/save-file";
import type { QuoteItem } from "@/types/api";

/** Everything a quote can charge for, except "something else", which can't be compared. */
export const PRICED_ITEMS = (Object.keys(QUOTE_ITEMS.en) as QuoteItem[]).filter(
  (item) => item !== "other",
);

interface FileColumn {
  name: string;
  help: string;
  required?: boolean;
}

/** The same columns as in the backend's `price_import.py`. */
export const FILE_COLUMNS: FileColumn[] = [
  { name: "item_code", help: "One of the codes below.", required: true },
  { name: "quoted_amount", help: "The price asked, in rupees.", required: true },
  { name: "city", help: "Where the AC is.", required: true },
  { name: "date", help: "The quote's date, as 2026-12-31 or 31-12-2026.", required: true },
  { name: "final_amount", help: "What was paid in the end. It counts instead of the price asked." },
  { name: "state", help: "Only needed for smaller towns." },
  { name: "area", help: "The part of the city." },
  { name: "brand", help: "The AC's brand." },
  { name: "ac_type", help: "Write split or window." },
  { name: "tonnage", help: "The AC's size in tons, such as 1.5." },
  { name: "inverter", help: "Write yes or no." },
  { name: "ac_age_years", help: "The AC's age in whole years." },
  { name: "fault_category", help: "What was wrong, in a few words." },
];

/** Only the headings: the app never comes with prices. */
export function downloadEmptyFile() {
  const heading = FILE_COLUMNS.map(({ name }) => name).join(",");
  // The first character tells Excel that the file is UTF-8.
  saveFile("homecare-prices.csv", `﻿${heading}\r\n`, "text/csv");
}
