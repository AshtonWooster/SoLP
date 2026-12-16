// The player's screen on a computer (shared/desktopPlay.ts, design/desktop-player option A): the map,
// turn order, chat and the log beside the hand; 1–9 pick Pages, a click on the map aims them, Space ends
// the turn; out of combat the tools fill the dock. Clash odds show only with the Game setting "Players see
// clash odds". SHOTS_DIR saves dark screenshots.
// Run with `npm run test:e2e -- tests/e2e/desktopPlayer.mjs`.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { applyAction } from "../../shared/engine.ts";
import { blankCharacter } from "../../shared/ruleset.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-desk-${run}@example.com`, password: "password123", name: "Desk GM" };
const PLAYER = { email: `mira-desk-${run}@example.com`, password: "password123", name: "Mira" };

const app = initializeApp({ projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com" });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const fns = getFunctions(app);
connectFunctionsEmulator(fns, "127.0.0.1", 5001);

async function account({ email, password, name }) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(cred.user, { displayName: name });
  await setDoc(doc(db, "users", cred.user.uid), { displayName: name, email });
  return cred.user.uid;
}
const gmUid = await account(GM);
const games = [];
for (const name of ["Warehouse district", "Warehouse 7"]) {
  const { data } = await httpsCallable(fns, "createGame")({ name: `${name} ${run}` });
  const code = (await getDoc(doc(db, "games", data.id, "gm", "meta"))).data().inviteCode;
  games.push({ id: data.id, code });
}
const [calmGame, fightGame] = games;
await signOut(auth);
const miraUid = await account(PLAYER);
for (const g of games) {
  await httpsCallable(fns, "joinGame")({ code: g.code });
  await setDoc(doc(db, "games", g.id, "characters", miraUid), blankCharacter(miraUid, "Mira"));
}
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);

let n = 0;
const die = (kind, sides, basePower) => ({ id: `d${n++}`, kind, counter: false, sides, basePower });
const page = (id, name, cost, dice) => ({ id, name, kind: "basic", cost, type: "melee", dice, effect: "" });
const pages = {
  jab: page("jab", "Quick Jab", 0, [die("pierce", 4, 1), die("slash", 6, 2)]),
  crush: page("crush", "Overhead Crush", 2, [die("blunt", 8, 2), die("blunt", 6, 1)]),
  parry: page("parry", "Shield Parry", 1, [die("block", 6, 2), die("slash", 4, 1)]),
  step: page("step", "Sidestep", 0, [die("evade", 5, 1)]),
};
const swipe = page("swipe", "Swipe", 0, [die("slash", 6, 2)]);
const res = (hp, max = 48) => ({ hp, maxHp: max, stagger: 32, maxStagger: 32, light: 4, maxLight: 4, sanity: 0, maxSanity: 15 });
const now = Date.now();
const chat = [
  { id: "c1", by: gmUid, name: GM.name, gm: true, text: "Rain hisses on the cobbles. The side door of Warehouse 7 is ajar.", at: now - 180_000 },
  { id: "c2", by: "someone", name: "Dante", color: "#3b6fd0", text: "I hear voices inside. At least three.", at: now - 60_000 },
];
const calm = {
  map: { id: "street", name: "Warehouse district", width: 18, height: 11 },
  tokens: {
    mira: { id: "mira", name: "Mira", side: "player", x: 7, y: 5, color: "#4fb3bf", ownerId: miraUid, justice: 0, resources: res(44) },
    dante: { id: "dante", name: "Dante", side: "player", x: 6, y: 4, color: "#3b6fd0", justice: 0, resources: res(30) },
    mara: { id: "mara", name: "Old Mara", side: "neutral", x: 3, y: 4, color: "#8a7a5a", justice: 0, resources: res(20) },
  },
  log: ["Dante rolled a Story Roll: 14 (Perception)."],
  chat,
};
await setDoc(doc(db, "games", calmGame.id, "table", "state"), JSON.parse(JSON.stringify(calm)));

