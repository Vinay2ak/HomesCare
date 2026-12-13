"use client";

import { useLanguage } from "@/lib/use-language";
import { cn } from "@/lib/utils";

export function LanguageToggle({ small = false }: { small?: boolean }) {
  const [language, setLanguage] = useLanguage();
  return (
    <div
      role="group"
      aria-label="Language / भाषा"
      className="flex shrink-0 rounded-full border bg-card p-1"
    >
      {(["en", "hi"] as const).map((option) => (
        <button
          key={option}
          type="button"
          lang={option}
          aria-pressed={language === option}
          onClick={() => setLanguage(option)}
          className={cn(
            "rounded-full font-medium transition-colors",
            small ? "h-9 px-3.5 text-sm" : "h-11 px-4 text-base",
            language === option && "bg-primary text-primary-foreground",
          )}
        >
          {option === "en" ? "English" : "हिंदी"}
        </button>
      ))}
    </div>
  );
}
