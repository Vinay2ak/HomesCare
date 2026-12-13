"use client";

import { EmptyState } from "@/components/page";
import { Button } from "@/components/ui/button";
import { useText } from "@/lib/use-language";

/** Keeps the navigation, so people can go elsewhere. */
export default function AppError() {
  const t = useText();
  return (
    <EmptyState
      title={t("Something went wrong", "कुछ गड़बड़ हुई")}
      action={
        <Button onClick={() => window.location.reload()}>{t("Try again", "फिर कोशिश करें")}</Button>
      }
    >
      {t(
        "Nothing you saved is lost. Load the page again.",
        "सेव किया हुआ कुछ नहीं खोया। पेज फिर से खोलें।",
      )}
    </EmptyState>
  );
}
