import assert from "node:assert/strict";
import { test } from "node:test";
import { RULES_TIPS, rulesTipsOn, tipsBetween, tipToShow } from "../shared/rulesTips.ts";
import { SWITCHES, newGameSettings } from "../shared/gameSettings.ts";
import { clashLab } from "../shared/practice.ts";
import { LESSONS } from "../shared/lessons.ts";
import { SAMPLE_PAGES } from "../shared/scenarios.ts";
import type { GameDoc, TableState } from "../shared/types.ts";
import { readFileSync } from "node:fs";

const game = (settings: Record<string, unknown> = {}) => ({ settings }) as unknown as GameDoc;

function withStatus(t: TableState, id: string, status: Record<string, unknown>): TableState {
  return { ...t, tokens: { ...t.tokens, [id]: { ...t.tokens[id], status: { ...t.tokens[id].status, ...status } } } };
}

test("Rules tips during play is off by default, and in a new game", () => {
  const s = SWITCHES.find((x) => x.key === "rulesTips");
  assert.ok(s);
  assert.equal(s.defaultOn, false);
  assert.equal(rulesTipsOn(undefined), false);
  assert.equal(rulesTipsOn(game()), false);
  assert.equal(rulesTipsOn(game(newGameSettings() as Record<string, unknown>)), false);
  assert.equal(rulesTipsOn(game({ rulesTips: true })), true);
});

test("a Clash that just played is a clash tip", () => {
  const lab = clashLab({ page: SAMPLE_PAGES.strike, rolls: [4, 4] }, { page: SAMPLE_PAGES.flail, rolls: [1] });
  assert.deepEqual(tipsBetween(lab.before, lab.table), ["clash"]);
  // Nothing new: no tip.
  assert.deepEqual(tipsBetween(lab.table, lab.table), []);
  // The screen's first snapshot has nothing before it: no tip for what already happened.
  assert.deepEqual(tipsBetween(undefined, lab.table), []);
});

test("a new Stagger or Panic is a tip; one that was already there isn't", () => {
  const { before } = clashLab({ page: SAMPLE_PAGES.strike, rolls: [4, 4] }, { page: SAMPLE_PAGES.flail, rolls: [1] });
  const staggered = withStatus(before, "rival", { staggered: true });
  assert.deepEqual(tipsBetween(before, staggered), ["stagger"]);
  assert.deepEqual(tipsBetween(staggered, staggered), []);
  const both = withStatus(staggered, "you", { panic: true });
  assert.deepEqual(tipsBetween(staggered, both), ["panic"]);
});

test("no tip shows while the setting is off", () => {
  assert.equal(tipToShow(game(), ["clash", "stagger"], []), null);
  assert.equal(tipToShow(game({ rulesTips: false }), ["panic"], []), null);
});

test("on, each tip shows once per device", () => {
  const on = game({ rulesTips: true });
  assert.equal(tipToShow(on, ["clash", "stagger"], [])?.kind, "clash");
  assert.equal(tipToShow(on, ["clash", "stagger"], ["clash"])?.kind, "stagger");
  assert.equal(tipToShow(on, ["clash"], ["clash"]), null);
  assert.equal(tipToShow(on, [], []), null);
});

test("every tip links to a real lesson and rules section", () => {
  const ids = new Set<string>();
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === "object") {
      const o = x as Record<string, unknown>;
      if (typeof o.id === "string") ids.add(o.id);
      Object.values(o).forEach(walk);
    }
  };
  walk(JSON.parse(readFileSync(new URL("../src/rules/rules-index.json", import.meta.url), "utf8")));
  for (const tip of Object.values(RULES_TIPS)) {
    assert.ok(LESSONS.some((l) => l.id === tip.lesson), `${tip.kind} lesson ${tip.lesson}`);
    assert.ok(ids.has(tip.rule), `${tip.kind} rule ${tip.rule}`);
  }
});
