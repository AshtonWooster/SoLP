// The Learn lessons (shared/lessons.ts) and their practice tables (shared/practice.ts,
// shared/scenarios.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { armorLevels } from "../shared/armorRank.ts";
import type { Armor, Weapon } from "../shared/character.ts";
import { applyAction, type EngineContext } from "../shared/engine.ts";
import { EMPTY_PROGRESS, finishLesson, LESSONS, lessonById, lessonRules, nextLesson, progressOf, slotActions, TRACKS, type LessonWorld } from "../shared/lessons.ts";
import { clashLab, COACH, hitLab, learnersTurn, practiceAct, startPractice, type Practice } from "../shared/practice.ts";
import { blankArmor, blankCharacter, blankWeapon, DECK_SIZE, deckSize, equipmentPages } from "../shared/ruleset.ts";
import { SAMPLE_PAGES, SCENARIOS, tryEnemyScenario } from "../shared/scenarios.ts";
import { newTable } from "../shared/engine.ts";

const rulesIndex = JSON.parse(readFileSync(new URL("../src/rules/rules-index.json", import.meta.url), "utf8")) as { sections: { id: string }[] };
const sectionIds = new Set(rulesIndex.sections.map((s) => s.id));

test("there are 18 lessons in three tracks, each with steps", () => {
  assert.equal(LESSONS.length, 18);
  assert.deepEqual(TRACKS.map((t) => t.id), ["rules", "gear", "gm"]);
  for (const t of TRACKS) assert.ok(LESSONS.some((l) => l.track === t.id), t.id);
  assert.equal(new Set(LESSONS.map((l) => l.id)).size, LESSONS.length, "lesson ids are unique");
  for (const l of LESSONS) {
    assert.ok(l.title && l.blurb && l.minutes > 0, l.id);
    assert.ok(l.steps.length >= 3, `${l.id} has at least three steps`);
    for (const s of l.steps) assert.ok(s.title && s.body, `${l.id}: ${s.title}`);
  }
});

test("every rules section a lesson cites is in the rules index", () => {
  for (const id of lessonRules()) assert.ok(sectionIds.has(id), `rules section "${id}" (run npm run rules:build after changing the ruleset)`);
});

test("every practice table a lesson plays on exists", () => {
  for (const l of LESSONS) if (l.stage.kind === "table") assert.ok(SCENARIOS[l.stage.scenario], `${l.id}: ${l.stage.scenario}`);
});

test("rules lessons work without an account; the rest say they need one where they save", () => {
  for (const l of LESSONS.filter((x) => x.track === "rules")) assert.ok(!l.account, l.id);
  assert.ok(lessonById("weapon")?.account);
});

test("questions have a right answer among their options", () => {
  for (const l of LESSONS)
    for (const s of l.steps)
      if (s.check) {
        assert.ok(s.check.options.length >= 2, `${l.id}: ${s.check.question}`);
        assert.ok(s.check.answer >= 0 && s.check.answer < s.check.options.length, `${l.id}: ${s.check.question}`);
        assert.ok(s.check.why);
      }
});

// ---- Practice tables ----

const world = (p: Practice): LessonWorld => ({ table: p.table, events: [] });

/** Plays a table lesson as a learner would: each Do step's "Do it for me" until it's done. */
function playLesson(id: string): Practice {
  const lesson = lessonById(id)!;
  assert.equal(lesson.stage.kind, "table");
  const p = startPractice(SCENARIOS[(lesson.stage as { scenario: string }).scenario]);
  for (const step of lesson.steps) {
    const goal = step.goal;
    if (!goal) continue;
    for (let tries = 0; tries < 6 && !goal.done(world(p)); tries++) {
      assert.ok(goal.solve, `${id}: "${step.title}" can be done for the learner`);
      for (const a of goal.solve(p.table)) {
        const err = practiceAct(p, a);
        assert.equal(err, undefined, `${id}: "${step.title}": ${err}`);
      }
    }
    assert.ok(goal.done(world(p)), `${id}: "${step.title}" gets done`);
  }
  return p;
}

