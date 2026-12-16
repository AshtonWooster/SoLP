// The player's screen on a computer (shared/desktopPlay.ts): when it's used, and what its keys do.
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DESKTOP_MIN_HEIGHT, DESKTOP_MIN_WIDTH, hotkeyOf, keyOfTool, layoutChoiceOf, wantsDesktop } from "../shared/desktopPlay.ts";
import { en } from "../src/i18n/en.ts";

const computer = { width: 1440, height: 900, finePointer: true };

test("a computer window with a mouse gets the computer layout; phones and tablets keep theirs", () => {
  assert.equal(wantsDesktop(computer), true);
  assert.equal(wantsDesktop({ ...computer, finePointer: false }), false, "a tablet on its side stays on the phone layout");
  assert.equal(wantsDesktop({ width: 412, height: 915, finePointer: false }), false);
  assert.equal(wantsDesktop({ ...computer, width: DESKTOP_MIN_WIDTH - 1 }), false, "too narrow for the dock");
  assert.equal(wantsDesktop({ ...computer, height: DESKTOP_MIN_HEIGHT - 1 }), false, "too short for the dock");
  assert.equal(wantsDesktop({ width: DESKTOP_MIN_WIDTH, height: DESKTOP_MIN_HEIGHT, finePointer: true }), true);
});

test("the device's pick between the layouts wins, except in a window too small for the dock", () => {
  assert.equal(wantsDesktop(computer, "phone"), false);
  assert.equal(wantsDesktop({ ...computer, finePointer: false }, "desktop"), true, "a big touch screen can ask for it");
  assert.equal(wantsDesktop({ width: 800, height: 900, finePointer: true }, "desktop"), false);
  assert.equal(layoutChoiceOf("desktop"), "desktop");
  assert.equal(layoutChoiceOf("phone"), "phone");
  assert.equal(layoutChoiceOf(null), "auto", "nothing saved: decide by the window");
  assert.equal(layoutChoiceOf("tv"), "auto");
});

test("keys: 1–9 pick Pages, Space ends the turn, Esc clears, Enter opens chat, letters open tools", () => {
  const free = { typing: false, popupOpen: false };
  assert.deepEqual(hotkeyOf({ key: "1" }, free), { kind: "page", index: 0 });
  assert.deepEqual(hotkeyOf({ key: "9" }, free), { kind: "page", index: 8 });
  assert.equal(hotkeyOf({ key: "0" }, free), null);
  assert.deepEqual(hotkeyOf({ key: " " }, free), { kind: "endTurn" });
  assert.deepEqual(hotkeyOf({ key: "Escape" }, free), { kind: "clear" });
  assert.deepEqual(hotkeyOf({ key: "Enter" }, free), { kind: "chat" });
  assert.deepEqual(hotkeyOf({ key: "r" }, free), { kind: "tool", tool: "story" });
  assert.deepEqual(hotkeyOf({ key: "T" }, free), { kind: "tool", tool: "targets" }, "Caps Lock or Shift doesn't matter");
  assert.equal(hotkeyOf({ key: "x" }, free), null);
  assert.equal(keyOfTool("ask"), "Q");
  assert.equal(keyOfTool("emote"), "E");
});

test("keys do nothing while typing, with a popup open, with a modifier held or on auto-repeat", () => {
  assert.equal(hotkeyOf({ key: "1" }, { typing: true, popupOpen: false }), null);
  assert.equal(hotkeyOf({ key: " " }, { typing: false, popupOpen: true }), null, "Space in a popup is for its buttons");
  assert.equal(hotkeyOf({ key: "r", ctrlKey: true }, { typing: false, popupOpen: false }), null, "Ctrl+R still reloads");
  assert.equal(hotkeyOf({ key: "1", metaKey: true }, { typing: false, popupOpen: false }), null);
  assert.equal(hotkeyOf({ key: "1", altKey: true }, { typing: false, popupOpen: false }), null);
  assert.equal(hotkeyOf({ key: " ", repeat: true }, { typing: false, popupOpen: false }), null, "holding Space can't end two turns");
});

test("the computer layout's words are in the English file, and its styles are in place", () => {
  for (const k of ["desk.map", "desk.space", "desk.spaceAgain", "desk.hintTarget", "desk.hintWalk", "desk.usePhone", "desk.useComputer"]) assert.ok(k in en, k);
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.player-screen\.desktop \{/);
  assert.match(css, /\.desktop\.calm \.pt-actions \{ grid-area: hand;/);
});
