// The Rules quick reference: the ruleset (github.com/AshtonWooster/LoR_PMTTRPG, Rules/Rules.md)
// turned into a static index at build time, so looking a rule up costs no database reads.
//
//   rules/Rules.md           a copy of the ruleset, refreshed with `npm run rules:update`
//   scripts/build-rules.mjs  runs buildRulesIndex on it and writes src/rules/rules-index.json
//
// The index holds every section (an Act, or a heading under one) with its text already parsed into
// blocks, plus the keywords that link to a section ("Staggered", "Story Roll", "Upkeep"). The app
// loads the JSON only when someone opens the reference or a page with keyword links.
//
// linkKeywords finds those keywords in any text (a log line, a Page's effect, an Effect's card
// text) so the app can turn them into links. Players get the reference only while "Players can
// open the rules reference" is on in Game settings; it's the public ruleset, so there's nothing to
// keep secret, but the GM decides whether it's on their phones.

export type RulesInline = { t: "text"; text: string } | { t: "b"; c: RulesInline[] } | { t: "i"; c: RulesInline[] } | { t: "code"; text: string };

export interface RulesListItem {
  c: RulesInline[];
  /** What's indented under the item: its explanation, or a list inside it. */
  sub: RulesBlock[];
}

export type RulesBlock =
  | { t: "p"; c: RulesInline[] }
  | { t: "quote"; c: RulesBlock[] }
  | { t: "list"; ordered: boolean; items: RulesListItem[] }
  | { t: "table"; head: RulesInline[][]; rows: RulesInline[][][] };

export interface RulesSection {
  /** The heading's anchor, as GitHub makes it: "act-8-combat", "knocked-out". */
  id: string;
  title: string;
  /** 2 for an Act, 3 and 4 for the headings under it. */
  level: number;
  /** The Act it's in (its id). An Act is in itself. */
  act: string;
  /** The heading it sits under, if any. */
  parent?: string;
  blocks: RulesBlock[];
  /** The section's words without formatting, for search. */
  text: string;
}

export interface RulesIndex {
  version: 1;
  source: { repo: string; path: string };
  sections: RulesSection[];
  /** Keyword → the section it links to. */
  keywords: Record<string, string>;
}

export const RULES_SOURCE = { repo: "AshtonWooster/LoR_PMTTRPG", path: "Rules/Rules.md" };

/** Headings that are a table of contents or a list of names, not rules. */
const SKIP_SECTIONS = new Set(["Index", "Credits"]);
/** Headings that are fine to read but would make poor links. */
const NOT_KEYWORDS = new Set([
  "On Your Turn",
  "Creating a Weapon",
  "Creating Pages",
  "Character Stats by Rank",
  "Proficiency Counts by Rank",
  "Max Costs Table",
  "Finishing Touches",
  "Modifying Pages",
  "Cost",
  "Tools",
  "Abilities",
  "Dice",
  "Item",
  "Hand",
  "Other",
  "Placeholder",
  "Small",
  "Medium",
  "Heavy",
  "Offensive",
  "Defensive",
  "Movement",
]);
/** Words the app writes that mean a section the ruleset names differently. */
const ALIASES: Record<string, string> = {
  Clash: "Dice Clashing",
  Stagger: "Staggered",
  "Knock Out": "Knocked Out",
  Dead: "Knocked Out",
  Draw: "Drawing",
  Discard: "Discarding",
  Rest: "Resting",
  "Combat Page": "Combat Pages",
  "Story Roll": "Story Rolls",
};

