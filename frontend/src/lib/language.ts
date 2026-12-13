/**
 * Which language a page is in. Free of React, so that text helpers can use it on the server too,
 * where every page starts in English. Components use `use-language.ts`.
 */
export type Language = "en" | "hi";

/** A text in both languages, for lists that are written outside a component. */
export type Text = Record<Language, string>;

const KEY = "homecare.language";
const listeners = new Set<() => void>();
// The frames on the page that are written in both languages. One can be inside another. Pages
// that are only in English, such as a reviewer's, have none.
let bilingualFrames = 0;

function tellAll() {
  // Tells screen readers, and the styles for Hindi. Also reaches dialogs, outside the frame.
  document.documentElement.lang = pageLanguage();
  listeners.forEach((listener) => listener());
}

export function onLanguageChange(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The choice made on this phone, or else the phone's own language. */
export function pageLanguage(): Language {
  if (bilingualFrames === 0) return "en";
  const saved = localStorage.getItem(KEY);
  if (saved === "en" || saved === "hi") return saved;
  return navigator.language.startsWith("hi") ? "hi" : "en";
}

export function saveLanguage(language: Language) {
  localStorage.setItem(KEY, language);
  tellAll();
}

/** Call the returned function when the frame is gone. */
export function addBilingualFrame() {
  bilingualFrames += 1;
  tellAll();
  return () => {
    bilingualFrames -= 1;
    tellAll();
  };
}
