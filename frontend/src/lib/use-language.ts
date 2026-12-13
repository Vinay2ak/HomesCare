import { useEffect, useSyncExternalStore } from "react";
import {
  addBilingualFrame,
  type Language,
  onLanguageChange,
  pageLanguage,
  saveLanguage,
  type Text,
} from "@/lib/language";

export function useLanguage() {
  const language = useSyncExternalStore<Language>(onLanguageChange, pageLanguage, () => "en");
  return [language, saveLanguage] as const;
}

/** `t("Save", "सेव करें")`, or `t(text)` for a text that holds both. */
export function useText() {
  const [language] = useLanguage();
  function t(text: Text): string;
  function t(en: string, hi: string): string;
  function t(en: string | Text, hi?: string): string {
    if (typeof en === "object") return en[language];
    return language === "hi" ? hi! : en;
  }
  return t;
}

export type Translate = ReturnType<typeof useText>;

/** For the frame of a page that is written in both languages. Gives the one to show. */
export function useBilingualPage(isOn = true): Language {
  const [language] = useLanguage();
  useEffect(() => (isOn ? addBilingualFrame() : undefined), [isOn]);
  return language;
}
