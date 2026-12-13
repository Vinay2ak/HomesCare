import { formatPaise } from "@/lib/format";
import type { Text } from "@/lib/language";
import type { PriceRange, QuoteItem, QuoteLine, ReviewFlag, Verdict } from "@/types/api";

interface VerdictStyle {
  label: Text;
  /** For a reviewer's buttons. */
  short: string;
  /** For text and for a filled dot or circle. */
  text: string;
  fill: string;
}

/** What each verdict is called and how it looks. The words are about the quote, never a person. */
export const VERDICTS: Record<Verdict, VerdictStyle> = {
  FAIR: {
    label: { en: "Fair price", hi: "सही कीमत" },
    short: "Fair",
    text: "text-forest",
    fill: "bg-forest",
  },
  OVERPRICED: {
    label: { en: "Overpriced", hi: "कीमत ज़्यादा है" },
    short: "Overpriced",
    text: "text-crimson",
    fill: "bg-crimson",
  },
  LEAK_TEST_FIRST: {
    label: { en: "Ask for a leak test first", hi: "पहले लीक टेस्ट माँगें" },
    short: "Leak test first",
    text: "text-terracotta",
    fill: "bg-terracotta",
  },
  GAUGE_PHOTO_FIRST: {
    label: { en: "Ask for a gauge photo first", hi: "पहले गेज की फ़ोटो माँगें" },
    short: "Gauge photo first",
    text: "text-terracotta",
    fill: "bg-terracotta",
  },
  UNCLEAR: {
    label: { en: "We can't tell yet", hi: "अभी कह नहीं सकते" },
    short: "Can't tell",
    text: "text-terracotta",
    fill: "bg-terracotta",
  },
};

// The same order as in the backend, which has the last word.
const SEVERITY: Verdict[] = [
  "LEAK_TEST_FIRST",
  "GAUGE_PHOTO_FIRST",
  "OVERPRICED",
  "UNCLEAR",
  "FAIR",
];

/** The worst item decides the whole quote. */
export const overallVerdict = (verdicts: Verdict[]): Verdict =>
  SEVERITY.find((verdict) => verdicts.includes(verdict)) ?? "FAIR";

export const totalOf = (lines: Pick<QuoteLine, "amount_paise">[]) =>
  lines.reduce((sum, { amount_paise }) => sum + amount_paise, 0);

/** How much the overpriced items ask above the top of their fair range. */
export const aboveFair = (lines: QuoteLine[]) =>
  lines.reduce(
    (sum, { amount_paise, fair_max_paise }) =>
      fair_max_paise === null ? sum : sum + amount_paise - fair_max_paise,
    0,
  );

export const FLAG_TEXT: Record<ReviewFlag, string> = {
  GAS_AGAIN_SOON: "This AC already had a gas refill approved in the last 6 months.",
  GAS_WITHOUT_LEAK_WORK: "The quote has a gas refill, but no leak repair.",
  NO_GAUGE_PHOTO: "There is no photo of the pressure gauge.",
};

export const GAS_AGAIN_REASON =
  "This AC had a gas refill less than 6 months ago, so it is probably leaking.";

/** Sentences a reviewer can add with one click, then change. */
export const LINE_REASONS: Record<Verdict, string[]> = {
  FAIR: ["In line with what this job usually costs."],
  OVERPRICED: [
    "This job usually costs less in this city.",
    "The part is priced above its usual market rate.",
    "This is normally part of the visit fee.",
  ],
  LEAK_TEST_FIRST: [
    "Gas does not get used up. Unless the leak is found, the new gas will escape too.",
    GAS_AGAIN_REASON,
  ],
  GAUGE_PHOTO_FIRST: ["Without a photo of the gauge, nobody can see whether the gas is low."],
  UNCLEAR: [
    "The quote does not say what exactly this is for.",
    "The part's brand or size is missing, so its price cannot be compared.",
  ],
};

