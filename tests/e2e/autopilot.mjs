// End-to-end: the Enemy autopilot and clash odds on the GM screen (shared/autopilot.ts,
// shared/clashOdds.ts), on the Firebase emulators. A fight is saved mid-round: Mira has swung a big
// Page at the hurt Boss, and it's the Guard's turn. The Guard plays Guardian, so the autopilot's first
// step Clashes Mira's Page; the GM changes nothing, plays it with a click, and the clash preview shows
// the odds. The GM also sees Mira's hand in her token popup, and the Guard's behaviour on its sheet.
// Run with `npm run test:e2e -- tests/e2e/autopilot.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { applyAction } from "../../shared/engine.ts";
import { blankCharacter, blankNpc } from "../../shared/ruleset.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-ap-${run}@example.com`, password: "password123", name: "Autopilot GM" };
const PLAYER = { email: `mira-${run}@example.com`, password: "password123", name: "Mira" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Autopilot ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
const miraUid = await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
await setDoc(doc(db, "games", gameId, "characters", miraUid), blankCharacter(miraUid, "Mira"));
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);

let n = 0;
const die = (kind, sides, basePower) => ({ id: `d${n++}`, kind, counter: false, sides, basePower });
const page = (id, name, cost, dice) => ({ id, name, kind: "basic", cost, type: "melee", dice, effect: "" });
const parry = page("parry", "Shield Parry", 1, [die("block", 6, 4), die("slash", 6, 2)]);
const shove = page("shove", "Shove", 0, [die("blunt", 4, 2)]);
const lunge = page("lunge", "Lunge", 2, [die("pierce", 8, 3), die("slash", 6, 2)]);
const claw = page("claw", "Rusty Hook", 1, [die("slash", 6, 2)]);
const crush = page("crush", "Overhead Crush", 2, [die("blunt", 8, 6), die("blunt", 6, 4)]);
const jab = page("jab", "Quick Jab", 0, [die("pierce", 4, 1)]);
const feint = page("feint", "Feint", 1, [die("evade", 6, 2), die("slash", 4, 1)]);

// The Guard plays Guardian and treats its Lunge as a Finisher.
await setDoc(doc(db, "games", gameId, "enemies", "guard"), { ...blankNpc(), name: "Backstreets Guard", rank: 7, side: "enemy", color: "#c0392b", pages: [parry, shove, lunge], deck: [{ pageId: "parry", copies: 4 }, { pageId: "shove", copies: 4 }, { pageId: "lunge", copies: 4 }], behavior: { preset: "guardian", traits: { cruelty: 6 }, pageHints: { lunge: "finisher" } } });
await setDoc(doc(db, "games", gameId, "enemies", "boss"), { ...blankNpc(), name: "Hook Boss", rank: 6, side: "enemy", color: "#8e44ad", pages: [claw], deck: [{ pageId: "claw", copies: 6 }] });
await updateDoc(doc(db, "games", gameId), { "settings.enemyAutopilot": true });

// The fight, saved mid-round: Mira, then the Guard, then the Boss.
const res = (hp, max = 48) => ({ hp, maxHp: max, stagger: 32, maxStagger: 32, light: 4, maxLight: 4, sanity: 0, maxSanity: 15 });
const table = {
  map: { id: "street", name: "Back alley", width: 12, height: 8 },
  tokens: {
    mira: { id: "mira", name: "Mira", side: "player", x: 4, y: 3, color: "#4fb3bf", ownerId: miraUid, justice: 100, resources: res(44) },
    guard: { id: "guard", name: "Backstreets Guard", side: "enemy", x: 5, y: 4, color: "#c0392b", templateId: "guard", justice: 0, rank: 7, pages: [parry, shove, lunge], deck: [{ pageId: "parry", copies: 4 }, { pageId: "shove", copies: 4 }, { pageId: "lunge", copies: 4 }], resources: res(40) },
    boss: { id: "boss", name: "Hook Boss", side: "enemy", x: 5, y: 3, color: "#8e44ad", templateId: "boss", justice: -100, rank: 6, pages: [claw], deck: [{ pageId: "claw", copies: 6 }], resources: res(14, 60) },
  },
  log: [],
};
const loadout = { pages: { crush, jab, feint }, deck: [...Array(4).fill("crush"), ...Array(4).fill("jab"), ...Array(4).fill("feint")], aux: [] };
const ctx = { loadout: (id) => (id === "mira" ? loadout : undefined) };
const gmActor = { uid: gmUid, role: "gm", displayName: GM.name };
applyAction(table, { type: "startCombat", tokenIds: ["mira", "guard", "boss"] }, gmActor, ctx);
const order = ["mira", "guard", "boss"];
table.combat.order.sort((a, b) => order.indexOf(a.tokenId) - order.indexOf(b.tokenId));
// Mira holds a Crush, and swings it at the Boss.
const deck = table.combat.decks.mira;
if (!deck.hand.some((c) => c.pageId === "crush")) {
  const i = deck.draw.findIndex((c) => c.pageId === "crush");
  deck.hand.push(...deck.draw.splice(i, 1));
}
const card = deck.hand.find((c) => c.pageId === "crush");
applyAction(table, { type: "aim", source: "hand", cardId: card.id }, gmActor, ctx);
applyAction(table, { type: "slot", targets: ["boss"] }, gmActor, ctx);
applyAction(table, { type: "endTurn" }, gmActor, ctx);
assert.equal(table.combat.order[table.combat.turn].tokenId, "guard");
// The Guard has two Speed Dice and holds a Parry, a Lunge and two Shoves.
table.combat.order.find((x) => x.tokenId === "guard").dice = 2;
const gd = table.combat.decks.guard;
const pool = [...gd.hand, ...gd.draw];
const take = (id) => pool.splice(pool.findIndex((c) => c.pageId === id), 1)[0];
gd.hand = [take("parry"), take("lunge"), take("shove"), take("shove")];
gd.draw = pool;
await setDoc(doc(db, "games", gameId, "table", "state"), JSON.parse(JSON.stringify(table)));
console.log(`game ${gameId}`);

