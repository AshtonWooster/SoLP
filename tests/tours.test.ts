// Guided tours (shared/tours.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { topicById } from "../shared/help.ts";
import { chapterHere, currentChapter, EMPTY_TOURS, endTour, finishChapter, startTour, tourById, TOURS, tourStateOf, tourTargets } from "../shared/tours.ts";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

test("there's a welcome tour, a player walkthrough and a GM walkthrough", () => {
  assert.deepEqual(TOURS.map((t) => t.id).sort(), ["gm", "player", "welcome"]);
  assert.deepEqual(tourById("welcome")?.offer, ["player", "gm"], "the welcome tour ends by offering the deeper walkthroughs");
});

test("every tour has chapters with steps, a hint for where to go, and a real Help topic", () => {
  for (const tour of TOURS) {
    assert.ok(tour.title && tour.blurb, tour.id);
    assert.ok(topicById(tour.helpTopic), `${tour.id} points at Help topic ${tour.helpTopic}`);
    assert.ok(tour.chapters.length > 0, tour.id);
    for (const c of tour.chapters) {
      assert.ok(c.steps.length > 0, `${tour.id}/${c.id} has steps`);
      assert.ok(c.pages.length > 0 && c.goHint, `${tour.id}/${c.id}`);
      for (const s of c.steps) assert.ok(s.title && s.body, `${tour.id}/${c.id}: ${s.title}`);
    }
  }
});

test("the welcome tour points at Help", () => {
  const steps = tourById("welcome")!.chapters.flatMap((c) => c.steps);
  assert.ok(steps.some((s) => s.target === '[data-tour="nav-help"]'));
});

test("the player and GM walkthroughs each reach the table", () => {
  assert.ok(tourById("player")!.chapters.some((c) => c.pages.includes("play")), "the player walkthrough ends on the phone's table view");
  assert.ok(tourById("gm")!.chapters.some((c) => c.pages.includes("gm")), "the GM walkthrough ends on the GM screen");
  assert.ok(tourById("player")!.chapters.some((c) => c.pages.includes("game") && c.role === "player"));
  assert.ok(tourById("gm")!.chapters.some((c) => c.pages.includes("game") && c.role === "gm"));
});

test("every data-tour target a tour points at is in the app", () => {
  const src = sourceFiles(join(import.meta.dirname, "..", "src"))
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
  for (const name of tourTargets()) {
    const literal = src.includes(`data-tour="${name}"`);
    const tab = name.startsWith("tab-") && src.includes("data-tour={`tab-${t}`}");
    assert.ok(literal || tab, `nothing in src has data-tour="${name}"`);
  }
});

test("starting, finishing chapters and ending a tour", () => {
  let s = startTour(EMPTY_TOURS, "player");
  assert.equal(currentChapter(s)?.chapter.id, "join");
  s = finishChapter(s, 0);
  assert.equal(currentChapter(s)?.chapter.id, "game");
  const last = tourById("player")!.chapters.length - 1;
  s = finishChapter(s, last);
  assert.equal(s.active, undefined, "finishing the last chapter ends the tour");
  assert.deepEqual(s.seen, ["player"]);
  // Skipping counts as seen too, and isn't listed twice.
  s = endTour(startTour(s, "player"));
  assert.deepEqual(s.seen, ["player"]);
  assert.deepEqual(endTour(EMPTY_TOURS), EMPTY_TOURS, "ending with no tour running changes nothing");
});

test("a chapter runs only on its page and for the right role, and later chapters count", () => {
  const s = startTour(EMPTY_TOURS, "gm");
  assert.equal(chapterHere(s, "home")?.chapter.id, "create");
  assert.equal(chapterHere(s, "game", "gm")?.chapter.id, "game", "going straight to a game skips the chapter on making one");
  assert.equal(chapterHere(s, "game", "player"), undefined, "a player's game page doesn't have the GM's buttons");
  assert.equal(chapterHere(s, "play"), undefined);
  const later = finishChapter(finishChapter(s, 0), 1);
  assert.equal(chapterHere(later, "home"), undefined, "a finished chapter doesn't run again");
  assert.equal(chapterHere(later, "gm")?.chapter.id, "gm-screen");
  assert.equal(chapterHere(EMPTY_TOURS, "home"), undefined, "no tour, nothing runs");
});

test("the welcome tour runs on the front page or a game page, for GMs and players", () => {
  const s = startTour(EMPTY_TOURS, "welcome");
  assert.ok(chapterHere(s, "home"));
  assert.ok(chapterHere(s, "game", "gm"));
  assert.ok(chapterHere(s, "game", "player"), "someone who signs up through an invite link lands on the game page");
});

test("stored tour state is made safe", () => {
  assert.deepEqual(tourStateOf(null), EMPTY_TOURS);
  assert.deepEqual(tourStateOf("junk"), EMPTY_TOURS);
  assert.deepEqual(tourStateOf({ seen: ["gm", "gm", "nope", 3] }), { seen: ["gm"] });
  assert.deepEqual(tourStateOf({ seen: [], active: { tour: "player", chapter: 2 } }), { seen: [], active: { tour: "player", chapter: 2 } });
  assert.deepEqual(tourStateOf({ seen: [], active: { tour: "player", chapter: 99 } }), { seen: [] });
  assert.deepEqual(tourStateOf({ seen: [], active: { tour: "other", chapter: 0 } }), { seen: [] });
  assert.deepEqual(tourStateOf({ seen: [], active: { tour: "gm", chapter: 1.5 } }), { seen: [] });
});