export const QUOTE_REASONS: Record<Verdict, string[]> = {
  FAIR: ["The prices are in line with what these jobs usually cost."],
  OVERPRICED: ["One or more items cost more than they usually do."],
  LEAK_TEST_FIRST: [
    "Do not pay for gas until the leak has been found, or the new gas can escape too.",
  ],
  GAUGE_PHOTO_FIRST: ["Wait with the gas refill until you have seen the pressure gauge."],
  UNCLEAR: ["What was sent is not enough to judge the price."],
};

export const QUESTIONS: Record<Verdict, string[]> = {
  FAIR: [],
  OVERPRICED: [
    "Can you bring the price into the fair range?",
    "Which brand and size is the part, and can we see its bill?",
  ],
  LEAK_TEST_FIRST: [
    "Where is the leak, and can you show the leak test?",
    "What will the leak repair cost, including the gas?",
  ],
  GAUGE_PHOTO_FIRST: ["Can you send a photo of the gauge while the AC is running?"],
  UNCLEAR: ["What exactly is this item for, and which part will you use?"],
};

const GAS_REFILLS: (QuoteItem | "")[] = ["gas_refill_R32", "gas_refill_R22"];

/** "₹2,000 – ₹2,800", or one amount when both ends are the same. */
export const formatRange = ({ low_paise, high_paise }: PriceRange) =>
  low_paise === high_paise
    ? formatPaise(low_paise)
    : `${formatPaise(low_paise)} – ${formatPaise(high_paise)}`;

/** More than a quarter above the top of the fair range. */
export const isOverpriced = (amountPaise: number, { high_paise }: PriceRange) =>
  amountPaise * 4 > high_paise * 5;

function priceReason(amountPaise: number, usual: PriceRange) {
  const range = formatRange(usual);
  const known =
    usual.count === 1
      ? `The one price we have for this job in ${usual.place} is ${range}.`
      : usual.is_low_data
        ? `The few prices we have for this job in ${usual.place} are around ${range}.`
        : `In ${usual.place}, this job mostly costs ${range}.`;
  const isJustAbove = amountPaise > usual.high_paise && !isOverpriced(amountPaise, usual);
  return isJustAbove ? `${known} This is a little more, but not unusual.` : known;
}

export interface Suggestion {
  by: "The gas rules" | "The price book";
  verdict: Verdict;
  reason: string;
}

/**
 * What the gas rules, or else the price book, say about an item. The same as in the backend,
 * here so that it also covers items the reviewer is still adding from the photo.
 */
export function suggestFor(
  { item, amountPaise }: { item: QuoteItem | ""; amountPaise: number },
  allItems: (QuoteItem | "")[],
  flags: ReviewFlag[],
  usual: PriceRange | undefined,
): Suggestion | null {
  const rule = gasRule(item, allItems, flags);
  if (rule) return { by: "The gas rules", ...rule };
  if (!usual || !amountPaise) return null;
  return {
    by: "The price book",
    verdict: isOverpriced(amountPaise, usual) ? "OVERPRICED" : "FAIR",
    reason: priceReason(amountPaise, usual),
  };
}

function gasRule(item: QuoteItem | "", allItems: (QuoteItem | "")[], flags: ReviewFlag[]) {
  if (!GAS_REFILLS.includes(item)) return null;
  const isAgain = flags.includes("GAS_AGAIN_SOON");
  if (isAgain || !allItems.includes("leak_fix_brazing")) {
    return {
      verdict: "LEAK_TEST_FIRST" as const,
      reason: isAgain ? GAS_AGAIN_REASON : LINE_REASONS.LEAK_TEST_FIRST[0],
    };
  }
  if (flags.includes("NO_GAUGE_PHOTO")) {
    return { verdict: "GAUGE_PHOTO_FIRST" as const, reason: LINE_REASONS.GAUGE_PHOTO_FIRST[0] };
  }
  return null;
}