/** GitHub's heading anchor: lower case, punctuation dropped, spaces to dashes. */
export function slug(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

// ---- Inline text ----

/** Bold, italics (with *), `code`; Markdown links keep only their words; anything else is text. */
export function parseRulesInline(src: string): RulesInline[] {
  const out: RulesInline[] = [];
  let text = "";
  const flush = () => {
    if (text) out.push({ t: "text", text });
    text = "";
  };
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^`([^`]+)`/))) {
      flush();
      out.push({ t: "code", text: m[1] });
    } else if ((m = rest.match(/^\*\*(.+?)\*\*/))) {
      flush();
      out.push({ t: "b", c: parseRulesInline(m[1]) });
    } else if ((m = rest.match(/^\*([^*\s][^*]*?)\*/))) {
      flush();
      out.push({ t: "i", c: parseRulesInline(m[1]) });
    } else if ((m = rest.match(/^\[([^\]]+)\]\([^)]*\)/))) {
      flush();
      out.push(...parseRulesInline(m[1]));
    } else {
      text += src[i];
      i++;
      continue;
    }
    i += m[0].length;
  }
  flush();
  return out;
}

export function inlineText(parts: RulesInline[]): string {
  return parts.map((p) => (p.t === "text" || p.t === "code" ? p.text : inlineText(p.c))).join("");
}

function blocksText(blocks: RulesBlock[]): string {
  return blocks
    .map((b) => {
      switch (b.t) {
        case "p":
          return inlineText(b.c);
        case "quote":
          return blocksText(b.c);
        case "list":
          return b.items.map((it) => [inlineText(it.c), blocksText(it.sub)].filter(Boolean).join(" ")).join(" ");
        case "table":
          return [b.head, ...b.rows].map((r) => r.map(inlineText).join(" ")).join(" ");
      }
    })
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

// ---- Blocks ----

const indentOf = (line: string) => line.match(/^\s*/)![0].replace(/\t/g, "    ").length;
const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const isTable = (line: string) => /^\s*\|/.test(line);
const isImage = (line: string) => /^\s*!\[[^\]]*\]\([^)]*\)\s*$/.test(line);

function tableCells(line: string): string[] {
  const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
  return cells.map((c) => c.trim());
}

/** A section's Markdown as blocks. Each `>` line is its own paragraph inside the quote. */
export function parseRulesBlocks(src: string): RulesBlock[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: RulesBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || isImage(line) || /^\s*(---+|\*\*\*+)\s*$/.test(line)) {
      i++;
    } else if (/^\s*>/.test(line) && !LIST_ITEM.test(line)) {
      const paras: RulesBlock[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        const t = lines[i].replace(/^\s*>\s?/, "").trim();
        if (t) paras.push({ t: "p", c: parseRulesInline(t) });
        i++;
      }
      if (paras.length) out.push({ t: "quote", c: paras });
    } else if (isTable(line)) {
      const rows: string[][] = [];
      while (i < lines.length && isTable(lines[i])) {
        const cells = tableCells(lines[i]);
        if (!cells.every((c) => /^:?-+:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head = [], ...body] = rows;
      const width = head.length;
      const fit = (r: string[]) => Array.from({ length: width }, (_, k) => parseRulesInline(r[k] ?? ""));
      out.push({ t: "table", head: fit(head), rows: body.map(fit) });
    } else if (LIST_ITEM.test(line)) {
      const start = i;
      // The list runs until a line that's neither an item, indented under one, nor blank before more of it.
      while (i < lines.length) {
        const l = lines[i];
        if (LIST_ITEM.test(l) || (l.trim() && indentOf(l) > 0)) i++;
        else if (!l.trim() && i + 1 < lines.length && (LIST_ITEM.test(lines[i + 1]) || (lines[i + 1].trim() && indentOf(lines[i + 1]) > 0))) i++;
        else break;
      }
      out.push(parseList(lines.slice(start, i)));
    } else {
      const para: string[] = [];
      while (i < lines.length && lines[i].trim() && !/^\s*>/.test(lines[i]) && !isTable(lines[i]) && !LIST_ITEM.test(lines[i]) && !isImage(lines[i])) {
        para.push(lines[i].trim());
        i++;
      }
      out.push({ t: "p", c: parseRulesInline(para.join(" ")) });
    }
  }
  return out;
}

/** A list and what's indented under its items: deeper items make a list inside the item. */
function parseList(lines: string[]): RulesBlock {
  const first = lines.find((l) => LIST_ITEM.test(l))!;
  const base = indentOf(first);
  const ordered = /^\s*\d/.test(first);
  const items: RulesListItem[] = [];
  let under: string[] = [];
  const close = () => {
    const it = items[items.length - 1];
    if (it && under.length) {
      const shift = Math.min(...under.filter((l) => l.trim()).map(indentOf));
      it.sub = parseRulesBlocks(under.map((l) => (l.trim() ? l.slice(Math.min(shift, indentOf(l))) : l)).join("\n"));
    }
    under = [];
  };
  for (const l of lines) {
    const m = l.match(LIST_ITEM);
    if (m && indentOf(l) <= base) {
      close();
      items.push({ c: parseRulesInline(m[3].trim()), sub: [] });
    } else {
      under.push(l);
    }
  }
  close();
  return { t: "list", ordered, items };
}

// ---- The whole ruleset ----

/** Strips "Step 4: " and "1: " from a title, and the colon after "Movement:". */
function keywordOf(title: string): string {
  return title
    .replace(/^Step \d+:\s*/, "")
    .replace(/^\d+:\s*/, "")
    .replace(/:\s*$/, "")
    .trim();
}

/** "Story Rolls" → "Story Roll", "Proficiencies" → "Proficiency"; undefined when it isn't plural. */
function singular(word: string): string | undefined {
  if (/ies$/.test(word)) return word.replace(/ies$/, "y");
  if (/[^siu]s$/.test(word)) return word.slice(0, -1);
  return undefined;
}

/** Splits the ruleset into sections at its headings, parses each, and picks out the keywords. */
export function buildRulesIndex(markdown: string): RulesIndex {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const raw: { title: string; level: number; body: string[] }[] = [];
  for (const line of lines) {
    const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) raw.push({ title: h[2].trim(), level: h[1].length, body: [] });
    else raw[raw.length - 1]?.body.push(line);
  }
  const sections: RulesSection[] = [];
  const used = new Map<string, number>();
  const stack: RulesSection[] = [];
  let skipping = false;
  for (const r of raw) {
    if (r.level === 1) continue;
    if (r.level === 2) skipping = SKIP_SECTIONS.has(r.title);
    if (skipping) continue;
    let id = slug(r.title);
    const n = used.get(id) ?? 0;
    used.set(id, n + 1);
    if (n) id = `${id}-${n}`;
    while (stack.length && stack[stack.length - 1].level >= r.level) stack.pop();
    const parent = stack[stack.length - 1];
    const blocks = parseRulesBlocks(r.body.join("\n"));
    const s: RulesSection = { id, title: r.title, level: r.level, act: r.level === 2 ? id : (stack[0]?.act ?? id), blocks, text: blocksText(blocks) };
    if (parent) s.parent = parent.id;
    sections.push(s);
    stack.push(s);
  }

  const keywords: Record<string, string> = {};
  const add = (term: string, id: string, plural: boolean) => {
    const k = keywordOf(term);
    if (!k || NOT_KEYWORDS.has(k) || k.length < 3 || /^\d/.test(k) || keywords[k]) return;
    keywords[k] = id;
    const one = plural ? singular(k) : undefined;
    if (one && !keywords[one] && !NOT_KEYWORDS.has(one)) keywords[one] = id;
  };
  // Headings first: "Advantage & Disadvantage" gives both words. Character creation's steps are
  // instructions to read in order, not terms a Page or the log would use.
  const terms = sections.filter((s) => s.level > 2 && !/^Step \d/.test(s.title) && !sectionPath({ sections } as RulesIndex, s.id).some((p) => /^step-\d/.test(p.id)));
  for (const s of terms) for (const part of s.title.split(/\s+&\s+/)) add(part, s.id, true);
  // Then the terms a list defines: "- **Fortitude**", "- **1: Despair**".
  for (const s of terms) {
    const visit = (blocks: RulesBlock[]) => {
      for (const b of blocks) {
        if (b.t === "quote") visit(b.c);
        if (b.t !== "list") continue;
        for (const it of b.items) {
          if (it.c.length === 1 && it.c[0].t === "b") add(inlineText(it.c[0].c), s.id, false);
          visit(it.sub);
        }
      }
    };
    visit(s.blocks);
  }
  for (const [alias, title] of Object.entries(ALIASES)) {
    const to = keywords[title] ?? sections.find((s) => s.title === title)?.id;
    if (to && !keywords[alias]) keywords[alias] = to;
  }
  return { version: 1, source: RULES_SOURCE, sections, keywords };
}

// ---- Using the index ----

export function sectionById(index: RulesIndex, id: string): RulesSection | undefined {
  return index.sections.find((s) => s.id === id);
}

/** "Act 8: Combat › Panic › Panic Types": where a section sits. */
export function sectionPath(index: RulesIndex, id: string): RulesSection[] {
  const out: RulesSection[] = [];
  let s = sectionById(index, id);
  while (s) {
    out.unshift(s);
    s = s.parent ? sectionById(index, s.parent) : undefined;
  }
  return out;
}

/** The Act a section is in (an Act is in itself), so the reference can show the whole Act on one page. */
export function actOf(index: RulesIndex, id: string): RulesSection | undefined {
  const path = sectionPath(index, id);
  return path.find((s) => s.level <= 2) ?? path[0];
}

export interface RulesHit {
  section: RulesSection;
  act: RulesSection | undefined;
  score: number;
}

/**
 * Sections matching every word of the search, best first: a title that is the search, then one
 * that starts with it, then one that has every word, then a keyword that leads there, then the text.
 */
export function searchRules(index: RulesIndex, query: string, limit = 30): RulesHit[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!q) return [];
  const words = q.split(" ");
  const viaKeyword = new Set(Object.entries(index.keywords).filter(([k]) => k.toLowerCase().includes(q)).map(([, id]) => id));
  const hits: RulesHit[] = [];
  for (const s of index.sections) {
    const title = s.title.toLowerCase();
    const all = `${title} ${s.text.toLowerCase()}`;
    const inTitle = words.every((w) => title.includes(w));
    if (!inTitle && !viaKeyword.has(s.id) && !words.every((w) => all.includes(w))) continue;
    const score =
      (title === q || keywordOf(s.title).toLowerCase() === q ? 1000 : 0) +
      (title.startsWith(q) || keywordOf(s.title).toLowerCase().startsWith(q) ? 400 : 0) +
      (inTitle ? 200 : 0) +
      (viaKeyword.has(s.id) ? 100 : 0) +
      Math.min(50, words.reduce((n, w) => n + all.split(w).length - 1, 0)) +
      // A deeper heading is more specific, so it wins a tie with the Act around it.
      s.level;
    hits.push({ section: s, act: sectionById(index, s.act), score });
  }
  return hits.sort((a, b) => b.score - a.score || index.sections.indexOf(a.section) - index.sections.indexOf(b.section)).slice(0, limit);
}

/** A piece of text, and what it links to if it's a keyword. */
export interface Linked {
  text: string;
  to?: string;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const patternCache = new WeakMap<Record<string, string>, RegExp>();

/**
 * Splits text at its keywords (as written, in capitals: "Knocked Out", "Panicking", "2 Upkeeps").
 * The longest keyword wins ("Stagger Resist" over "Stagger"), and each target is linked once, at
 * its first mention, so a long paragraph doesn't turn into a wall of links.
 */
export function linkKeywords(text: string, keywords: Record<string, string>): Linked[] {
  const terms = Object.keys(keywords);
  if (!text || !terms.length) return text ? [{ text }] : [];
  let re = patternCache.get(keywords);
  if (!re) {
    const alts = terms.sort((a, b) => b.length - a.length).map(escapeRe).join("|");
    re = new RegExp(`(?<![\\p{L}\\p{N}])(${alts})(?:s|es|d|ed|ing|king|ked|'s)?(?![\\p{L}\\p{N}])`, "gu");
    patternCache.set(keywords, re);
  }
  const out: Linked[] = [];
  const seen = new Set<string>();
  let last = 0;
  for (const m of text.matchAll(re)) {
    const to = keywords[m[1]];
    if (seen.has(to)) continue;
    seen.add(to);
    if (m.index! > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: m[0], to });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** The game's status effects as keywords, linked as "effect:<id>"; they win over the ruleset's. */
export function withEffectKeywords(keywords: Record<string, string>, effects: Record<string, { name: string; kind: string }>): Record<string, string> {
  const out = { ...keywords };
  for (const [id, def] of Object.entries(effects)) {
    const name = def.name.trim();
    if (def.kind === "status" && name.length >= 3) out[name] = `effect:${id}`;
  }
  return out;
}

/** The first words of a rule for the quick look beside a tapped keyword, cut at a word near `max` characters. */
export function peekText(text: string, max = 320): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 40)).replace(/[,;:.\s]+$/, "") + "…";
}
