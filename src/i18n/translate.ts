// The lookup behind t() (index.ts), without the browser parts, so tests can run it.

export type Vars = Record<string, string | number>;

/**
 * A key's text from `table` (the picked language), else from `en`, else the key itself, with each
 * {name} filled from `vars`. A key that only has plural forms (`key_one`, `key_other`, …) picks the
 * form for `vars.n` by the language's plural rules.
 */
export function translate(table: Record<string, string>, en: Record<string, string>, lang: string, key: string, vars?: Vars): string {
  let k = key;
  if (vars && typeof vars.n === "number" && !(k in en) && !(k in table)) {
    const form = `${key}_${pluralCategory(lang, vars.n)}`;
    k = form in table || form in en ? form : `${key}_other`;
  }
  const text = table[k] ?? en[k] ?? key;
  return vars ? fill(text, vars) : text;
}

export function fill(text: string, vars: Vars): string {
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

export function pluralCategory(lang: string, n: number): string {
  try {
    return new Intl.PluralRules(lang).select(n);
  } catch {
    return n === 1 ? "one" : "other";
  }
}

/** The {names} a text fills in. */
export const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
