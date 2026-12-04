// Translations: the UI's words live in language files, so the community can translate SoLP.
//
// English (en.ts) is the source: every key and its text. Other languages are JSON files in
// locales/ (locales/de.json and so on), with any of en.ts's keys; a key a language leaves out shows
// in English. They're bundled with the site and loaded only when picked, so they cost no hosting.
// How to add one: docs/translating.md.
//
// Use: t("play.yourTurn"), t("play.movement", { n: 3 }). Text holds {name} for each value. A key
// with plural forms has `_one` / `_other` (and any other Intl.PluralRules category) versions: pass
// `n` and the right one is picked.
import { useSyncExternalStore } from "react";
import { en, type MessageKey } from "./en.ts";
import { translate, type Vars } from "./translate.ts";
export { fill } from "./translate.ts";

export type { MessageKey };
export type { Vars };

/** Languages with a file in locales/, by code, as their own speakers write their names. */
export const LANGUAGES: { code: string; name: string }[] = [{ code: "en", name: "English" }];

// Each locales/*.json file, loaded when picked (Vite splits each into its own small file).
const files = import.meta.glob<{ default: Record<string, string> }>("./locales/*.json");
for (const path of Object.keys(files)) {
  const code = path.slice("./locales/".length, -".json".length);
  if (!LANGUAGES.some((l) => l.code === code)) LANGUAGES.push({ code, name: languageName(code) });
}

function languageName(code: string): string {
  try {
    return new Intl.DisplayNames([code], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

const KEY = "solp-language";
let lang = "en";
let table: Record<string, string> = {};
const listeners = new Set<() => void>();

/** The text for a key in the current language (English if it has none), with its values filled in. */
export function t(key: MessageKey | string, vars?: Vars): string {
  return translate(table, en, lang, key, vars);
}

export const currentLanguage = () => lang;

/** Picks a language (loading its file), remembers it on this device, and re-renders what uses it. */
export async function setLanguage(code: string): Promise<void> {
  const path = `./locales/${code}.json`;
  const loader = path in files ? files[path] : undefined;
  table = code !== "en" && loader ? (await loader()).default : {};
  lang = code === "en" || loader ? code : "en";
  document.documentElement.lang = lang;
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    // Private windows can refuse storage.
  }
  listeners.forEach((l) => l());
}

/** At start: the language picked on this device before, or the browser's if SoLP has it. */
export function startLanguage(): Promise<void> {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    // Ignore.
  }
  const want = saved ?? (navigator.languages ?? [navigator.language]).map((l) => l.split("-")[0]).find((c) => LANGUAGES.some((x) => x.code === c)) ?? "en";
  return want === "en" ? Promise.resolve() : setLanguage(want);
}

/** React hook: `t`, re-rendering when the language changes. */
export function useT(): typeof t {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    currentLanguage,
    () => "en",
  );
  return t;
}
