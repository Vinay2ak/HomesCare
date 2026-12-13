"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Plus, X } from "lucide-react";
import { MoneyField, SelectField, TextField } from "@/components/form";
import { JudgementFields } from "@/components/reviews/judgement-fields";
import { Button } from "@/components/ui/button";
import { formatPaise } from "@/lib/format";
import { lineName, QUOTE_ITEMS } from "@/lib/quote-items";
import { type AddedItem, newItem, type ReviewDraft, UNJUDGED } from "@/lib/review-draft";
import { suggestFor } from "@/lib/verdicts";
import type { QuoteItem, ReviewDetail } from "@/types/api";

const MAX_ADDED = 20;

interface ReviewItemsProps {
  review: ReviewDetail;
  draft: ReviewDraft;
  onChange: (part: Partial<ReviewDraft>) => void;
}

/** Every item with its judgement: the typed ones, then those read from the photo. */
export function ReviewItems({ review, draft, onChange }: ReviewItemsProps) {
  const items = [...review.lines, ...draft.added].map(({ item }) => item);
  const helpFor = (item: QuoteItem | "", amountPaise: number) => {
    const usual = review.price_ranges.find((range) => range.item === item);
    return {
      amountPaise,
      usual,
      canHaveUsual: item !== "" && item !== "other",
      suggestion: suggestFor({ item, amountPaise }, items, review.flags, usual),
    };
  };
  const changeAdded = (row: AddedItem, part: Partial<AddedItem>) =>
    onChange({
      added: draft.added.map((other) => (other.id === row.id ? { ...row, ...part } : other)),
    });

  return (
    <>
      <ul className="grid gap-4">
        {review.lines.map((line) => {
          const judged = draft.lines[line.id] ?? UNJUDGED;
          return (
            <li key={line.id} className="min-w-0 rounded-2xl border bg-card p-5">
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="min-w-0 font-sans text-base font-medium tracking-normal wrap-anywhere">
                  {lineName(line)}
                </h3>
                <p className="figure shrink-0 text-lg">{formatPaise(line.amount_paise)}</p>
              </div>
              <JudgementFields
                name={lineName(line)}
                value={judged}
                {...helpFor(line.item, line.amount_paise)}
                onChange={(part) =>
                  onChange({ lines: { ...draft.lines, [line.id]: { ...judged, ...part } } })
                }
              />
            </li>
          );
        })}
        <AnimatePresence initial={false}>
          {draft.added.map((row, index) => (
            <motion.li
              key={row.id}
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
              className="min-w-0 rounded-2xl border bg-card p-5"
            >
              <AddedFields
                row={row}
                onChange={(part) => changeAdded(row, part)}
                // The last item stays: a verdict needs at least one.
                onRemove={
                  items.length > 1
                    ? () => onChange({ added: draft.added.filter(({ id }) => id !== row.id) })
                    : undefined
                }
              />
              <JudgementFields
                name={row.item ? QUOTE_ITEMS.en[row.item] : `Added item ${index + 1}`}
                value={row}
                {...helpFor(row.item, Number(row.amount) * 100)}
                onChange={(part) => changeAdded(row, part)}
              />
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {draft.added.length < MAX_ADDED && (
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="mt-4 w-full"
          onClick={() => onChange({ added: [...draft.added, newItem()] })}
        >
          <Plus />
          Add an item from the photo
        </Button>
      )}
    </>
  );
}

interface AddedFieldsProps {
  row: AddedItem;
  onChange: (part: Partial<AddedItem>) => void;
  onRemove?: () => void;
}

function AddedFields({ row, onChange, onRemove }: AddedFieldsProps) {
  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-4">
        <h3 className="font-sans text-base font-medium tracking-normal">Item from the photo</h3>
        {onRemove && (
          <button
            type="button"
            aria-label="Remove this item"
            onClick={onRemove}
            className="-my-2 -mr-2.5 flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground"
          >
            <X className="size-5" />
          </button>
        )}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_8.5rem] gap-3">
        <SelectField
          label="Item"
          value={row.item}
          onChange={(event) => onChange({ item: event.target.value as QuoteItem })}
        >
          <option value="" disabled>
            Choose
          </option>
          {Object.entries(QUOTE_ITEMS.en).map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </SelectField>
        <MoneyField
          label="Amount"
          maxLength={6}
          value={row.amount}
          onChange={(event) =>
            onChange({ amount: event.target.value.replace(/\D/g, "").replace(/^0+/, "") })
          }
        />
      </div>
      {row.item === "other" && (
        <TextField
          label="What is it for?"
          maxLength={120}
          value={row.what}
          onChange={(event) => onChange({ what: event.target.value })}
        />
      )}
    </div>
  );
}