const browser = await chromium.launch();
const errors = [];
try {
  const bctx = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await bctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const gm = await bctx.newPage();
  gm.on("pageerror", (e) => errors.push(e.message));
  await gm.goto(`${SITE}/login`);
  await gm.fill("input[type=email]", GM.email);
  await gm.fill("input[type=password]", GM.password);
  await gm.click("button.big-button");
  await gm.waitForURL(`${SITE}/`, { timeout: 20_000 });

  // The Guard's turn: the autopilot plans, and its first Page step Clashes Mira's Crush to save the Boss.
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  const popup = gm.locator(".turn-popup");
  const pilot = popup.locator(".autopilot");
  await pilot.locator(".ap-step").first().waitFor({ timeout: 45_000 });
  const firstSlot = pilot.locator(".ap-step", { hasText: "Speed Die" }).first();
  const reason = await firstSlot.locator(".ap-reason").innerText();
  console.log(`Autopilot: ${reason}`);
  assert.match(reason, /Clash Mira's Overhead Crush/);
  assert.match(reason, /saves Hook Boss/);
  if (SHOTS) await popup.screenshot({ path: `${SHOTS}/1-autopilot-steps.png` });

  // Change: the step's Page, target and how it lands can all be picked; the odds show.
  await firstSlot.getByRole("button", { name: "Change" }).click();
  await firstSlot.locator(".ap-edit").waitFor();
  assert.match(await firstSlot.locator(".ap-edit").innerText(), /Wins \d+% of dice/);
  if (SHOTS) await popup.screenshot({ path: `${SHOTS}/2-autopilot-change.png` });

  // Nothing played yet; the GM's click plays it.
  assert.equal((await gm.evaluate(() => document.querySelectorAll(".ap-step").length)) > 1, true);
  await firstSlot.getByRole("button", { name: "Do it" }).click();
  await popup.locator(".clash-preview .cp-odds", { hasText: /Wins \d+%/ }).first().waitFor({ timeout: 15_000 });
  await pilot.locator(".ap-step").first().waitFor({ timeout: 20_000 });
  if (SHOTS) await popup.screenshot({ path: `${SHOTS}/3-clash-odds.png` });
  console.log("The GM played the suggested Clash, and the clash preview shows odds");

  // Mira's token: the GM sees her hand.
  await popup.locator(".popup-head button[aria-label=Close]").click();
  await gm.locator(".gm-map-area .token", { hasText: "Mira" }).first().click();
  const tp = gm.locator(".token-popup");
  await tp.locator(".tp-hand").waitFor({ timeout: 10_000 });
  assert.match(await tp.locator(".tp-hand").innerText(), /hand \(\d+ pages?\)/i);
  if (SHOTS) await tp.screenshot({ path: `${SHOTS}/4-player-hand.png` });
  console.log("The GM sees Mira's hand");

  // The Guard's behaviour on its sheet.
  await gm.goto(`${SITE}/games/${gameId}/npcs?npc=guard`);
  const behavior = gm.locator(".npc-behavior");
  await gm.locator(".npc-preview", { hasText: "Backstreets Guard" }).first().click({ timeout: 20_000 }).catch(() => {});
  await behavior.waitFor({ timeout: 20_000 });
  await behavior.locator("summary").click();
  assert.equal(await behavior.getByLabel("Behaviour preset").inputValue(), "guardian");
  assert.equal(await behavior.getByLabel("How it uses Lunge").inputValue(), "finisher");
  await behavior.getByLabel("Behaviour preset").selectOption("hunter");
  await new Promise((r) => setTimeout(r, 2500));
  const saved = (await getDoc(doc(db, "games", gameId, "enemies", "guard"))).data();
  assert.equal(saved.behavior.preset, "hunter");
  assert.deepEqual(saved.behavior.pageHints, { lunge: "finisher" });
  if (SHOTS) await behavior.screenshot({ path: `${SHOTS}/5-behaviour.png` });
  console.log("The Guard's behaviour saves on its sheet");

  assert.deepEqual(errors, [], "no page crashed");
  console.log("Autopilot test passed");
} finally {
  await browser.close();
}
process.exit(0);
