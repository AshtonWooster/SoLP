// The Learn lessons (design/rules-tutorials plan): short, hands-on lessons that teach the ruleset,
// how to make gear, and how to run a fight. They play on the real rules engine in the browser
// (shared/practice.ts), or in the real editors on a draft that isn't saved unless you ask, so they
// read and write nothing in the database. Which lessons you've finished lives in localStorage.
//
// Numbers in the text come from shared/ruleset.ts, so a rules change updates the lessons too. Each
// step names the rules section it teaches (an id in src/rules/rules-index.json); tests check every
// one still exists after `npm run rules:update`.
import { armorFitsRank } from "./armorRank.ts";
import type { Armor, Character, Page, Weapon } from "./character.ts";
import {
  DECK_SIZE,
  deckChecks,
  KO_RECOVERY_ROLL,
  PANIC_DIE,
  PANIC_UPKEEPS,
  PARTIAL_COVER,
  SPEED_DIE,
  STAGGER_UPKEEPS,
  STARTING_HAND,
  STORY_DIE,
  STORY_FAIL_AT_MOST,
  STORY_SUCCESS_AT_LEAST,
  UPKEEP_DRAW,
  UPKEEP_LIGHT,
  WEAPON_RANGE,
  maxResources,
  rankTable,
} from "./ruleset.ts";
import { DEFAULT_STAT_FORMULAS } from "./formulas.ts";
import type { TableAction, TableState } from "./types.ts";

export type LessonTrack = "rules" | "gear" | "gm";

export const TRACKS: { id: LessonTrack; title: string; blurb: string }[] = [
  { id: "rules", title: "Learn the rules", blurb: "Resources, Pages, Clashes and combat, one idea at a time, on a practice table." },
  { id: "gear", title: "Make your gear", blurb: "Build a Weapon, Armor, a Page, a deck and a character in the real editors." },
  { id: "gm", title: "Run the game", blurb: "Make an enemy and run a fight from the GM's side." },
];

/** What the right side of a lesson shows. */
export type Stage =
  | { kind: "resources" }
  | { kind: "anatomy" }
  | { kind: "clash" }
  | { kind: "damage" }
  | { kind: "table"; scenario: string }
  | { kind: "weapon" }
  | { kind: "armor" }
  | { kind: "page" }
  | { kind: "deck" }
  | { kind: "character" }
  | { kind: "enemy" };

/** An enemy being built in lesson 17 (the parts of an enemy template the lesson uses). */
export interface EnemyDraft {
  name: string;
  rank: number;
  hp: number;
  stagger: number;
  justice: number;
  pages: Page[];
}

/** Everything a lesson's goals can look at. */
export interface LessonWorld {
  /** The practice table, on a "table" stage. */
  table?: TableState;
  /** What the learner has done in a lab or editor, e.g. "clash:draw" or "part:cost". */
  events: string[];
  weapon?: Weapon;
  armor?: Armor;
  character?: Character;
  enemy?: EnemyDraft;
}

export interface Goal {
  /** What to do, shown until it's done. */
  hint: string;
  done: (w: LessonWorld) => boolean;
  /** On a practice table: what "Do it for me" plays. */
  solve?: (table: TableState) => TableAction[];
}

export interface Check {
  question: string;
  options: string[];
  answer: number;
  /** Shown once answered, right or wrong. */
  why: string;
}

export interface LessonStep {
  title: string;
  body: string;
  /** The rules section this step teaches, by id. */
  rule?: string;
  /** A Do step: Next waits until it's done. */
  goal?: Goal;
  /** An optional question; it never blocks Next. */
  check?: Check;
  /** On a practice table: buttons that do one thing, like ending combat. */
  buttons?: { label: string; action: TableAction }[];
}

export interface Lesson {
  id: string;
  track: LessonTrack;
  title: string;
  blurb: string;
  minutes: number;
  stage: Stage;
  steps: LessonStep[];
  /** Needs an account (a gear lesson's "Keep it" saves to one of your games). Rules lessons work logged out. */
  account?: boolean;
}

// ---- Helpers for goals ----

const has = (w: LessonWorld, e: string) => w.events.includes(e);
const hasAll = (w: LessonWorld, es: string[]) => es.every((e) => w.events.includes(e));
const combat = (w: LessonWorld) => w.table?.combat;
const tokenOf = (w: LessonWorld, id: string) => w.table?.tokens[id];
const slotsOf = (w: LessonWorld, owner: string) => combat(w)?.slots.filter((s) => s.ownerId === owner) ?? [];
/** How many Pages have resolved (Clashes and One-Sided Attacks) on the practice table. */
const resolved = (w: LessonWorld) => combat(w)?.fx?.length ?? 0;

/** The actions that slot the first card of one of these Pages from a character's hand on these targets. */
export function slotActions(table: TableState, owner: string, pageIds: string[], targets: string[], extra: Partial<Extract<TableAction, { type: "slot" }>> = {}): TableAction[] {
  const c = table.combat;
  const card = c?.decks[owner]?.hand.find((x) => pageIds.includes(x.pageId));
  if (!card) return [];
  const live = targets.filter((id) => table.tokens[id] && !table.tokens[id].status?.knockedOut);
  return [{ type: "aim", source: "hand", cardId: card.id }, { type: "slot", targets: live, ...extra }];
}

const endTurn: TableAction = { type: "endTurn" };

// ---- The lessons ----

