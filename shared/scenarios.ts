// The practice tables the Learn lessons play on (shared/practice.ts), and the sample Pages they use.
// Rolls that a lesson's text depends on are fixed; everything else is rolled for real.
import type { Dice, DiceKind, Page } from "./character.ts";
import type { EffectDef } from "./effects.ts";
import type { PracticeToken, Scenario } from "./practice.ts";

const die = (id: string, kind: DiceKind, sides: number, basePower: number, counter = false): Dice => ({ id, kind, counter, sides, basePower });

/** Sample Pages, in the size a Rank 9 character starts with. */
export const SAMPLE_PAGES = {
  strike: { id: "strike", name: "Strike", kind: "basic", cost: 1, type: "melee", effect: "", dice: [die("strike-1", "slash", 4, 2), die("strike-2", "slash", 4, 1)] },
  guard: { id: "guard", name: "Guard", kind: "basic", cost: 1, type: "melee", effect: "", dice: [die("guard-1", "block", 4, 2), die("guard-2", "evade", 4, 1)] },
  lunge: { id: "lunge", name: "Lunge", kind: "basic", cost: 2, type: "melee", effect: "", dice: [die("lunge-1", "pierce", 6, 2), die("lunge-2", "pierce", 4, 2)] },
  crush: { id: "crush", name: "Crush", kind: "special", cost: 2, type: "melee", effect: "", dice: [die("crush-1", "blunt", 6, 3), die("crush-2", "blunt", 4, 2)] },
  parry: { id: "parry", name: "Parry and Riposte", kind: "special", cost: 1, type: "melee", effect: "", dice: [die("parry-1", "slash", 4, 2), die("parry-2", "block", 4, 2, true)] },
  shot: { id: "shot", name: "Snap Shot", kind: "basic", cost: 1, type: "ranged", effect: "", dice: [die("shot-1", "pierce", 4, 2), die("shot-2", "pierce", 4, 1)] },
  sweep: { id: "sweep", name: "Wide Sweep", kind: "special", cost: 3, type: "massSummation", effect: "", dice: [die("sweep-1", "slash", 4, 2), die("sweep-2", "slash", 4, 2)] },
  storm: { id: "storm", name: "Blade Storm", kind: "special", cost: 3, type: "massIndividual", effect: "", dice: [die("storm-1", "slash", 4, 2), die("storm-2", "blunt", 4, 1)] },
  cut: { id: "cut", name: "Opening Cut", kind: "special", cost: 1, type: "melee", effect: "On hit: inflict 2 Bleed.", dice: [{ ...die("cut-1", "slash", 4, 2), effectIds: ["lesson:bleed-on-hit"] }, die("cut-2", "slash", 4, 1)] },
  flail: { id: "flail", name: "Flail", kind: "basic", cost: 0, type: "melee", effect: "", dice: [die("flail-1", "blunt", 4, 1)] },
  jab: { id: "jab", name: "Jab", kind: "basic", cost: 1, type: "melee", effect: "", dice: [die("jab-1", "blunt", 4, 2)] },
} satisfies Record<string, Page>;

/** Effects the practice Pages use besides the built-in ones. */
export const LESSON_EFFECTS: Record<string, EffectDef> = {
  "lesson:bleed-on-hit": {
    name: "Inflict Bleed",
    kind: "die",
    decay: "none",
    rules: [{ id: "r1", when: "hit", checks: [], actions: [{ kind: "give", target: { who: "them" }, amount: { kind: "number", n: 2 }, effectId: "preset:bleed" }] }],
  },
};

const GOLD = "#e0b84f";
const RED = "#d9534f";
const GREY = "#8a8f98";

/** The learner's character: a fresh Rank 9 Fixer. */
export function rookie(extra: Partial<PracticeToken> = {}): PracticeToken {
  return {
    id: "rookie",
    name: "Rookie",
    side: "player",
    x: 1,
    y: 1,
    color: GOLD,
    hp: 40,
    stagger: 20,
    light: 3,
    justice: 1,
    rank: 9,
    stats: { fortitude: 1, prudence: 1, justice: 1, temperance: 1, insight: 3, thievery: 1, endurance: 1, intelligence: 1, charisma: 1, medicine: 0, smithing: 0 },
    pages: [SAMPLE_PAGES.strike, SAMPLE_PAGES.guard],
    ...extra,
  };
}