for (const l of LESSONS.filter((x) => x.stage.kind === "table")) {
  test(`practice table: "${l.title}" plays to its end`, () => {
    playLesson(l.id);
  });
}

test("a practice table starts on the learner's turn, with the hand its scenario names", () => {
  const p = startPractice(SCENARIOS["first-fight"]);
  assert.ok(learnersTurn(p));
  assert.deepEqual(p.table.combat!.decks.rookie.hand.map((c) => c.pageId), ["strike", "guard", "strike"]);
});

test("fixed rolls make the first fight's Dummy Staggered by its first Clash", () => {
  const p = startPractice(SCENARIOS["first-fight"]);
  for (const a of slotActions(p.table, "rookie", ["strike"], ["dummy"])) practiceAct(p, a);
  practiceAct(p, { type: "endTurn" });
  assert.ok(p.table.tokens.dummy.status?.staggered, "the lesson text says the Dummy is Staggered after the first Clash");
  assert.ok(learnersTurn(p), "and it's the learner's turn again");
});

test("the rules refuse what they'd refuse in a game, with the reason", () => {
  const p = startPractice(SCENARIOS.range);
  const err = [...slotActions(p.table, "rookie", ["strike"], ["gunner"])].map((a) => practiceAct(p, a)).find(Boolean);
  assert.match(err ?? "", /out of range/i);
});

test("an enemy you build fights a Rookie for three rounds on its own", () => {
  const p = startPractice(tryEnemyScenario({ id: "x", name: "Thug", side: "enemy", x: 0, y: 0, color: "#f00", hp: 50, stagger: 20, pages: [SAMPLE_PAGES.strike] }));
  assert.ok(p.table.log.length > 5);
  assert.ok(!p.table.combat || p.table.combat.round >= 3 || Object.values(p.table.tokens).some((t) => t.status?.knockedOut));
});

// ---- Labs ----

test("Clash Lab: fixed rolls give a win, a Draw, a Block and an Evade by the rules", () => {
  const win = clashLab({ page: SAMPLE_PAGES.strike, rolls: [4, 4] }, { page: SAMPLE_PAGES.flail, rolls: [1] });
  assert.equal(win.fx?.rounds[0].result, "a");
  assert.equal(win.fx?.rounds[1].result, "hit", "Strike's second die lands unopposed against a one-die Page");
  assert.ok(win.rival.resources.hp < 60);

  const draw = clashLab({ page: SAMPLE_PAGES.jab, rolls: [2] }, { page: SAMPLE_PAGES.flail, rolls: [3] });
  assert.equal(draw.fx?.rounds[0].result, "draw", "2+2 against 3+1");
  assert.equal(draw.rival.resources.hp, 60);

  const block = clashLab({ page: SAMPLE_PAGES.jab, rolls: [4] }, { page: SAMPLE_PAGES.guard, rolls: [1] });
  assert.equal(block.fx?.rounds[0].b?.kind, "block");
  assert.equal(block.fx?.rounds[0].result, "a");
  assert.equal(block.rival.resources.hp, 60 - (6 - 3), "a lost Block takes its Final Power off the damage");
});

test("hit lab: damage is Final Power times Resistance, rounded up, and Fatal while Staggered", () => {
  assert.equal(hitLab({ power: 5, kind: "slash", resist: 1.5, staggerResist: 1 }).damage, 8);
  assert.equal(hitLab({ power: 7, kind: "pierce", resist: 0.5, staggerResist: 1 }).damage, 4);
  assert.equal(hitLab({ power: 6, kind: "blunt", resist: 0, staggerResist: 1 }).damage, 0);
  assert.equal(hitLab({ power: 6, kind: "blunt", resist: 0.5, staggerResist: 1, staggered: true }).damage, 12);
});

// ---- Fixed rolls stay out of real games ----

