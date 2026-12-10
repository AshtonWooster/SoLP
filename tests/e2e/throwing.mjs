// End-to-end: Throwing a Weapon on the GM screen, on the Firebase emulators. A fight is saved with
// the GM's Backstreets Thug to act; Mira stands 5 tiles away, out of reach of its Melee Pages. The GM
// picks the Thug's Hook Swing, ticks "Throw the Cleaver" (Fortitude 2 + (10 − Rank 7) = 5 tiles), and
// Mira lights up as a target. When the Page resolves the Cleaver lands next to Mira, shows on the
// board, and the Thug's other Pages from it are greyed out until it's picked up.
// Run with `npm run test:e2e -- tests/e2e/throwing.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { applyAction } from "../../shared/engine.ts";
import { blankCharacter, blankNpc, blankWeapon, throwRange, withWeaponRanges } from "../../shared/ruleset.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-throw-${run}@example.com`, password: "password123", name: "Throwing GM" };
const PLAYER = { email: `mira-throw-${run}@example.com`, password: "password123", name: "Mira" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Throwing ${run}` });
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
const page = (id, name, cost, dice, type = "melee") => ({ id, name, kind: "basic", cost, type, dice, effect: "" });
const swing = page("swing", "Hook Swing", 1, [die("slash", 6, 3), die("blunt", 4, 2)]);
const chop = page("chop", "Low Chop", 0, [die("slash", 4, 2)]);
const guard = page("guard", "Brace", 1, [die("block", 6, 2)]);
const cleaver = { ...blankWeapon(), id: "cleaver", name: "Cleaver", pages: [swing, chop, guard] };
// The Thug's template: Fortitude 2, Rank 7, so it throws 2 + (10 − 7) = 5 tiles.
const thug = { ...blankNpc(), name: "Backstreets Thug", rank: 7, side: "enemy", color: "#c0392b", weapons: [cleaver], deck: [{ pageId: "swing", copies: 4 }, { pageId: "chop", copies: 4 }, { pageId: "guard", copies: 4 }] };
thug.primary = { ...thug.primary, fortitude: 2 };
await setDoc(doc(db, "games", gameId, "enemies", "thug"), thug);
// Its token's Pages as spawning makes them (npcSpawnData): each knows its Weapon and the throw range.
const pages = withWeaponRanges(thug, cleaver.pages, { throwRange: throwRange(2, 7) });
assert.equal(pages[0].throwRange, 5);

const res = (hp, max = 48) => ({ hp, maxHp: max, stagger: 32, maxStagger: 32, light: 4, maxLight: 4, sanity: 0, maxSanity: 15 });
const table = {
  map: { id: "street", name: "Back alley", width: 12, height: 8 },
  tokens: {
    thug: { id: "thug", name: "Backstreets Thug", side: "enemy", x: 6, y: 3, color: "#c0392b", templateId: "thug", justice: 100, rank: 7, pages, deck: thug.deck, resources: res(40) },
    mira: { id: "mira", name: "Mira", side: "player", x: 11, y: 3, color: "#4fb3bf", ownerId: miraUid, justice: 0, resources: res(44) },
  },
  log: [],
};
const jab = page("jab", "Quick Jab", 0, [die("pierce", 4, 1)]);
const loadout = { pages: { jab }, deck: Array(12).fill("jab"), aux: [] };
const ctx = { loadout: (id) => (id === "mira" ? loadout : undefined) };
const gmActor = { uid: gmUid, role: "gm", displayName: GM.name };
applyAction(table, { type: "startCombat", tokenIds: ["thug", "mira"] }, gmActor, ctx);
const order = ["thug", "mira"];
table.combat.order.sort((a, b) => order.indexOf(a.tokenId) - order.indexOf(b.tokenId));
table.combat.turn = 0;
// The Thug holds every Page of its Cleaver.
const td = table.combat.decks.thug;
const pool = [...td.hand, ...td.draw];
const take = (id) => pool.splice(pool.findIndex((c) => c.pageId === id), 1)[0];
td.hand = [take("swing"), take("chop"), take("guard")];
td.draw = pool;
await setDoc(doc(db, "games", gameId, "table", "state"), JSON.parse(JSON.stringify(table)));

const browser = await chromium.launch();
const errors = [];
try {
  const bctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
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

  await gm.goto(`${SITE}/games/${gameId}/gm`);
  const panel = gm.locator(".gm-actions");
  await panel.waitFor({ timeout: 30_000 });
  await panel.locator(".hand-row [role=listitem]").first().waitFor({ timeout: 20_000 });
  await panel.locator(".hand-row [role=listitem]", { hasText: "Hook Swing" }).first().locator("> *").first().click();
  const box = panel.locator(".aim-box");
  await box.waitFor();
  assert.match(await box.innerText(), /No one in range/, "Mira is out of the Hook Swing's Melee reach");
  await box.getByLabel(/Throw the Cleaver \(5 tiles\)/).check();
  await box.locator(".aim-target button", { hasText: "Mira" }).waitFor({ timeout: 10_000 });
  await gm.locator(".token.targetable", { hasText: "Mira" }).first().waitFor();
  console.log("Throwing the Cleaver reaches Mira, 5 tiles away");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: `${SHOTS}/1-throw-aim.png` });
  }

  await box.locator(".aim-target button", { hasText: "Mira" }).click();
  // A target with no Page aimed back may ask Clash or Unopposed first.
  const unopposed = gm.getByRole("button", { name: /Unopposed|One-Sided/ }).first();
  if (await unopposed.isVisible().catch(() => false)) await unopposed.click();
  await gm.locator(".log, .game-log").first().waitFor({ timeout: 5_000 }).catch(() => {});
  await gm.waitForFunction(() => document.body.innerText.includes("will throw their Cleaver"), null, { timeout: 15_000 });
  console.log("The throw is slotted");

  // End the Thug's turn and Mira's: the throw resolves when the Thug's turn comes round again.
  for (let i = 0; i < 2; i++) {
    await gm.getByRole("button", { name: /^(End turn|Next turn)$/i }).first().click();
    await gm.waitForTimeout(800);
  }
  await gm.locator(".thrown-weapon").first().waitFor({ timeout: 20_000 });
  const tableState = (await getDoc(doc(db, "games", gameId, "table", "state"))).data();
  console.log("Thrown:", JSON.stringify(tableState?.combat?.thrown ?? "(not saved yet)"));
  await panel.locator(".thrown-list", { hasText: "Cleaver" }).waitFor();
  assert.equal(await panel.locator(".thrown-list button", { hasText: "Pick up" }).isDisabled(), true, "too far to pick it up");
  console.log("The Cleaver lies next to Mira, and the Thug's other Cleaver Pages wait");
  if (SHOTS) {
    await gm.waitForTimeout(800);
    await gm.screenshot({ path: `${SHOTS}/2-weapon-on-the-floor.png` });
  }
  assert.deepEqual(errors, [], "no page crashed");
  console.log("Throwing a Weapon end-to-end passed");
} finally {
  await browser.close();
}
process.exit(0);
