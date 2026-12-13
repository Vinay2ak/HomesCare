"use client";

import { ChevronDown } from "lucide-react";
import { useId } from "react";
import { errorMessage } from "@/lib/api-client";
import { useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";

// 16px text: iOS zooms the page when a smaller field is focused.
const control =
  "h-11 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base outline-none transition-colors focus:border-foreground focus:ring-1 focus:ring-foreground disabled:opacity-60";

interface FieldProps {
  label: string;
  optional?: boolean;
  className?: string;
}

export function TextField({
  label,
  optional,
  className,
  figure,
  ...input
}: FieldProps & { figure?: boolean } & React.ComponentProps<"input">) {
  const id = useId();
  return (
    <div className={cn("min-w-0", className)}>
      <FieldLabel id={id} label={label} optional={optional} />
      <input
        id={id}
        required={!optional}
        autoComplete="off"
        {...input}
        className={cn(control, figure && "figure")}
      />
    </div>
  );
}

export function SelectField({
  label,
  optional,
  className,
  children,
  ...select
}: FieldProps & React.ComponentProps<"select">) {
  const id = useId();
  return (
    <div className={cn("min-w-0", className)}>
      <FieldLabel id={id} label={label} optional={optional} />
      <div className="relative">
        <select
          id={id}
          required={!optional}
          {...select}
          className={cn(control, "appearance-none truncate pr-10")}
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
      </div>
    </div>
  );
}

export function TextAreaField({
  label,
  optional,
  className,
  ...textarea
}: FieldProps & React.ComponentProps<"textarea">) {
  const id = useId();
  return (
    <div className={cn("min-w-0", className)}>
      <FieldLabel id={id} label={label} optional={optional} />
      <textarea
        id={id}
        required={!optional}
        {...textarea}
        className={cn(control, "h-auto resize-y py-2.5 leading-6")}
      />
    </div>
  );
}

/** Whole rupees. */
export function MoneyField({
  label,
  optional,
  hint,
  className,
  ...input
}: FieldProps & { hint?: string } & React.ComponentProps<"input">) {
  const id = useId();
  return (
    <div className={cn("min-w-0", className)}>
      <FieldLabel id={id} label={label} optional={optional} />
      <div className="relative">
        <span
          aria-hidden
          className="figure pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-muted-foreground"
        >
          ₹
        </span>
        <input
          id={id}
          required={!optional}
          inputMode="numeric"
          autoComplete="off"
          maxLength={8}
          aria-describedby={hint && `${id}-hint`}
          {...input}
          className={cn(control, "figure pl-8")}
        />
      </div>
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-sm leading-5 text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

function FieldLabel({ id, label, optional }: { id: string; label: string; optional?: boolean }) {
  const t = useText();
  return (
    <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
      {label}
      {optional && (
        <span className="font-normal text-muted-foreground"> {t("(optional)", "(ज़रूरी नहीं)")}</span>
      )}
    </label>
  );
}

export function FormError({ error }: { error: Error | null }) {
  return (
    <p role="alert" className="text-sm text-crimson empty:hidden">
      {error && errorMessage(error)}
    </p>
  );
}