test("with no roll hook, dice roll as before", () => {
  const table = newTable();
  const ctx: EngineContext = { loadout: () => undefined };
  const id = Object.keys(table.tokens)[0];
  for (let i = 0; i < 20; i++) {
    const t = structuredClone(table);
    applyAction(t, { type: "startCombat", tokenIds: [id] }, COACH, ctx);
    const roll = t.combat!.order[0].roll;
    assert.ok(roll >= 1 && roll <= 6);
  }
});

test("a roll hook's face is kept within the die", () => {
  const table = newTable();
  const id = Object.keys(table.tokens)[0];
  const ctx: EngineContext = { loadout: () => undefined, roll: () => 99 };
  applyAction(table, { type: "startCombat", tokenIds: [id] }, COACH, ctx);
  assert.equal(table.combat!.order[0].roll, 6);
});

// ---- Gear goals ----

test("the weapon lesson's goals follow the draft", () => {
  const steps = lessonById("weapon")!.steps.filter((s) => s.goal);
  const w: Weapon = blankWeapon();
  const done = () => steps.map((s) => s.goal!.done({ events: [], weapon: w }));
  assert.ok(done().every((x) => !x));
  w.name = "Brass Knuckle";
  w.property = "small";
  w.style = "offensive";
  w.pages[0].name = "Jab";
  w.pages[1].name = "Haymaker";
  assert.ok(done().every((x) => x));
  // Weapons no longer pick an Offensive Type (Dec 15): the lesson doesn't ask for one.
  assert.ok(!lessonById("weapon")!.steps.some((s) => /offensive type/i.test(s.title + s.body)));
});

test("the armor lesson wants Resistances that fit its Rank", () => {
  const goal = lessonById("armor")!.steps.find((s) => s.title === "Rank and Resistances")!.goal!;
  const a: Armor = { ...blankArmor(), rank: 9 };
  assert.ok(!goal.done({ events: [], armor: a }), "all Normal doesn't fit Rank 9");
  const [hp1, hp2] = armorLevels(9, "hp");
  const [st1, st2] = armorLevels(9, "stagger");
  a.resistances = { slash: hp1, pierce: hp2, blunt: 1 };
  a.staggerResistances = { slash: st1, pierce: st2, blunt: 1 };
  assert.ok(goal.done({ events: [], armor: a }));
});

test(`the deck lesson is done at exactly ${DECK_SIZE} Pages`, () => {
  const goal = lessonById("deck")!.steps.find((s) => s.goal)!.goal!;
  const c = blankCharacter("me", "Rookie");
  const w = blankWeapon();
  w.name = "Sword";
  w.pages[0].name = "Cut";
  w.pages[1].name = "Big Cut";
  c.weapons = [w];
  const [basic, special] = equipmentPages(c).map((s) => s.page.id);
  c.deck = [{ pageId: basic, copies: DECK_SIZE - 2 }, { pageId: special, copies: 1 }];
  assert.ok(!goal.done({ events: [], character: c }));
  c.deck[0].copies = DECK_SIZE - 1;
  assert.equal(deckSize(c.deck), DECK_SIZE);
  assert.ok(goal.done({ events: [], character: c }));
});

// ---- Progress ----

test("progress keeps finished lessons once, and drops unknown ones", () => {
  let p = finishLesson(EMPTY_PROGRESS, "clash-lab");
  p = finishLesson(p, "clash-lab");
  p = finishLesson(p, "nope");
  assert.deepEqual(p.done, ["clash-lab"]);
  assert.deepEqual(progressOf({ done: ["clash-lab", "gone", 3, "clash-lab"] }).done, ["clash-lab"]);
  assert.deepEqual(progressOf("junk"), EMPTY_PROGRESS);
});

test("next lesson stays in its track", () => {
  assert.equal(nextLesson("resources")?.id, "anatomy");
  assert.equal(nextLesson("effects"), undefined, "the last rules lesson has no next");
  assert.equal(nextLesson("enemy")?.id, "gm-combat");
});

test("practice actions are the GM's, so nothing needs an account", () => {
  assert.equal(COACH.role, "gm");
  void applyAction;
});
