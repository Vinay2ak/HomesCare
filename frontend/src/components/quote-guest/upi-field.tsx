import { useId } from "react";
import type { QuoteText } from "@/lib/quote-text";

// The same shape as in the backend, which has the last word.
const UPI_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{1,79}@[A-Za-z][A-Za-z0-9]{1,18}$/;

export const isUpiId = (value: string) => UPI_ID.test(value.trim());

// Kept on the phone until the quote is sent, like the typed items.
const key = (token: string) => `homecare.quote-upi.${token}`;

export function readUpiId(token: string): string {
  try {
    return localStorage.getItem(key(token)) ?? "";
  } catch {
    return "";
  }
}

export function saveUpiId(token: string, value: string) {
  try {
    if (value) localStorage.setItem(key(token), value);
    else localStorage.removeItem(key(token));
  } catch {
    // Storage is refused: it lasts until the page is closed.
  }
}

interface UpiFieldProps {
  value: string;
  onChange: (value: string) => void;
  text: QuoteText;
}

/** Where the technician wants the money. Optional, because a parent may hold the phone. */
export function UpiField({ value, onChange, text }: UpiFieldProps) {
  const id = useId();
  return (
    <div className="mt-9 border-t pt-6">
      <label htmlFor={id} className="block text-lg font-medium">
        {text.upi}
      </label>
      <p id={`${id}-hint`} className="mt-1 text-base leading-6 text-muted-foreground">
        {text.upiHint}
      </p>
      <input
        id={id}
        aria-describedby={`${id}-hint`}
        inputMode="email"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={100}
        placeholder="name@okaxis"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-3 h-14 w-full min-w-0 rounded-xl border border-input bg-card px-4 text-lg outline-none focus:border-foreground focus:ring-1 focus:ring-foreground"
      />
    </div>
  );
}