const fight = {
  map: { id: "inside", name: "Warehouse 7", width: 18, height: 11 },
  tokens: {
    thug: { id: "thug", name: "Backstreets Thug", side: "enemy", x: 9, y: 5, color: "#c0392b", justice: 100, rank: 7, pages: [swipe], deck: [{ pageId: "swipe", copies: 12 }], resources: res(40) },
    hook: { id: "hook", name: "Hook Boss", side: "enemy", x: 13, y: 3, color: "#7d2a7a", justice: 100, rank: 6, pages: [swipe], deck: [{ pageId: "swipe", copies: 12 }], resources: res(60, 60) },
    mira: { id: "mira", name: "Mira", side: "player", x: 8, y: 5, color: "#4fb3bf", ownerId: miraUid, justice: 0, resources: res(44) },
    dante: { id: "dante", name: "Dante", side: "player", x: 7, y: 3, color: "#3b6fd0", justice: 0, resources: res(30) },
  },
  log: [],
  chat,
};
const loadout = { pages, deck: ["jab", "jab", "crush", "parry", "step", "jab", "crush", "parry", "step", "jab", "step", "parry"], aux: [] };
const gmActor = { uid: gmUid, role: "gm", displayName: GM.name };
applyAction(fight, { type: "startCombat", tokenIds: ["thug", "mira", "hook"] }, gmActor, { loadout: (id) => (id === "mira" ? loadout : undefined) });
// The Thug goes first and swings at Mira, so her Page can Clash with his.
fight.combat.order.sort((a, b) => (a.tokenId === "thug" ? -1 : a.tokenId === "mira" ? 0 : 1) - (b.tokenId === "thug" ? -1 : b.tokenId === "mira" ? 0 : 1));
for (const c of fight.combat.order) c.dice = c.tokenId === "mira" ? 2 : 1;
fight.combat.turn = 0;
applyAction(fight, { type: "aim", source: "hand", cardId: fight.combat.decks.thug.hand[0].id }, gmActor);
applyAction(fight, { type: "slot", targets: ["mira"] }, gmActor);
applyAction(fight, { type: "endTurn" }, gmActor);
assert.equal(fight.combat.order[fight.combat.turn].tokenId, "mira");
await setDoc(doc(db, "games", fightGame.id, "table", "state"), JSON.parse(JSON.stringify(fight)));

