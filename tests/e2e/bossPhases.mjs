// End-to-end: boss phases (shared/bossPhases.ts) on the Firebase emulators. The GM drops a boss to
// half Health from its token popup: it enters its second phase (recovers Stagger, gains Enraged, says
// its line); the GM starts the final phase by hand. Then the Character editor shows its phases.
// Run with `npm run test:e2e -- tests/e2e/bossPhases.mjs`. Set SHOTS_DIR for screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankNpc } from "../../shared/ruleset.ts";
import { cleanPhases } from "../../shared/bossPhases.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-boss-${run}@example.com`, password: "password123", name: "Boss GM" };

const app = initializeApp({ projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com" });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const fns = getFunctions(app);
connectFunctionsEmulator(fns, "127.0.0.1", 5001);

const cred = await createUserWithEmailAndPassword(auth, GM.email, GM.password);
await updateProfile(cred.user, { displayName: GM.name });
await setDoc(doc(db, "users", cred.user.uid), { displayName: GM.name, email: GM.email });
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Boss ${run}` });
const gameId = made.id;

const page = (id, name, kind = "slash") => ({ id, name, kind: "basic", cost: 1, type: "melee", dice: [{ id: id + "d", kind, counter: false, sides: 6, basePower: 2 }], effect: "" });
const claw = page("claw", "Rending Claw");
const roar = page("roar", "Chained Fury", "blunt");
await setDoc(doc(db, "games", gameId, "effects", "enraged"), { name: "Enraged", kind: "status", decay: "none", rules: [], updatedAt: 1 });
const phases = [
  { id: "p2", name: "Unchained", when: { kind: "hp", pct: 50 }, deck: [{ pageId: "roar", copies: 8 }, { pageId: "claw", copies: 4 }], recoverStagger: true, statuses: [{ defId: "enraged", count: 2 }], line: "Enough playing around." },
  { id: "p3", name: "Last Stand", when: { kind: "manual" }, healPct: 20, line: "I won't fall here!" },
];
await setDoc(doc(db, "games", gameId, "enemies", "boss"), { ...blankNpc(), name: "The Chained Knight", rank: 6, side: "enemy", color: "#8e44ad", pages: [claw, roar], deck: [{ pageId: "claw", copies: 12 }], phases });
const res = { hp: 120, maxHp: 120, stagger: 10, maxStagger: 60, light: 4, maxLight: 4, sanity: 0, maxSanity: 15 };
await setDoc(doc(db, "games", gameId, "table", "state"), {
  map: { id: "hall", name: "Hall", width: 12, height: 8 },
  tokens: {
    boss: { id: "boss", name: "The Chained Knight", side: "enemy", x: 6, y: 3, color: "#8e44ad", justice: 2, resources: res, pages: [claw, roar], deck: [{ pageId: "claw", copies: 12 }], templateId: "boss", phases: cleanPhases(phases) },
    hero: { id: "hero", name: "Rook", side: "ally", x: 2, y: 3, color: "#2f6a9b", justice: 0, resources: { ...res, stagger: 60 } },
  },
  log: [],
});

async function eventually(check, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await check();
    } catch (err) {
      if (Date.now() > end) throw err;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

const browser = await chromium.launch();
const errors = [];
const shot = async (p, name, target) => SHOTS && (await (target ?? p).screenshot({ path: join(SHOTS, `${name}.png`) }));
try {
  const ctx = await browser.newContext({ colorScheme: "dark", viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library", "sheet"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const gm = await ctx.newPage();
  gm.on("pageerror", (e) => errors.push(e.message));
  await gm.goto(`${SITE}/login`);
  await gm.fill("input[type=email]", GM.email);
  await gm.fill("input[type=password]", GM.password);
  await gm.click("button.big-button");
  await gm.waitForURL(`${SITE}/`, { timeout: 20_000 });

  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });
  await gm.locator(`.gm-map-frame .token[title="The Chained Knight"]`).click();
  const popup = gm.locator(".token-popup");
  await popup.locator(".tp-phase", { hasText: "Phase 1 of 3" }).waitFor({ timeout: 10_000 });
  await popup.locator(".tp-phase", { hasText: "Next: Unchained · Health at or below 50 %" }).waitFor();
  const health = popup.getByLabel("Health", { exact: true });
  await health.fill("55");
  await health.press("Enter");
  await gm.locator(".gm-log", { hasText: "enters Unchained" }).waitFor({ timeout: 10_000 });
  await gm.locator(".gm-log", { hasText: "Enough playing around." }).waitFor();
  await popup.locator(".tp-phase", { hasText: "Phase 2 of 3: Unchained" }).waitFor();
  await shot(gm, "boss-1-popup");
  await eventually(async () => {
    const b = (await getDoc(doc(db, "games", gameId, "table", "state"))).data().tokens.boss;
    assert.equal(b.phase, 1);
    assert.equal(b.resources.stagger, 60);
    assert.equal(b.effects.find((e) => e.defId === "enraged").count, 2);
    assert.deepEqual(b.deck, [{ pageId: "roar", copies: 8 }, { pageId: "claw", copies: 4 }]);
  }, 30_000);
  console.log("At half Health the boss enters its second phase");

  await popup.getByRole("button", { name: "Start now" }).click();
  await popup.getByRole("button", { name: "Start Last Stand?" }).click();
  await gm.locator(".gm-log", { hasText: "enters Last Stand" }).waitFor({ timeout: 10_000 });
  await popup.locator(".tp-phase", { hasText: "Final phase" }).waitFor();
  console.log("The GM starts the final phase by hand");

  await gm.goto(`${SITE}/games/${gameId}/npcs?npc=boss`);
  const section = gm.locator("details.npc-phases");
  await gm.locator(".npc-preview", { hasText: "The Chained Knight" }).first().click({ timeout: 20_000 }).catch(() => {});
  await section.waitFor({ timeout: 20_000 });
  await section.locator(".phase-card").first().waitFor();
  assert.equal(await section.locator(".phase-card").count(), 2);
  await section.scrollIntoViewIfNeeded();
  await shot(gm, "boss-2-editor", section);
  console.log("The Character editor lists the boss's phases");

  assert.deepEqual(errors, []);
  console.log("Boss phases e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
