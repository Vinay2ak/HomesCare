import { overallVerdict, QUESTIONS, QUOTE_REASONS } from "@/lib/verdicts";
import type {
  JudgementInput,
  QuoteItem,
  QuoteLine,
  ReviewDetail,
  Verdict,
  VerdictInput,
} from "@/types/api";

/** A judgement while it is being made. Amounts are whole rupees, as typed. */
export interface Judged {
  verdict: Verdict | "";
  min: string;
  max: string;
  reason: string;
}

/** An item that the reviewer reads from the photo of the quote. */
export interface AddedItem extends Judged {
  id: string;
  item: QuoteItem | "";
  what: string;
  amount: string;
}

export interface ReviewDraft {
  lines: Record<string, Judged>;
  added: AddedItem[];
  reason: string;
  ask: string;
  note: string;
}

export const UNJUDGED: Judged = { verdict: "", min: "", max: "", reason: "" };

export const newItem = (): AddedItem => ({
  ...UNJUDGED,
  // Not crypto.randomUUID, which is missing on pages without https.
  id: Math.random().toString(36).slice(2),
  item: "",
  what: "",
  amount: "",
});

const draftKey = (id: string) => `homecare.review.${id}`;

/** What was typed before, so that closing the page loses nothing. */
export function readDraft(review: ReviewDetail): ReviewDraft {
  const empty: ReviewDraft = {
    lines: {},
    // Without typed items there is nothing to judge until one is read from the photo.
    added: review.lines.length ? [] : [newItem()],
    reason: "",
    ask: "",
    note: "",
  };
  try {
    return { ...empty, ...JSON.parse(localStorage.getItem(draftKey(review.id)) ?? "{}") };
  } catch {
    return empty;
  }
}

export function saveDraft(id: string, draft: ReviewDraft | null) {
  try {
    if (draft) localStorage.setItem(draftKey(id), JSON.stringify(draft));
    else localStorage.removeItem(draftKey(id));
  } catch {
    // Storage is refused: the draft lasts until the page is closed.
  }
}

/** The verdict on the whole quote, or null until every item has one. */
export function overallOf(draft: ReviewDraft, lines: QuoteLine[]): Verdict | null {
  const verdicts = [...lines.map(({ id }) => draft.lines[id]), ...draft.added].map(
    (judged) => judged?.verdict || null,
  );
  return verdicts.length && verdicts.every((verdict) => verdict !== null)
    ? overallVerdict(verdicts)
    : null;
}

export const addSentence = (text: string, sentence: string) =>
  text.includes(sentence) ? text : [text.trim(), sentence].filter(Boolean).join(" ");

/** Removes ready-made sentences that belong to another verdict than the present one. */
export function dropStale(text: string, sentences: Record<Verdict, string[]>, now: Verdict) {
  const stale = Object.entries(sentences).flatMap(([key, list]) => (key === now ? [] : list));
  const kept = stale.reduce((rest, sentence) => rest.replace(sentence, ""), text);
  return kept === text ? text : kept.trim();
}

/** Keeps the summary in step with the items. */
export function withFreshSummary(draft: ReviewDraft, lines: QuoteLine[]): ReviewDraft {
  const overall = overallOf(draft, lines);
  if (!overall) return draft;
  return {
    ...draft,
    reason: dropStale(draft.reason, QUOTE_REASONS, overall),
    ask: dropStale(draft.ask, QUESTIONS, overall),
  };
}

const paise = (rupees: string) => Number(rupees) * 100;

/** What is wrong with an overpriced item's fair range, if anything. */
export function rangeProblem(judged: Judged | undefined, amountPaise: number): string | null {
  if (judged?.verdict !== "OVERPRICED") return null;
  const { min, max } = judged;
  if (!min || !max) return null; // The fields themselves ask for these.
  if (!Number(min) || !Number(max)) return "Both amounts must be more than zero.";
  if (Number(min) > Number(max)) return "The first amount must be the lower one.";
  if (amountPaise && paise(max) >= amountPaise) {
    return "This item is not above that range, so it is not overpriced.";
  }
  return null;
}

function toJudgement({ verdict, min, max, reason }: Judged): JudgementInput {
  const isOver = verdict === "OVERPRICED";
  return {
    verdict: verdict as Verdict,
    fair_min_paise: isOver ? paise(min) : null,
    fair_max_paise: isOver ? paise(max) : null,
    reason: reason.trim() || null,
  };
}

/** For a draft whose form is complete. */
export function toVerdict(draft: ReviewDraft, lines: QuoteLine[]): VerdictInput {
  return {
    lines: lines.map(({ id }) => ({ line_id: id, ...toJudgement(draft.lines[id]) })),
    added_lines: draft.added.map((row) => ({
      item: row.item as QuoteItem,
      description: row.item === "other" ? row.what.trim() : null,
      amount_paise: paise(row.amount),
      ...toJudgement(row),
    })),
    reason: draft.reason.trim(),
    ask: overallOf(draft, lines) === "FAIR" ? null : draft.ask.trim(),
    note: draft.note.trim() || null,
  };
}
