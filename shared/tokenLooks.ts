// Token looks: extra pictures a character's token can switch to (bleeding, angry, masked…). The
// character sheet (players') or the GM's character keeps the list; each token carries a copy, so
// anyone allowed to switch it (its player, or the GM) can do it from the table without loading a
// sheet. Characters with no looks store nothing new, so older games and sheets are unchanged.

import type { Token } from "./types.ts";

/** One extra picture for a character's token. */
export interface TokenLook {
  /** What it's called on the switcher: "Bleeding", "Angry". */
  name: string;
  /** The uploaded image's download URL. */
  url: string;
}

/** Most extra looks one character keeps (each is one small uploaded image). */
export const MAX_LOOKS = 8;
export const LOOK_NAME_MAX = 24;
/** The name the switcher gives the character's usual portrait. */
export const USUAL_LOOK = "Usual";

/** Keeps only well-formed looks: a name and an http(s) URL, at most MAX_LOOKS. */
export function cleanLooks(raw: unknown): TokenLook[] {
  if (!Array.isArray(raw)) return [];
  const out: TokenLook[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>;
    const url = typeof r.url === "string" ? r.url.trim() : "";
    if (!/^https?:\/\/.+/.test(url) || url.length > 2048) continue;
    const name = (typeof r.name === "string" ? r.name.trim() : "").slice(0, LOOK_NAME_MAX) || `Look ${out.length + 1}`;
    out.push({ name, url });
    if (out.length >= MAX_LOOKS) break;
  }
  return out;
}

/**
 * The list a token carries: the usual portrait first (no URL when there's none), then the extra
 * looks. Undefined when there are no extra looks, so tokens without any store nothing.
 */
export function tokenLooks(portrait: string | undefined, looks: unknown): TokenLook[] | undefined {
  const extra = cleanLooks(looks);
  if (!extra.length) return undefined;
  return [{ name: USUAL_LOOK, url: portrait ?? "" }, ...extra];
}

/**
 * Gives a token its looks and shows the chosen one. `keep` is the look it showed before (by name,
 * so a reordered list keeps it); a look that's gone falls back to the usual portrait.
 * Returns true if anything about the token changed.
 */
export function setTokenLooks(token: Token, looks: TokenLook[] | undefined, keep?: string): boolean {
  const before = JSON.stringify([token.looks ?? null, token.look ?? null, token.portrait ?? null]);
  if (!looks) {
    // No extra looks: the token shows the usual portrait (looks[0]) if it had a list.
    if (token.looks) {
      const usual = token.looks[0]?.url;
      if (usual) token.portrait = usual;
      else delete token.portrait;
    }
    delete token.looks;
    delete token.look;
  } else {
    token.looks = looks;
    const i = keep ? looks.findIndex((l) => l.name === keep) : -1;
    showLook(token, i > 0 ? i : 0);
  }
  return before !== JSON.stringify([token.looks ?? null, token.look ?? null, token.portrait ?? null]);
}

/** Shows look `index` of the token's list (0: the usual portrait). Returns false if nothing changed. */
export function showLook(token: Token, index: number): boolean {
  const looks = token.looks;
  if (!looks?.length) return false;
  const i = Number.isInteger(index) && index >= 0 && index < looks.length ? index : 0;
  const url = looks[i].url;
  const changed = (token.look ?? 0) !== i || (token.portrait ?? "") !== url;
  if (i) token.look = i;
  else delete token.look;
  if (url) token.portrait = url;
  else delete token.portrait;
  return changed;
}

/** The name of the look a token shows now (for keeping it when its list is rebuilt). */
export function currentLook(token: Token): string | undefined {
  return token.looks?.[token.look ?? 0]?.name;
}
