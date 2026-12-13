import { useText } from "@/lib/use-language";
/** Wherever a payment is only pretended, so that nobody takes it for a real one. */
export function TestMode() {
  const t = useText();
  return (
    <p className="rounded-lg bg-terracotta-soft px-3 py-2 text-sm leading-5 text-terracotta">
      {t("Test mode: no real money moves.", "टेस्ट मोड: असली पैसा नहीं कटता।")}
    </p>
  );
}