const browser = await chromium.launch();
const errors = [];
async function signedIn(who, opts) {
  const ctx = await browser.newContext({ colorScheme: "dark", ...opts });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${who.name}: ${e.message}`));
  await p.goto(`${SITE}/login`);
  await p.fill("input[type=email]", who.email);
  await p.fill("input[type=password]", who.password);
  await p.click("button.big-button");
  await p.waitForURL(`${SITE}/`, { timeout: 20_000 });
  return p;
}
const shot = async (p, name) => SHOTS && (await p.screenshot({ path: join(SHOTS, `${name}.png`) }));
/** Nothing scrolls sideways, and every part of the layout is on screen. */
async function fitsWindow(p, label) {
  const out = await p.evaluate(() => {
    const bad = [];
    if (document.scrollingElement.scrollWidth > innerWidth + 1) bad.push("the page scrolls sideways");
    for (const sel of [".pd-map", ".pd-side", ".player-top", ".pt-actions", ".end-turn"]) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 20 || r.height < 20 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1 || r.top < -1) bad.push(`${sel} is off screen or squashed`);
    }
    return bad;
  });
  assert.deepEqual(out, [], label);
}

try {
  const gm = await signedIn(GM, { viewport: { width: 1440, height: 900 } });
  await gm.goto(`${SITE}/games/${calmGame.id}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });

  // ---- Out of combat: the map, chat and log, with the tools in the dock ----
  const desk = await signedIn(PLAYER, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await desk.goto(`${SITE}/games/${calmGame.id}/play`);
  await desk.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  await desk.locator(".player-screen.desktop.calm").waitFor({ timeout: 20_000 });
  await desk.locator(".pd-map .map-viewport").waitFor();
  assert.match(await desk.locator(".pd-side .chat-panel").innerText(), /I hear voices inside/);
  assert.match(await desk.locator(".pd-side .pd-log").innerText(), /Story Roll: 14/);
  assert.equal(await desk.locator(".player-bottom").isVisible(), false, "no hand out of combat");
  const dock = await desk.locator(".pt-actions").boundingBox();
  assert.ok(dock.y > 450, "the tools sit in the dock under the map out of combat");
  assert.equal(await desk.locator('.pt-actions button[aria-label="Ask the GM"] .act-key').innerText(), "Q");
  await fitsWindow(desk, "1440x900, out of combat");
  console.log("Out of combat: map, chat and log on screen; the tools fill the dock with their keys");

  // Enter jumps to the chat box; the line goes to the table.
  await desk.keyboard.press("Enter");
  assert.equal(await desk.evaluate(() => document.activeElement?.closest(".pd-side") !== null), true);
  await desk.keyboard.type("Let's ask Old Mara first.");
  await desk.keyboard.press("Enter");
  await desk.locator(".pd-side .chat-line", { hasText: "Let's ask Old Mara first." }).waitFor({ timeout: 15_000 });
  await desk.locator(".pd-side .chat-say input").blur();
  // A letter opens its tool; typing in the chat box doesn't.
  await desk.keyboard.press("q");
  await desk.locator(".overlay", { hasText: "Ask the GM" }).waitFor();
  await desk.locator(".overlay .overlay-head button.icon").click();
  console.log("Enter opens the chat box and Q opens Ask the GM");

  // Walking: click a tile on the map and Mira goes there.
  const grid = desk.locator(".pd-map .grid").first();
  const box = await grid.boundingBox();
  const tile = box.width / calm.map.width;
  await desk.mouse.click(box.x + tile * 10.5, box.y + tile * 6.5);
  await desk.waitForFunction(() => {
    const el = [...document.querySelectorAll(".pd-map .token")].find((t) => t.textContent?.includes("Mira"));
    return el && el.style.gridColumn.startsWith("11");
  }, null, { timeout: 15_000 });
  console.log("Clicking a tile walks there");
  await desk.waitForTimeout(600);
  await shot(desk, "2-out-of-combat");

  // The layout can be switched on this computer, and back.
  await desk.getByRole("button", { name: "Use the phone layout on this computer" }).click();
  await desk.locator(".player-screen:not(.desktop)").waitFor();
  await desk.getByRole("button", { name: /Use the computer layout/ }).click();
  await desk.locator(".player-screen.desktop").waitFor();
  console.log("Phone view and Computer view switch the layout on this computer");

  // A phone never gets it.
  const phone = await signedIn(PLAYER, { ...devices["Pixel 7"] });
  await phone.goto(`${SITE}/games/${calmGame.id}/play`);
  await phone.locator(".pt-actions").waitFor({ timeout: 45_000 });
  assert.equal(await phone.locator(".player-screen.desktop").count(), 0);
  assert.equal(await phone.locator(".layout-switch").count(), 0);
  await phone.context().close();
  console.log("A phone keeps the phone layout");

  // ---- In combat ----
  await gm.goto(`${SITE}/games/${fightGame.id}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });
  await desk.goto(`${SITE}/games/${fightGame.id}/play`);
  await desk.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  await desk.locator(".player-screen.desktop.in-combat").waitFor({ timeout: 20_000 });
  assert.match(await desk.locator(".pd-turns").innerText(), /Mira[\s\S]*Hook Boss/);
  assert.equal(await desk.locator(".hand-key").first().innerText(), "1");
  const bar = await desk.locator(".pt-actions").boundingBox();
  assert.ok(bar.y < 80, "in combat the tools are a bar over the map");
  await fitsWindow(desk, "1440x900, in combat");

  // Odds off (the Game setting): aiming at the Thug shows the Clash, without a chance to win.
  // The hand is shuffled: press the number over Quick Jab.
  const names = await desk.locator(".hand-row [role=listitem]").allInnerTexts();
  const jabAt = names.findIndex((x) => /Quick Jab/i.test(x));
  assert.ok(jabAt >= 0 && jabAt < 9, `Quick Jab in the hand: ${names.join(" | ")}`);
  await desk.keyboard.press(String(jabAt + 1));
  await desk.locator(".pd-map-hint", { hasText: "Click who Quick Jab is for" }).waitFor();
  await desk.locator(".pd-map .token", { hasText: "Backstreets Thug" }).click();
  const choice = desk.locator(".overlay").filter({ has: desk.locator(".clash-preview") });
  await choice.waitFor({ timeout: 15_000 });
  assert.doesNotMatch(await choice.innerText(), /Wins \d/);
  await choice.locator(".overlay-head button.icon").click();
  console.log("A number key picks a Page and a click on the map aims it; no odds with the setting off");

  // Odds on.
  await updateDoc(doc(db, "games", fightGame.id), { "settings.playersSeeClashOdds": true });
  await desk.waitForTimeout(1200);
  await desk.locator(".pd-map .token", { hasText: "Backstreets Thug" }).click();
  await choice.waitFor({ timeout: 15_000 });
  await desk.waitForFunction(() => /Wins \d/.test(document.querySelector(".clash-preview")?.textContent ?? ""), null, { timeout: 15_000 });
  console.log("With Players see clash odds on, the Clash shows the chance to win");
  await desk.waitForTimeout(400);
  await shot(desk, "1-in-combat-clash-odds");
  await choice.getByRole("button", { name: /Clash/ }).first().click();
  await desk.locator(".player-slots").getByText("Quick Jab").first().waitFor({ timeout: 15_000 });
  await desk.waitForTimeout(500);
  await shot(desk, "3-in-combat-slotted");

  // Space asks twice while a Speed Die is free and Light is left, then ends the turn.
  await desk.locator("body").click({ position: { x: 5, y: 5 } });
  await desk.keyboard.press("Space");
  await desk.locator(".player-msg", { hasText: "Press Space again" }).waitFor();
  await desk.keyboard.press("Space");
  await desk.waitForFunction(() => !document.querySelector(".end-turn"), null, { timeout: 15_000 });
  console.log("Space twice ends the turn");

  // Small computer windows still fit.
  for (const [w, h] of [[1100, 600], [1920, 1080]]) {
    await desk.setViewportSize({ width: w, height: h });
    await desk.waitForTimeout(400);
    await fitsWindow(desk, `${w}x${h}`);
  }
  console.log("Fits 1100x600 to 1920x1080");

  assert.deepEqual(errors, []);
  console.log("Desktop player screen: all checks passed");
} finally {
  await browser.close();
}
process.exit(0);
