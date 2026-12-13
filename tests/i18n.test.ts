// Translations (src/i18n): every key the screens use is in the English file, and every language
// file only uses English's keys and values. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { en } from "../src/i18n/en.ts";
import { fill, placeholders, translate } from "../src/i18n/translate.ts";

const EN = en as Record<string, string>;
const base = (k: string) => k.replace(/_(zero|one|two|few|many|other)$/, "");
const known = new Set(Object.keys(EN).map(base));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sources(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
}

test("every t(\"key\") in the app is in the English file", () => {
  const missing: string[] = [];
  const prefixes = new Set<string>();
  for (const file of sources("src")) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/\bt\(\s*"([a-zA-Z]+\.[a-zA-Z.]+)"/g)) if (!known.has(m[1])) missing.push(`${file}: ${m[1]}`);
    // Keys built from a value, like t(`phase.${phase}`): the prefix must have keys.
    for (const m of text.matchAll(/\bt\(\s*`([a-zA-Z]+\.(?:[a-zA-Z]+\.)*)\$\{/g)) prefixes.add(m[1]);
  }
  assert.deepEqual(missing, []);
  for (const p of prefixes) assert.ok([...known].some((k) => k.startsWith(p)), `no keys start with ${p}`);
});

test("the built-from-a-value keys cover every value", () => {
  for (const phase of ["resolve", "upkeep", "actions", "endstep"]) assert.ok(`phase.${phase}` in EN, phase);
  for (const side of ["player", "enemy", "ally"]) assert.ok(`play.side.${side}` in EN, side);
  for (const k of ["slash", "pierce", "blunt", "block", "evade"]) assert.ok(`dice.kind.${k}` in EN, k);
  for (const k of ["melee", "ranged", "massSummation", "massIndividual", "instant"]) assert.ok(`pageType.${k}` in EN, k);
  for (const k of ["I", "S", "W", "A", "AU", "P", "PS"]) assert.ok(`panel.${k}` in EN && `play.info.${k}` in EN, k);
});

test("plural forms come in pairs with the same values", () => {
  for (const k of Object.keys(EN).filter((x) => x.endsWith("_one"))) {
    const other = `${base(k)}_other`;
    assert.ok(other in EN, `${k} has no ${other}`);
    assert.deepEqual(placeholders(EN[k]), placeholders(EN[other]), k);
  }
});

test("language files only use English's keys, with the same values to fill", () => {
  let dir: string[] = [];
  try {
    dir = readdirSync("src/i18n/locales").filter((f) => f.endsWith(".json"));
  } catch {
    // No languages yet.
  }
  for (const f of dir) {
    const lang = JSON.parse(readFileSync(join("src/i18n/locales", f), "utf8")) as Record<string, unknown>;
    for (const [k, v] of Object.entries(lang)) {
      assert.equal(typeof v, "string", `${f}: ${k}`);
      assert.ok(known.has(base(k)), `${f}: unknown key ${k}`);
      const source = EN[k] ?? EN[`${base(k)}_other`];
      const allowed = new Set(placeholders(source));
      for (const p of placeholders(v as string)) assert.ok(allowed.has(p), `${f}: ${k} fills {${p}}, which English doesn't give`);
    }
  }
});

test("lookup: the picked language, then English, then the key; values filled; plurals picked", () => {
  const de = { "common.cancel": "Abbrechen", "ruler.tiles_one": "{n} Feld", "ruler.tiles_other": "{n} Felder" };
  assert.equal(translate(de, EN, "de", "common.cancel"), "Abbrechen");
  assert.equal(translate(de, EN, "de", "common.close"), "Close");
  assert.equal(translate({}, EN, "en", "no.such.key"), "no.such.key");
  assert.equal(translate({}, EN, "en", "common.round", { n: 3 }), "Round 3");
  assert.equal(translate({}, EN, "en", "ruler.tiles", { n: 1 }), "1 tile");
  assert.equal(translate({}, EN, "en", "ruler.tiles", { n: 4 }), "4 tiles");
  assert.equal(translate(de, EN, "de", "ruler.tiles", { n: 1 }), "1 Feld");
  assert.equal(translate(de, EN, "de", "ruler.tiles", { n: 2 }), "2 Felder");
  // A language with more plural forms than it translated falls back to _other.
  assert.equal(translate({}, EN, "pl", "ruler.tiles", { n: 5 }), "5 tiles");
  assert.equal(fill("{a} and {b}", { a: 1 }), "1 and {b}");
});