const S = rankTable(9);
const ROOKIE_MAX = maxResources({ rank: 9, primary: { fortitude: 1, prudence: 1, justice: 1, temperance: 1 } }, DEFAULT_STAT_FORMULAS);

export const LESSONS: Lesson[] = [
  // ---------- Learn the rules ----------
  {
    id: "resources",
    track: "rules",
    title: "Resources at a glance",
    blurb: "Health, Stagger Resist, Sanity and Light: what each does and what happens at the bottom.",
    minutes: 3,
    stage: { kind: "resources" },
    steps: [
      {
        title: "Four numbers to watch",
        body: "Every character has four Resources. Health keeps you standing, Stagger Resist keeps you acting, Sanity keeps you steady, and Light pays for Pages. Your Rank and Primary Stats set how high each one goes.",
        rule: "resources",
      },
      {
        title: "Stats raise the maximums",
        body: "Fortitude raises max Health, Temperance raises max Stagger Resist and Prudence raises max Sanity. A lower Rank number is stronger: Rank 9 is where most characters start.",
        rule: "primary-stats",
        goal: { hint: "Change the Rank or a Primary Stat and watch the maximums move.", done: (w) => has(w, "resources:changed") },
      },
      {
        title: "Health runs out: Knocked Out",
        body: "Damage takes Health. At 0 a player's character is Knocked Out, and another character can try a Medicine Story Roll to bring them back: " + KO_RECOVERY_ROLL + " or more succeeds.",
        rule: "knocked-out",
        goal: { hint: "Hit the sample character until their Health is 0.", done: (w) => has(w, "resources:hp0") },
      },
      {
        title: "Stagger Resist runs out: Staggered",
        body: `Stagger damage takes Stagger Resist. At 0 the character is Staggered: they can't act, every Resistance becomes Fatal (x2), and they recover after ${STAGGER_UPKEEPS} Upkeeps.`,
        rule: "staggered",
        goal: { hint: "Stagger the sample character.", done: (w) => has(w, "resources:stagger0") },
      },
      {
        title: "Sanity runs out: Panic",
        body: `Losing Clashes costs Sanity. Sanity can go below 0, down to minus its maximum; there the character Panics for ${PANIC_UPKEEPS} Upkeeps, with a Panic Type rolled on a d${PANIC_DIE}.`,
        rule: "panic",
        goal: { hint: "Drop Sanity to its minimum.", done: (w) => has(w, "resources:panic") },
      },
      {
        title: "Light pays for Pages",
        body: `Each Page costs Light. You get it all back when combat starts, then ${UPKEEP_LIGHT} more at each of your Upkeeps.`,
        rule: "light",
        goal: { hint: "Spend some Light, then press Upkeep to get it back.", done: (w) => hasAll(w, ["resources:spent", "resources:upkeep"]) },
        check: {
          question: "Your Stagger Resist hits 0. What happens?",
          options: ["You're Knocked Out", "You're Staggered: you can't act, and take Fatal damage", "You Panic"],
          answer: 1,
          why: `Staggered characters skip their actions and every Resistance is Fatal (x2) until they recover after ${STAGGER_UPKEEPS} Upkeeps.`,
        },
      },
    ],
  },
  {
    id: "anatomy",
    track: "rules",
    title: "Reading a Page",
    blurb: "Every part of a Page card: Cost, Page Type, dice, Base Power and Counter dice.",
    minutes: 2,
    stage: { kind: "anatomy" },
    steps: [
      { title: "A Page is an action", body: "Pages are what you do in combat. Combat Pages come from your Weapons; Tools, Abilities and E.G.O. Pages come from elsewhere. Tap each part of the card on the right.", rule: "act-3-pages" },
      { title: "Cost", body: "The number at the top left is its Light Cost. You pay it when you slot the Page.", rule: "cost", goal: { hint: "Tap the Cost.", done: (w) => has(w, "part:cost") } },
      {
        title: "Page Type",
        body: `Top right. Melee Pages reach ${WEAPON_RANGE.melee} tile by default, Ranged Pages much farther. Mass Attacks hit several targets, and Instant Pages resolve at once and never Clash.`,
        rule: "page-type",
        goal: { hint: "Tap the Page Type.", done: (w) => has(w, "part:type") },
      },
      {
        title: "Dice",
        body: "Each die rolls a number and adds its Base Power to make its Final Power. Slash, Pierce and Blunt dice deal damage; Block and Evade dice defend. Dice resolve from top to bottom.",
        rule: "dice",
        goal: { hint: "Tap a die.", done: (w) => has(w, "part:die") },
      },
      {
        title: "Counter dice",
        body: "A Counter die doesn't act on its own. It waits on you until the end of your next Upkeep and answers a One-Sided Attack made on you.",
        rule: "counter-dice",
        goal: { hint: "Tap the Counter die.", done: (w) => has(w, "part:counter") },
        check: { question: "A die reads 1d4+2. What can its Final Power be?", options: ["1 to 4", "2 to 6", "3 to 6"], answer: 2, why: "It rolls 1 to 4, then adds its Base Power of 2: 3 to 6." },
      },
    ],
  },
  {
    id: "clash-lab",
    track: "rules",
    title: "Clash Lab",
    blurb: "Pick two Pages, set the rolls, and watch each Dice Clash resolve: win, lose, draw, Block, Evade.",
    minutes: 5,
    stage: { kind: "clash" },
    steps: [
      {
        title: "How a Clash starts",
        body: "When you slot a Page on a Speed Die that already holds a Page, the two Pages Clash. Their dice meet top to bottom; any dice left over land unopposed.",
        rule: "page-clashing",
      },
      {
        title: "Win and lose",
        body: "Two dice compare Final Power. The higher one wins: an attack that wins deals its damage. The loser loses 1 Sanity, and the winner gains 1.",
        rule: "dice-clashing",
        goal: { hint: "Run a Clash where your attack wins.", done: (w) => has(w, "clash:win") },
      },
      {
        title: "A Draw",
        body: "Equal Final Powers are a Draw: both dice are Negated and nothing happens. Set both rolls so the powers match.",
        rule: "dice-clashing",
        goal: { hint: "Set the rolls to make a Draw.", done: (w) => has(w, "clash:draw") },
      },
      {
        title: "Block",
        body: "A Block die that loses still takes its Final Power off the damage. One that wins deals the difference as Stagger damage to the attacker.",
        rule: "defensive-dice",
        goal: { hint: "Clash an attack against the Rival's Guard (its first die is a Block).", done: (w) => has(w, "clash:block") },
      },
      {
        title: "Evade",
        body: "An Evade die that wins takes no damage, recovers its Final Power in Stagger Resist, and is used again on the next die. Two Evade dice always Draw.",
        rule: "defensive-dice",
        goal: { hint: "Make an Evade die win a Clash.", done: (w) => has(w, "clash:evade") },
        check: { question: "Your 5 Slash meets their 5 Block. What happens?", options: ["You deal 5 damage", "They take 5 Stagger damage", "A Draw: both are Negated"], answer: 2, why: "Equal Final Power is always a Draw, whatever the dice are." },
      },
      {
        title: "More dice than they have",
        body: "If your Page has more dice than theirs, the extra dice land unopposed after the Clash. Try a two-die Page against a one-die Page.",
        rule: "page-clashing",
        goal: { hint: "Run a Clash where a die lands unopposed.", done: (w) => has(w, "clash:unopposed") },
      },
    ],
  },
  {
    id: "damage",
    track: "rules",
    title: "Damage and Resistances",
    blurb: "Hit a dummy wearing different Armor and see Fatal to Immune change the damage.",
    minutes: 3,
    stage: { kind: "damage" },
    steps: [
      {
        title: "Damage is Final Power times Resistance",
        body: "An attack die deals its Final Power times the target's Resistance to its Damage Type, rounded up. It also deals Stagger damage the same way, using Stagger Resistances.",
        rule: "offensive-dice",
        goal: { hint: "Hit the dummy once.", done: (w) => has(w, "hit") },
      },
      {
        title: "Resistance levels",
        body: "Fatal is x2, Weak x1.5, Normal x1, Endured x0.5, Ineffective x0.25 and Immune x0. Armor sets these for each Damage Type.",
        rule: "resistances",
        goal: { hint: "Hit a Weak and an Endured Resistance.", done: (w) => hasAll(w, ["hit:1.5", "hit:0.5"]) },
      },
      {
        title: "Rounded up",
        body: "Damage is always rounded up, so a 5 on a Weak Resistance deals 8, not 7.5.",
        rule: "offensive-dice",
        goal: { hint: "Make a hit that rounds up.", done: (w) => has(w, "hit:rounded") },
      },
      {
        title: "Staggered means Fatal",
        body: "While Staggered, all of a character's Resistances count as Fatal. That's the time to hit hardest.",
        rule: "staggered",
        goal: { hint: "Hit the dummy while it's Staggered.", done: (w) => has(w, "hit:staggered") },
        check: { question: "A 7 lands on Endured (x0.5). How much damage?", options: ["3", "4", "7"], answer: 1, why: "7 × 0.5 = 3.5, rounded up to 4." },
      },
    ],
  },
  {
    id: "speed",
    track: "rules",
    title: "Speed Dice and turn order",
    blurb: "Roll Speed, see who goes first, and learn when a Page Clashes and when it lands unopposed.",
    minutes: 4,
    stage: { kind: "table", scenario: "speed" },
    steps: [
      {
        title: "Speed sets the order",
        body: `When combat starts, everyone rolls 1d${SPEED_DIE} + Justice for Speed. The turn order on the right goes from highest to lowest, and stays that way for the whole combat.`,
        rule: "combat-start",
        check: { question: "Who acted first here?", options: ["Rookie", "Quick Dummy", "Slow Dummy"], answer: 1, why: "The Quick Dummy rolled the highest Speed, so its turn came first." },
      },
      {
        title: "A Page aimed at you",
        body: "The Quick Dummy already slotted a Page on your Speed Die. Slot a Page on the Quick Dummy: because its die holds a Page aimed at you, the two Pages Clash.",
        rule: "page-clashing",
        goal: {
          hint: "Slot Strike on the Quick Dummy.",
          done: (w) => slotsOf(w, "rookie").some((s) => !!s.clashWith) || resolved(w) > 0,
          solve: (t) => slotActions(t, "rookie", ["strike"], ["fast"]),
        },
      },
      {
        title: "Your turn ends, Pages resolve",
        body: "Slotted Pages resolve at the start of their owner's next turn. End your turn and watch the Clash play out when the round comes back around.",
        rule: "resolve-slotted-pages",
        goal: { hint: "End your turn.", done: (w) => resolved(w) > 0, solve: () => [endTurn] },
      },
      {
        title: "An unopposed hit",
        body: "The Slow Dummy has nothing slotted. A Page on its die meets no Page, so it's a One-Sided Attack: every die lands unopposed.",
        rule: "resolve-slotted-pages",
        goal: {
          hint: "Slot a Page on the Slow Dummy.",
          done: (w) => slotsOf(w, "rookie").some((s) => s.targets.some((t) => t.tokenId === "slow") && !s.clashWith),
          solve: (t) => slotActions(t, "rookie", ["strike", "guard"], ["slow"]),
        },
      },
      {
        title: "More Speed Dice, more Pages",
        body: "Everyone starts with one Speed Die, so one Page a round. Stronger characters and bosses can have more, one Page per die.",
        rule: "speed-dice",
      },
    ],
  },
  {
    id: "first-fight",
    track: "rules",
    title: "Your first fight",
    blurb: "Three rounds against a Training Dummy: slot, Clash, Stagger it, finish it, end combat.",
    minutes: 5,
    stage: { kind: "table", scenario: "first-fight" },
    steps: [
      {
        title: "Combat has started",
        body: `Everyone rolled Speed and drew ${STARTING_HAND} Pages, with full Light. You rolled higher, so it's your turn. Your hand is at the bottom of the panel.`,
        rule: "combat-start",
      },
      {
        title: "Use a Page",
        body: "Tap Strike, then the Training Dummy. You pay its Light and it waits on your Speed Die until your next turn.",
        rule: "combat-actions",
        goal: { hint: "Slot Strike on the Training Dummy.", done: (w) => slotsOf(w, "rookie").length > 0 || resolved(w) > 0, solve: (t) => slotActions(t, "rookie", ["strike"], ["dummy"]) },
      },
      {
        title: "End your turn",
        body: "Your turn has four parts: Resolve Slotted Pages, Upkeep, Combat Actions, and Endstep. End your turn now; the Dummy will answer your Page with its own, and the Clash resolves when your next turn starts.",
        rule: "on-your-turn",
        goal: { hint: "Press End turn.", done: (w) => resolved(w) > 0, solve: () => [endTurn] },
      },
      {
        title: "Staggered",
        body: `Your dice won and its Stagger Resist hit 0. A Staggered character skips its turns and takes Fatal damage for ${STAGGER_UPKEEPS} Upkeeps. You also drew ${UPKEEP_DRAW} Page and got ${UPKEEP_LIGHT} Light at your Upkeep.`,
        rule: "staggered",
        goal: {
          hint: "Strike the Dummy again and end your turn.",
          done: (w) => !!tokenOf(w, "dummy")?.status?.knockedOut,
          solve: (t) => [...slotActions(t, "rookie", ["strike", "guard"], ["dummy"]), endTurn],
        },
      },
      {
        title: "End combat",
        body: "The Dummy is down. The GM ends combat when the fight is over; in a real game this is where rewards and recovery happen.",
        rule: "end-of-combat",
        buttons: [{ label: "End combat", action: { type: "endCombat" } }],
        goal: { hint: "Press End combat.", done: (w) => !!w.table && !w.table.combat, solve: () => [{ type: "endCombat" }] },
      },
    ],
  },
  {
    id: "stagger-panic",
    track: "rules",
    title: "Stagger, Panic and Knocked Out",
    blurb: "Break a Dummy's Stagger Resist and its Sanity, and see what each does to its turn.",
    minutes: 4,
    stage: { kind: "table", scenario: "stagger-panic" },
    steps: [
      {
        title: "The Shaky Dummy",
        body: "This Dummy is low on Stagger Resist and close to its minimum Sanity. It slotted a Jab on you. Clash with it using Crush.",
        rule: "page-clashing",
        goal: { hint: "Slot Crush on the Shaky Dummy, then end your turn.", done: (w) => resolved(w) > 0, solve: (t) => [...slotActions(t, "rookie", ["crush"], ["shaky"]), endTurn] },
      },
      {
        title: "Panic",
        body: `Each Clash it lost cost it 1 Sanity. At its minimum it Panics and rolls a d${PANIC_DIE}: this one rolled Paralysis, so it can't draw Pages. Another character can calm it with a Prudence Story Roll of 12 or more.`,
        rule: "panic-types",
        goal: { hint: "Keep fighting until the Dummy Panics.", done: (w) => !!tokenOf(w, "shaky")?.status?.panic, solve: (t) => [...slotActions(t, "rookie", ["crush", "strike"], ["shaky"]), endTurn] },
      },
      {
        title: "Staggered",
        body: `Its Stagger Resist is gone too. It skips its next turn, its Resistances are Fatal, and after ${STAGGER_UPKEEPS} Upkeeps it stands back up with full Stagger Resist.`,
        rule: "staggered",
        goal: { hint: "Keep attacking until the Dummy is Staggered.", done: (w) => !!tokenOf(w, "shaky")?.status?.staggered, solve: (t) => [...slotActions(t, "rookie", ["crush", "strike"], ["shaky"]), endTurn] },
        check: {
          question: "Who is instantly Dead at 0 Health?",
          options: ["Every character", "Non-player characters", "Nobody: they're Knocked Out"],
          answer: 1,
          why: "Players' characters are Knocked Out and can be revived. Non-player characters die at once, unless you made a Non-Lethal Blow.",
        },
      },
    ],
  },
  {
    id: "range",
    track: "rules",
    title: "Range and Cover",
    blurb: "Walk into range, then fight Melee against Ranged, and learn how Cover weakens shots.",
    minutes: 4,
    stage: { kind: "table", scenario: "range" },
    steps: [
      {
        title: "Out of reach",
        body: `Your Strike reaches ${WEAPON_RANGE.melee} tile; the Gunner's Snap Shot reaches ${WEAPON_RANGE.ranged}. Movement is a Combat Action: you get 3 + Justice ÷ 2 Movement Points a turn. Tap a lit tile next to the Gunner to walk there.`,
        rule: "combat-actions",
        goal: {
          hint: "Move next to the Gunner Dummy.",
          done: (w) => {
            const me = tokenOf(w, "rookie");
            const it = tokenOf(w, "gunner");
            return !!me && !!it && Math.max(Math.abs(me.x - it.x), Math.abs(me.y - it.y)) <= 1;
          },
          solve: () => [{ type: "turnMove", x: 4, y: 1 }],
        },
      },
      {
        title: "Strike first",
        body: "Now it's in range. Slot Strike on the Gunner and end your turn. It will answer with its Ranged Page, and you'll Clash.",
        rule: "melee-pages",
        goal: { hint: "Slot Strike on the Gunner, then end your turn.", done: (w) => resolved(w) > 0, solve: (t) => [...slotActions(t, "rookie", ["strike"], ["gunner"]), endTurn] },
      },
      {
        title: "Melee against Ranged",
        body: "When a Melee attack die wins a Clash against a Ranged Page, it isn't resolved; it moves to the bottom of the Page to go again. Up close, guns are at a disadvantage.",
        rule: "melee-pages",
      },
      {
        title: "Cover",
        body: `The GM decides when you're in Cover. In Partial Cover, Ranged Pages get −${PARTIAL_COVER} Final Power against you (never below 1). In Full Cover, Ranged Pages can't target you at all. While a Ranged Page is aimed at you, you can't spend Movement unless it's a Mass Attack.`,
        rule: "cover",
        check: { question: "A shot rolls 2 against you in Partial Cover. Its Final Power?", options: ["0", "1", "2"], answer: 1, why: `Partial Cover takes ${PARTIAL_COVER} off, but never below 1.` },
      },
    ],
  },
  {
    id: "mass",
    track: "rules",
    title: "Mass Attacks",
    blurb: "One Page against three Dummies, once as a Summation and once as an Individual Clash.",
    minutes: 4,
    stage: { kind: "table", scenario: "mass" },
    steps: [
      {
        title: "Surrounded",
        body: "Three Dummies have each slotted a Page on you. A Mass Attack can answer all of them at once. Pick Wide Sweep, tap each Dummy, then Slot.",
        rule: "mass-attack-pages",
        goal: {
          hint: "Use Wide Sweep on all three Dummies.",
          done: (w) => slotsOf(w, "rookie").some((s) => s.targets.length >= 3) || resolved(w) > 0,
          solve: (t) => slotActions(t, "rookie", ["sweep"], ["left", "right", "back"]),
        },
      },
      {
        title: "Summation",
        body: "A Summation Clash adds up all your dice and compares that with each target's total. A target with a lower total has its dice Negated; then your Page hits everyone left as a One-Sided Attack. End your turn to see it.",
        rule: "mass-attack-pages",
        goal: { hint: "End your turn.", done: (w) => resolved(w) > 0, solve: () => [endTurn] },
      },
      {
        title: "Individual",
        body: "An Individual Clash goes die by die: each target's dice meet yours one at a time, and a target who runs out of dice takes the rest unopposed. Try Blade Storm.",
        rule: "mass-attack-pages",
        goal: {
          hint: "Use Blade Storm on the Dummies left standing, then end your turn.",
          done: (w) => (combat(w)?.fx ?? []).filter((f) => (f.targets?.length ?? 0) > 0).length >= 2,
          solve: (t) => [...slotActions(t, "rookie", ["storm"], ["left", "right", "back"]), endTurn],
        },
        check: { question: "In a Clash against a Mass Attack, what happens to Counter Dice?", options: ["They're rolled as usual", "They're kept, but not rolled", "They're lost"], answer: 1, why: "Counter Dice are kept, but not rolled against Mass Attacks." },
      },
    ],
  },
  {
    id: "story-rest",
    track: "rules",
    title: "Story Rolls and Resting",
    blurb: "Roll against an obstacle, then rest in a safehouse and see what comes back.",
    minutes: 3,
    stage: { kind: "table", scenario: "story-rest" },
    steps: [
      {
        title: "Story Rolls",
        body: `Outside combat, the GM asks for a Story Roll when something could go either way: 1d${STORY_DIE} + the right Stat. ${STORY_FAIL_AT_MOST} or less fails, ${STORY_SUCCESS_AT_LEAST} or more succeeds, and anything between is up to the GM.`,
        rule: "story-rolls",
        goal: { hint: "Make an Insight Story Roll to spot a hidden door.", done: (w) => (w.table?.log ?? []).some((l) => /Story Roll/i.test(l)), solve: () => [{ type: "storyRoll", tokenId: "rookie", stat: "insight" }] },
        check: { question: "You roll 10 with +1. Did it work?", options: ["Yes", "No", "The GM decides"], answer: 2, why: `11 is between ${STORY_FAIL_AT_MOST} and ${STORY_SUCCESS_AT_LEAST}: the GM decides what happens.` },
      },
      {
        title: "Advantage and Contests",
        body: "With Advantage you roll an extra die and keep the highest; Disadvantage keeps the lowest. In a Contest against a stronger Rank you take the difference as a penalty, and a bonus against a weaker one.",
        rule: "advantage--disadvantage",
      },
      {
        title: "Resting",
        body: "Out of combat and in shelter, each hour of rest brings back Health and Sanity, and you can change your deck, Weapons and Armor. Rest for two hours.",
        rule: "resting",
        buttons: [{ label: "Rest 2 hours", action: { type: "rest", hours: 2, tokenIds: ["rookie"] } }],
        goal: { hint: "Press Rest 2 hours.", done: (w) => (tokenOf(w, "rookie")?.resources.hp ?? 0) > 18, solve: () => [{ type: "rest", hours: 2, tokenIds: ["rookie"] }] },
      },
    ],
  },
  {
    id: "effects",
    track: "rules",
    title: "Effects and Passives",
    blurb: "Inflict Bleed, watch a Burn tick down, and hover an effect to read what it does.",
    minutes: 4,
    stage: { kind: "table", scenario: "effects" },
    steps: [
      {
        title: "Effects stick around",
        body: "Effects are temporary: buffs, ailments and the like. The Burning Dummy has 4 Burn: at the end of its turn it takes 1 damage per stack, then half the stacks go. Hover or tap its effect icon to read it.",
        rule: "effects",
      },
      {
        title: "Inflict Bleed",
        body: "Opening Cut's first die inflicts 2 Bleed when it hits. Slot it, end your turn, and watch for the Bleed icon on the Dummy.",
        rule: "effects",
        goal: {
          hint: "Hit the Dummy with Opening Cut.",
          done: (w) => (tokenOf(w, "burning")?.effects ?? []).some((e) => e.defId === "preset:bleed"),
          solve: (t) => [...slotActions(t, "rookie", ["cut"], ["burning"]), endTurn],
        },
      },
      {
        title: "Bleed and Burn tick",
        body: "Bleed hurts whenever the bleeding character rolls an attack die. Play another round and watch both effects in the log.",
        rule: "effects",
        goal: { hint: "Play until round 3.", done: (w) => (combat(w)?.round ?? 0) >= 3, solve: (t) => [...slotActions(t, "rookie", ["cut", "strike"], ["burning"]), endTurn] },
      },
      {
        title: "Passives are always on",
        body: "Passives are effects that never wear off, slotted on Weapons, Armor and Augments. Each has a Passive Cost, and a piece of gear can only hold so much: the Make a Weapon and Make Armor lessons show how.",
        rule: "passives",
      },
    ],
  },

  // ---------- Make your gear ----------
  {
    id: "weapon",
    track: "gear",
    title: "Make a Weapon",
    blurb: "Choose its property, type and Offensive Type, and give it Pages.",
    minutes: 5,
    stage: { kind: "weapon" },
    account: true,
    steps: [
      { title: "Weapons bring Pages", body: "A Weapon gives your Combat Pages. You have two hands, and each Weapon takes one or two. This one is only a draft; nothing is saved unless you press Keep it.", rule: "weapons" },
      { title: "Name it", body: "Give your Weapon a name.", rule: "creating-a-weapon", goal: { hint: "Type a name.", done: (w) => !!w.weapon?.name.trim() } },
      {
        title: "Property",
        body: "Melee Weapons are Small, Medium or Heavy; Ranged are Low or High Caliber. The property sets hands, range, and bonus Points for its Pages. Small and Low Caliber make new dice cheaper.",
        rule: "creating-a-weapon",
        goal: { hint: "Pick a property.", done: (w) => !!w.weapon?.property },
      },
      {
        title: "Weapon Type",
        body: "Offensive Weapons can resolve a Clash they start right away. Defensive Weapons can Clash with attacks aimed at allies within range.",
        rule: "creating-a-weapon",
        goal: { hint: "Pick Offensive or Defensive.", done: (w) => !!w.weapon?.style },
      },
      {
        title: "Offensive Type",
        body: "A Weapon's attack dice can only be its one Damage Type: Slash, Pierce or Blunt. Block and Evade dice are always fine.",
        rule: "creating-a-weapon",
        goal: { hint: "Pick an Offensive Type.", done: (w) => !!w.weapon?.offensiveType },
      },
      {
        title: "Pages",
        body: "Every Weapon starts with a Basic Page and a Special Page. Basic Pages can go in your deck any number of times; Special Pages are unique. Name both Pages.",
        rule: "combat-pages",
        goal: { hint: "Name both Pages.", done: (w) => (w.weapon?.pages.length ?? 0) >= 2 && w.weapon!.pages.every((p) => p.name.trim()) },
      },
      { title: "Passives", body: `Weapons can slot Passives up to a Passive Cost set by Rank: ${S.equipmentMaxCost} at Rank 9. Ask your GM what fits the campaign.`, rule: "equipment-max-costs-table" },
    ],
  },
  {
    id: "armor",
    track: "gear",
    title: "Make Armor",
    blurb: "Pick a Rank, fit its Resistances, and add a Passive.",
    minutes: 4,
    stage: { kind: "armor" },
    account: true,
    steps: [
      { title: "Armor sets Resistances", body: "Armor decides how much damage and Stagger damage you take from each Damage Type. It has no Pages.", rule: "armor" },
      { title: "Name it", body: "Give your Armor a name.", rule: "armor", goal: { hint: "Type a name.", done: (w) => !!w.armor?.name.trim() } },
      {
        title: "Rank and Resistances",
        body: "Everything starts Normal. A Rank 9 outfit must have 1 Fatal and 1 Weak Health Resistance and 2 Fatal Stagger Resistances; stronger Ranks swap those for Endured. You choose which Damage Types they land on.",
        rule: "resistances",
        goal: { hint: "Set the Resistances to fit the Armor's Rank.", done: (w) => {
            if (!w.armor) return false;
            const fit = armorFitsRank(w.armor, w.armor.rank ?? 9);
            return fit.hp && fit.stagger;
          },
        },
      },
      {
        title: "A Passive",
        body: `Armor can slot Passives up to its Max Cost (${S.equipmentMaxCost} at Rank 9). Negative Passives give room for more, up to the same amount.`,
        rule: "passives",
        goal: { hint: "Add a Passive.", done: (w) => (w.armor?.passives.length ?? 0) > 0 },
      },
    ],
  },
  {
    id: "page",
    track: "gear",
    title: "Design a Page",
    blurb: "Spend Page Points on dice and effects, add a Counter die, then try it in the Clash Lab.",
    minutes: 5,
    stage: { kind: "page" },
    account: true,
    steps: [
      { title: "Special Pages", body: "You make a Special Page by changing a Basic Page. Changes cost Page Points; you get more as you and your Weapon Rank up, and more for a higher Light Cost.", rule: "creating-special-pages" },
      {
        title: "Add a die",
        body: "A new die's range comes from your Rank (2-4 at Rank 9). Adding dice gets dearer the more you add.",
        rule: "dice-modification-costs",
        goal: { hint: "Give the Special Page at least 3 dice.", done: (w) => (w.weapon?.pages.find((p) => p.kind === "special")?.dice.length ?? 0) >= 3 },
      },
      {
        title: "A Counter die",
        body: "Make one of its dice a Counter die. It won't Clash; it waits to answer One-Sided Attacks.",
        rule: "counter-dice",
        goal: { hint: "Turn on Counter for one die.", done: (w) => !!w.weapon?.pages.find((p) => p.kind === "special")?.dice.some((d) => d.counter) },
      },
      {
        title: "Try it",
        body: "Press Try it in the Clash Lab to Clash your Page against a Rival's Strike with real rolls.",
        rule: "page-clashing",
        goal: { hint: "Press Try it.", done: (w) => has(w, "page:tried") },
      },
    ],
  },
  {
    id: "deck",
    track: "gear",
    title: "Build your deck",
    blurb: `Fill a legal ${DECK_SIZE}-Page Combat Deck from your Weapons.`,
    minutes: 3,
    stage: { kind: "deck" },
    account: true,
    steps: [
      { title: "Your Combat Deck", body: `A Combat Deck has ${DECK_SIZE} Pages from your equipped Weapons. Any number of copies of a Basic Page, and your Special Pages. It's shuffled at the start of combat.`, rule: "combat-decks" },
      {
        title: "Fill it",
        body: "Add copies until the deck is full. The checks under it say what's still missing.",
        rule: "combat-decks",
        goal: { hint: `Make the deck exactly ${DECK_SIZE} Pages.`, done: (w) => !!w.character && deckChecks(w.character).every((c) => c.ok) },
      },
      { title: "The Auxiliary Deck", body: "Tools from your inventory, Abilities and E.G.O. Pages make your Auxiliary Deck. You can use them any time, and each is gone until combat ends once used.", rule: "auxillary-deck" },
    ],
  },
  {
    id: "character",
    track: "gear",
    title: "Make a character, with the rules",
    blurb: "Rank, Stats, and the story: the six steps of Act 5, with a rules note on each.",
    minutes: 6,
    stage: { kind: "character" },
    account: true,
    steps: [
      { title: "Step 1: Rank", body: "Agree a starting Rank with your GM; most campaigns start at Rank 9. Rank decides how many Stats, Proficiencies and Passive Costs you get.", rule: "step-1-determine-starting-rank" },
      { title: "Your license", body: "Give your Fixer a name.", rule: "step-6-finishing-touches", goal: { hint: "Type a name on the license.", done: (w) => !!w.character?.name.trim() } },
      {
        title: "Step 2: Stats",
        body: `At Rank 9 you share ${S.primaryPoints} Primary and ${S.secondaryPoints} Secondary Stat points. Primary Stats raise your Resources and Speed; Secondary Stats add to Story Rolls.`,
        rule: "step-2-assigning-stats",
        goal: { hint: "Spend every Stat point.", done: (w) => has(w, "character:stats") },
      },
      { title: "Step 3 and 4: Proficiencies and Augment", body: "You pick 4 Proficiencies at Rank 9 and 2 more each Rank Up, if you meet their Stat needs. Your Augment slots Passives up to its Max Cost. Both have tabs on your real character sheet.", rule: "step-3-choosing-proficiencies" },
      { title: "Step 5: Weapons and Armor", body: "Build them with your GM, starting a little weaker than your ideal so there's room to upgrade. The Make a Weapon and Make Armor lessons walk through it.", rule: "step-5-crafting-weapons-and-armor" },
      {
        title: "Step 6: Finishing touches",
        body: "Who is this person? Write a line about their personality and one about their relationships, so your GM can weave them into the story.",
        rule: "step-6-finishing-touches",
        goal: { hint: "Fill in Personality and Relationships.", done: (w) => !!w.character?.details.personality.trim() && !!w.character.details.relationships.trim() },
      },
    ],
  },

  // ---------- Run the game ----------
  {
    id: "enemy",
    track: "gm",
    title: "Build an enemy",
    blurb: "Set its Resources, Speed and Pages, then watch it fight a sample Rookie.",
    minutes: 5,
    stage: { kind: "enemy" },
    account: true,
    steps: [
      { title: "Enemies are simpler", body: "An enemy needs Resources, a Speed bonus (Justice), Resistances and a deck of Pages. You set the numbers directly. This one is a draft; Keep it saves it to one of your games.", rule: "act-8-combat" },
      { title: "Name it", body: "Give your enemy a name.", goal: { hint: "Type a name.", done: (w) => !!w.enemy?.name.trim() } },
      {
        title: "Resources",
        body: `Compare with your players: a Rank 9 character with 1 Fortitude and 1 Temperance has ${ROOKIE_MAX.maxHp} Health and ${ROOKIE_MAX.maxStagger} Stagger Resist with the default formulas. A fair fight for a party needs more than one player's worth.`,
        rule: "resources",
        goal: { hint: "Change its Health or Stagger Resist.", done: (w) => !!w.enemy && (w.enemy.hp !== 60 || w.enemy.stagger !== 20) },
      },
      {
        title: "Pages",
        body: "Give it at least one Page with dice. Enemies draw and play Pages exactly like players.",
        rule: "act-3-pages",
        goal: { hint: "Give it a Page with dice.", done: (w) => (w.enemy?.pages ?? []).some((p) => p.dice.length > 0) },
      },
      {
        title: "Try it",
        body: "Press Try it: your enemy fights a sample Rookie for three rounds with the real rules, and the log shows how it went. Tweak it and try again.",
        goal: { hint: "Press Try it.", done: (w) => has(w, "enemy:tried") },
      },
    ],
  },
  {
    id: "gm-combat",
    track: "gm",
    title: "Run a practice combat as GM",
    blurb: "Two players fight your Ruffian. You choose its Pages, Clash, and end the fight.",
    minutes: 5,
    stage: { kind: "table", scenario: "gm-combat" },
    steps: [
      {
        title: "You're the GM",
        body: "Ada and Bo play themselves; you run the Ruffian. On your laptop this is the GM screen: the turn order, the board, and the Ruffian's hand when it's its turn.",
        rule: "act-8-combat",
      },
      {
        title: "Answer Ada",
        body: "Ada acted first and slotted Strike on the Ruffian. Slot a Page against Ada to Clash with it. As GM you could also go Unopposed onto a die that isn't aimed at you.",
        rule: "page-clashing",
        goal: {
          hint: "Slot one of the Ruffian's Pages on Ada.",
          done: (w) => slotsOf(w, "ruffian").length > 0 || resolved(w) > 0,
          solve: (t) => slotActions(t, "ruffian", ["guard", "strike"], ["ada"]),
        },
      },
      {
        title: "Keep it moving",
        body: "End the Ruffian's turn. Bo goes next; then the round comes back to Ada and the Clash resolves.",
        rule: "rounds",
        goal: { hint: "End the Ruffian's turn.", done: (w) => resolved(w) > 0, solve: () => [endTurn] },
      },
      {
        title: "Play a round or two",
        body: "Run the Ruffian for another round. If it gets Staggered, its turn is skipped for you.",
        goal: {
          hint: "Play until round 3.",
          done: (w) => (combat(w)?.round ?? 0) >= 3 || !w.table?.combat,
          solve: (t) => [...slotActions(t, "ruffian", ["strike", "guard"], ["ada", "bo"].filter((id) => !t.tokens[id]?.status?.knockedOut).slice(0, 1)), endTurn],
        },
      },
      {
        title: "End the fight",
        body: "End combat when it's decided. In a real game, Rewards then hand out Ahn and items: GMs are encouraged to reward Ahn often, for winning fights, searching and jobs.",
        rule: "act-9-economy",
        buttons: [{ label: "End combat", action: { type: "endCombat" } }],
        goal: { hint: "Press End combat.", done: (w) => !!w.table && !w.table.combat, solve: () => [{ type: "endCombat" }] },
      },
    ],
  },
];

export function lessonById(id: string | undefined): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}

/** Every rules section id a lesson cites, so tests can check each one is in the rules index. */
export function lessonRules(): string[] {
  return [...new Set(LESSONS.flatMap((l) => l.steps.map((s) => s.rule).filter((r): r is string => !!r)))];
}

// ---- Progress (this device only) ----

export interface LessonProgress {
  done: string[];
}

export const EMPTY_PROGRESS: LessonProgress = { done: [] };

/** Any stored value, made safe: unknown lessons are dropped. */
export function progressOf(value: unknown): LessonProgress {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const done = Array.isArray(v.done) ? v.done.filter((x, i, all) => typeof x === "string" && lessonById(x) && all.indexOf(x) === i) : [];
  return { done: done as string[] };
}

export function finishLesson(p: LessonProgress, id: string): LessonProgress {
  return p.done.includes(id) || !lessonById(id) ? p : { done: [...p.done, id] };
}

/** The lesson after this one in its track, if any. */
export function nextLesson(id: string): Lesson | undefined {
  const l = lessonById(id);
  if (!l) return undefined;
  const track = LESSONS.filter((x) => x.track === l.track);
  return track[track.indexOf(l) + 1];
}