function dummy(id: string, name: string, x: number, y: number, extra: Partial<PracticeToken> = {}): PracticeToken {
  return { id, name, side: "enemy", x, y, color: RED, hp: 24, stagger: 10, light: 3, justice: 0, pages: [SAMPLE_PAGES.flail], ...extra };
}

const maps = (name: string, width: number, height: number) => ({ name, width, height });

export const SCENARIOS: Record<string, Scenario> = {
  // Lesson 5: Speed decides the order; slotting on a die that holds a Page starts a Clash.
  speed: {
    id: "speed",
    map: maps("Speed drill", 6, 4),
    tokens: [
      rookie({ x: 2, y: 1, hand: ["strike", "guard", "strike"] }),
      dummy("fast", "Quick Dummy", 3, 1, { justice: 2, color: RED }),
      dummy("slow", "Slow Dummy", 3, 2, { color: GREY }),
    ],
    learner: ["rookie"],
    plans: { fast: { kind: "attack", target: "rookie" }, slow: { kind: "wait" } },
    rolls: { "fast:speed": [5], "rookie:speed": [2], "slow:speed": [1], "rookie:die": [4, 4, 4, 4], "fast:die": [1, 1] },
    combat: true,
  },

  // Lesson 6: a whole fight, start to finish, against a Dummy that's sure to lose.
  "first-fight": {
    id: "first-fight",
    map: maps("Training floor", 6, 4),
    // Only the opening hand holds a Guard: every Page drawn after it is a Strike, so "Strike the Dummy
    // again" is always possible (a shuffled deck could deal nothing but Guards).
    tokens: [rookie({ x: 2, y: 1, hand: ["strike", "guard", "strike"], deck: [{ pageId: "strike", copies: 11 }, { pageId: "guard", copies: 1 }] }), dummy("dummy", "Training Dummy", 3, 1)],
    learner: ["rookie"],
    plans: { dummy: { kind: "attack", target: "rookie" } },
    rolls: { "rookie:speed": [5, 5, 5, 5, 5, 5], "dummy:speed": [1, 1, 1, 1, 1, 1], "rookie:die": Array(24).fill(4), "dummy:die": Array(12).fill(1) },
    combat: true,
  },

  // Lesson 7: Stagger Resist and Sanity both run out.
  "stagger-panic": {
    id: "stagger-panic",
    map: maps("Pressure test", 6, 4),
    tokens: [
      rookie({ x: 2, y: 1, pages: [SAMPLE_PAGES.crush, SAMPLE_PAGES.strike], hand: ["crush", "strike", "crush"], light: 4 }),
      dummy("shaky", "Shaky Dummy", 3, 1, { hp: 80, stagger: 9, sanity: 3, sanityNow: -1, pages: [SAMPLE_PAGES.jab, SAMPLE_PAGES.flail] }),
    ],
    learner: ["rookie"],
    plans: { shaky: { kind: "attack", target: "rookie" } },
    rolls: { "shaky:speed": [6], "rookie:speed": [1], "rookie:die": [6, 4, 6, 4, 6, 4, 6, 4], "shaky:die": [1, 1, 1, 1, 1, 1], "shaky:panic": [2] },
    combat: true,
  },

  // Lesson 8: Melee against Ranged, and walking into range.
  range: {
    id: "range",
    map: maps("Firing range", 8, 3),
    tokens: [
      rookie({ x: 1, y: 1, hand: ["strike", "strike", "guard"] }),
      dummy("gunner", "Gunner Dummy", 5, 1, { pages: [SAMPLE_PAGES.shot], hp: 30, stagger: 14 }),
    ],
    learner: ["rookie"],
    plans: { gunner: { kind: "attack", target: "rookie" } },
    rolls: { "rookie:speed": [6], "gunner:speed": [1], "rookie:die": [4, 4, 4, 4, 4, 4], "gunner:die": [2, 2, 2, 2] },
    combat: true,
  },

  // Lesson 9: one Mass Attack against three Dummies, each way.
  mass: {
    id: "mass",
    map: maps("Surrounded", 5, 4),
    tokens: [
      rookie({ x: 2, y: 2, light: 6, pages: [SAMPLE_PAGES.sweep, SAMPLE_PAGES.storm, SAMPLE_PAGES.strike], hand: ["sweep", "storm", "strike"] }),
      dummy("left", "Left Dummy", 1, 2, { hp: 60, stagger: 30 }),
      dummy("right", "Right Dummy", 3, 2, { hp: 60, stagger: 30 }),
      dummy("back", "Back Dummy", 2, 1, { hp: 60, stagger: 30 }),
    ],
    learner: ["rookie"],
    plans: { left: { kind: "attack", target: "rookie" }, right: { kind: "attack", target: "rookie" }, back: { kind: "attack", target: "rookie" } },
    rolls: { "left:speed": [6], "right:speed": [5], "back:speed": [4], "rookie:speed": [1], "rookie:die": [4, 4, 4, 4, 4, 4], "left:die": [1, 1], "right:die": [2, 2], "back:die": [1, 1] },
    combat: true,
  },

  // Lesson 10: Story Rolls and Resting, out of combat.
  "story-rest": {
    id: "story-rest",
    map: maps("Safehouse", 5, 3),
    tokens: [rookie({ x: 2, y: 1, hpNow: 18, sanityNow: -6 })],
    learner: ["rookie"],
    rolls: { "rookie:story": [11] },
  },

  // Lesson 11: a Bleed on hit, and a Burn already ticking.
  effects: {
    id: "effects",
    map: maps("Proving ground", 6, 4),
    tokens: [
      rookie({ x: 2, y: 1, pages: [SAMPLE_PAGES.cut, SAMPLE_PAGES.strike], hand: ["cut", "cut", "strike"] }),
      dummy("burning", "Burning Dummy", 3, 1, { hp: 60, stagger: 40, effects: [{ id: "burn", name: "Burn", count: 4, description: "", defId: "preset:burn" }] }),
    ],
    learner: ["rookie"],
    plans: { burning: { kind: "attack", target: "rookie" } },
    defs: LESSON_EFFECTS,
    rolls: { "rookie:speed": [5], "burning:speed": [1], "rookie:die": [4, 4, 4, 4, 4, 4], "burning:die": [1, 1, 1] },
    combat: true,
  },

  // Lesson 18: you run the Ruffian against two players who play themselves.
  "gm-combat": {
    id: "gm-combat",
    map: maps("Back alley", 6, 4),
    tokens: [
      { ...rookie({ id: "ada", name: "Ada", x: 1, y: 1, hand: ["strike", "strike", "guard"] }) },
      { ...rookie({ id: "bo", name: "Bo", x: 1, y: 2, color: "#6fb6e0", pages: [SAMPLE_PAGES.lunge, SAMPLE_PAGES.guard], hand: ["lunge", "guard", "lunge"] }) },
      dummy("ruffian", "Ruffian", 2, 1, { hp: 45, stagger: 18, pages: [SAMPLE_PAGES.strike, SAMPLE_PAGES.guard], hand: ["strike", "guard", "strike"], light: 3 }),
    ],
    learner: ["ruffian"],
    plans: { ada: { kind: "attack", target: "ruffian" }, bo: { kind: "attack", target: "ruffian" } },
    rolls: { "ada:speed": [6], "ruffian:speed": [4], "bo:speed": [1] },
    combat: true,
  },
};

/** An enemy you built (lesson 17) against a sample Rookie, both played by the rules for a few rounds. */
export function tryEnemyScenario(enemy: PracticeToken): Scenario {
  return {
    id: "try-enemy",
    map: maps("Try it", 5, 3),
    tokens: [rookie({ x: 1, y: 1, pages: [SAMPLE_PAGES.strike, SAMPLE_PAGES.guard, SAMPLE_PAGES.lunge] }), { ...enemy, id: "enemy", side: "enemy", x: 2, y: 1 }],
    learner: [],
    plans: { rookie: { kind: "attack", target: "enemy" }, enemy: { kind: "attack", target: "rookie" } },
    combat: true,
    rounds: 3,
  };
}
