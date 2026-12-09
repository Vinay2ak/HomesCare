import { useSyncExternalStore } from "react";

export type Language = "en" | "hi";

const KEY = "homecare.language";
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The choice made on this phone, or else the phone's own language. */
function read(): Language {
  const saved = localStorage.getItem(KEY);
  if (saved === "en" || saved === "hi") return saved;
  return navigator.language.startsWith("hi") ? "hi" : "en";
}

export function useLanguage() {
  const language = useSyncExternalStore<Language>(subscribe, read, () => "en");
  const setLanguage = (next: Language) => {
    localStorage.setItem(KEY, next);
    listeners.forEach((listener) => listener());
  };
  return [language, setLanguage] as const;
}
