"use client";

import { BrandMark } from "@/components/brand";
import { LanguageToggle } from "@/components/language-toggle";
import type { Language } from "@/lib/language";
import { useBilingualPage } from "@/lib/use-language";

/** For people who come by a link: one thumb, a slow network, English or Hindi. */
export function LinkShell({ children }: { children: (language: Language) => React.ReactNode }) {
  const language = useBilingualPage();
  return (
    <div className="mx-auto min-h-dvh max-w-[480px] px-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
      <header className="flex h-[72px] items-center justify-between gap-4">
        <BrandMark className="size-8" />
        <LanguageToggle />
      </header>
      <main>{children(language)}</main>
    </div>
  );
}
