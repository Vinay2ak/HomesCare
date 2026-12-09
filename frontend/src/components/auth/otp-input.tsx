"use client";

import { motion } from "framer-motion";
import { OTPInput, REGEXP_ONLY_DIGITS, type SlotProps } from "input-otp";
import { cn } from "@/lib/utils";

export const OTP_LENGTH = 6;

interface OtpInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onComplete: (value: string) => void;
  disabled: boolean;
  invalid: boolean;
  describedBy?: string;
}

/** Six boxes over one real input, so paste, autofill and screen readers work. */
export function OtpInput({ describedBy, disabled, id, invalid, ...input }: OtpInputProps) {
  return (
    <motion.div
      animate={invalid ? { x: [0, -6, 6, -4, 4, 0] } : { x: 0 }}
      transition={{ duration: 0.32 }}
    >
      <OTPInput
        {...input}
        id={id}
        autoFocus
        maxLength={OTP_LENGTH}
        pattern={REGEXP_ONLY_DIGITS}
        pasteTransformer={(text) => text.replace(/\D/g, "")}
        inputMode="numeric"
        autoComplete="one-time-code"
        // Not `disabled`, which would drop focus and close the phone's keyboard.
        readOnly={disabled}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        containerClassName="w-full"
        render={({ slots }) => (
          <div className={cn("grid w-full grid-cols-6 gap-2", disabled && "opacity-60")}>
            {slots.map((slot, index) => (
              <Box key={index} {...slot} invalid={invalid} />
            ))}
          </div>
        )}
      />
    </motion.div>
  );
}

function Box({ char, isActive, hasFakeCaret, invalid }: SlotProps & { invalid: boolean }) {
  return (
    <div
      className={cn(
        "figure relative flex h-14 items-center justify-center rounded-lg border bg-card text-xl font-medium transition-colors duration-150",
        char ? "border-foreground/40" : "border-input",
        isActive && "border-foreground ring-1 ring-foreground",
        invalid && "border-crimson",
      )}
    >
      {char && (
        <motion.span
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 700, damping: 28 }}
        >
          {char}
        </motion.span>
      )}
      {hasFakeCaret && <span className="absolute h-6 w-px animate-caret-blink bg-foreground" />}
    </div>
  );
}
