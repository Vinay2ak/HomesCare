"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Plus, X } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { formatInr } from "@/lib/format";
import type { Language } from "@/lib/language";
import { QUOTE_ITEMS } from "@/lib/quote-items";
import type { QuoteText } from "@/lib/quote-text";
import { cn } from "@/lib/utils";
import type { QuoteItem, QuoteLineInput } from "@/types/api";

const MAX_LINES = 20;

/** A line while it is being typed. */
export interface Row {
  id: string;
  item: QuoteItem | "";
  amount: string;
  what: string;
}

// Not crypto.randomUUID, which is missing on pages without https.
const newRow = (): Row => ({
  id: Math.random().toString(36).slice(2),
  item: "",
  amount: "",
  what: "",
});

/** The finished lines, or null when something is missing. Empty rows are ignored. */
export function toLines(rows: Row[]): QuoteLineInput[] | null {
  const lines: QuoteLineInput[] = [];
  for (const { item, amount, what } of rows) {
    if (!item && !amount && !what.trim()) continue;
    const isOther = item === "other";
    if (!item || !Number(amount) || (isOther && !what.trim())) return null;
    lines.push({
      item,
      description: isOther ? what.trim() : null,
      amount_paise: Number(amount) * 100,
    });
  }
  return lines;
}

interface QuoteLinesProps {
  rows: Row[];
  onChange: (rows: Row[]) => void;
  text: QuoteText;
  language: Language;
}

export function QuoteLines({ rows, onChange, text, language }: QuoteLinesProps) {
  const total = rows.reduce((sum, { amount }) => sum + Number(amount), 0);
  return (
    <div>
      <ul>
        <AnimatePresence initial={false}>
          {rows.map((row, index) => (
            <motion.li
              key={row.id}
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
              className="overflow-hidden"
            >
              <LineCard
                row={row}
                number={index + 1}
                text={text}
                language={language}
                onChange={(part) =>
                  onChange(rows.map((other) => (other.id === row.id ? { ...row, ...part } : other)))
                }
                onRemove={() => onChange(rows.filter(({ id }) => id !== row.id))}
              />
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {total > 0 && (
        <p className="mb-3 flex items-baseline justify-between gap-4 px-1 text-lg">
          {text.total}
          <span className="figure text-[22px] font-medium">{formatInr(total)}</span>
        </p>
      )}
      {rows.length < MAX_LINES && (
        <Button
          type="button"
          variant={rows.length ? "outline" : "secondary"}
          className="h-14 w-full text-[17px]"
          onClick={() => onChange([...rows, newRow()])}
        >
          <Plus className="size-6" />
          {rows.length ? text.addItem : text.typeInstead}
        </Button>
      )}
    </div>
  );
}

const control =
  "h-14 w-full min-w-0 rounded-xl border border-input bg-card px-4 text-lg outline-none focus:border-foreground focus:ring-1 focus:ring-foreground";
const labelStyle = "mb-1.5 block text-base font-medium";

interface LineCardProps {
  row: Row;
  number: number;
  text: QuoteText;
  language: Language;
  onChange: (part: Partial<Row>) => void;
  onRemove: () => void;
}

function LineCard({ row, number, text, language, onChange, onRemove }: LineCardProps) {
  const id = useId();
  return (
    // The gap is inside, so that it opens and closes with the card.
    <div className="pb-3">
      <div className="grid gap-3 rounded-xl border bg-card p-4">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label htmlFor={`${id}-item`} className="text-base font-medium">
              {text.item}
            </label>
            <button
              type="button"
              aria-label={`${text.removeItem} (${number})`}
              onClick={onRemove}
              className="-my-2 -mr-2.5 flex size-12 items-center justify-center rounded-lg active:bg-secondary"
            >
              <X className="size-5" />
            </button>
          </div>
          <div className="relative">
            <select
              id={`${id}-item`}
              value={row.item}
              onChange={(event) => onChange({ item: event.target.value as QuoteItem })}
              className={cn(control, "appearance-none truncate pr-11")}
            >
              <option value="" disabled>
                {text.choose}
              </option>
              {Object.entries(QUOTE_ITEMS[language]).map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute top-1/2 right-4 size-5 -translate-y-1/2" />
          </div>
        </div>
        {row.item === "other" && (
          <div>
            <label htmlFor={`${id}-what`} className={labelStyle}>
              {text.what}
            </label>
            <input
              id={`${id}-what`}
              maxLength={120}
              autoComplete="off"
              value={row.what}
              onChange={(event) => onChange({ what: event.target.value })}
              className={control}
            />
          </div>
        )}
        <div>
          <label htmlFor={`${id}-amount`} className={labelStyle}>
            {text.amount}
          </label>
          <div className="relative">
            <span
              aria-hidden
              className="figure pointer-events-none absolute inset-y-0 left-4 flex items-center text-xl"
            >
              ₹
            </span>
            <input
              id={`${id}-amount`}
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={row.amount}
              onChange={(event) =>
                onChange({ amount: event.target.value.replace(/\D/g, "").replace(/^0+/, "") })
              }
              className={cn(control, "figure pl-10 text-xl font-medium")}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
