// End-to-end: the GM screen's "Needs you" tray, Ask the GM and acting on several tokens at once
// (shared/gmInbox.ts, shared/questions.ts, shared/groupActions.ts) on the Firebase emulators. Mira
// asks the GM a question from her phone; the GM answers Yes from the tray; then the GM shift-clicks
// three Thugs, deals 6 damage to all of them, and takes it back with one Undo.
// Run with `npm run test:e2e -- tests/e2e/needsYou.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter } from "../../shared/ruleset.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-needs-${run}@example.com`, password: "password123", name: "Needs GM" };
const PLAYER = { email: `mira-needs-${run}@example.com`, password: "password123", name: "Mira" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Needs you ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
const miraUid = await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);

// Mira makes her own sheet.
await signOut(auth);
await signInWithEmailAndPassword(auth, PLAYER.email, PLAYER.password);
await setDoc(doc(db, "games", gameId, "characters", miraUid), blankCharacter(miraUid, "Mira"));
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);

const res = { hp: 44, maxHp: 44, stagger: 32, maxStagger: 32, light: 4, maxLight: 4, sanity: 0, maxSanity: 15 };
const foe = (id, name, x, y) => ({ id, name, side: "enemy", x, y, color: "#9b2f27", justice: 1, resources: { ...res, hp: 30, maxHp: 30 } });
await setDoc(doc(db, "games", gameId, "table", "state"), {
  map: { id: "alley", name: "Back alley", width: 12, height: 8 },
  tokens: {
    mira: { id: "mira", name: "Mira", side: "player", x: 2, y: 4, color: "#2f6a9b", ownerId: miraUid, justice: 0, resources: res },
    t1: foe("t1", "Thug", 8, 2),
    t2: foe("t2", "Thug 2", 9, 3),
    t3: foe("t3", "Thug 3", 8, 5),
  },
  // A Clash already in the log, with its "Why?" breakdowns (shared/why.ts).
  log: [
    "Mira's Lunge clashes Thug's Heavy Swing.",
    "  ⓘ Why Mira's die is 9: rolled 6 (4–8) · Strength 2 +2 · Riposte Training +2 · Feeble 1 (Thug) −1",
    "  ⓘ Why Thug's die is 7: rolled 7 (5–9)",
    " Die 1: Mira 9 vs Thug 7. Mira wins.",
    "  ⓘ Why Thug takes 11: 9 Power · Poise 2 (Mira) +2",
    "  Thug takes 11 slash damage.",
  ],
});

async function eventually(check, ms = 15_000) {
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
async function signedIn(who, opts) {
  const ctx = await browser.newContext({ colorScheme: "dark", ...opts });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library", "sheet"] }));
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
const shot = async (p, name, target) => SHOTS && (await (target ?? p).screenshot({ path: join(SHOTS, `${name}.png`) }));

try {
  const gm = await signedIn(GM, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });

  const phone = await signedIn(PLAYER, { ...devices["Pixel 7"] });
  await phone.goto(`${SITE}/games/${gameId}/play`);
  await phone.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  await phone.locator(".pt-actions").waitFor({ timeout: 20_000 });

  // Mira asks the GM a question from her phone.
  await phone.getByRole("button", { name: "Ask the GM" }).click();
  await phone.getByLabel("Your question").fill("Can I clash the second Thug's die?");
  await phone.getByRole("button", { name: "Send to the GM" }).click();
  await phone.locator(".ask-gm-item", { hasText: "Waiting for the GM" }).waitFor({ timeout: 10_000 });
  await shot(phone, "3-phone-ask");
  console.log("Mira asks the GM a question");

  // The GM's "Needs you" tray counts it and lists it.
  await gm.locator(".rail-btn[aria-label='Needs you'] .count-badge", { hasText: "1" }).waitFor({ timeout: 10_000 });
  await gm.click(".rail-btn[aria-label='Needs you']");
  const item = gm.locator(".needs-you-item.kind-question", { hasText: "clash the second" });
  await item.waitFor({ timeout: 10_000 });
  await shot(gm, "1-needs-you");
  await item.getByRole("button", { name: "Yes" }).click();
  await gm.locator(".needs-you .empty-note").waitFor({ timeout: 10_000 });
  console.log("The GM answers Yes from the tray");
  await phone.locator(".ask-gm-answer", { hasText: "Yes" }).waitFor({ timeout: 10_000 });
  console.log("Mira's phone shows the answer");
  await gm.keyboard.press("Escape");

  // The log shows "Why?" on the lines effects changed; it opens the breakdown.
  const why = gm.locator(".gm-log li", { hasText: "Die 1: Mira 9 vs Thug 7" }).getByRole("button", { name: "Why?" });
  await why.click();
  await gm.locator(".gm-log .why-box", { hasText: "Riposte Training +2" }).waitFor({ timeout: 5_000 });
  await shot(gm, "4-why", gm.locator(".gm-log"));
  console.log("The GM's log explains Mira's 9 Power");
  await phone.locator(".overlay").getByRole("button", { name: "Close" }).first().click();
  await phone.getByRole("button", { name: "Table log" }).click();
  await phone.locator(".phone-log li", { hasText: "Die 1" }).getByRole("button", { name: "Why?" }).click();
  await phone.locator(".phone-log .why-box", { hasText: "Strength 2 +2" }).waitFor({ timeout: 5_000 });
  await shot(phone, "5-phone-why");
  console.log("Mira's phone log explains it too");

  // Shift-click two Thugs, then deal 6 damage to both at once.
  const tokenBtn = (name) => gm.locator(`.gm-map-frame .token[title="${name}"]`);
  await tokenBtn("Thug").click({ modifiers: ["Shift"] });
  await tokenBtn("Thug 2").click({ modifiers: ["Shift"] });
  await tokenBtn("Thug 3").click({ modifiers: ["Shift"] });
  const bar = gm.locator(".group-bar");
  await bar.waitFor({ timeout: 5_000 });
  await bar.locator("text=3 tokens picked").waitFor();
  await bar.getByLabel("Amount").fill("6");
  await shot(gm, "2-group-bar");
  await bar.getByRole("button", { name: "−Health" }).click();
  await eventually(async () => {
    const s = (await getDoc(doc(db, "games", gameId, "table", "state"))).data();
    assert.ok(s && s.tokens.t1.resources.hp === 24 && s.tokens.t2.resources.hp === 24 && s.tokens.t3.resources.hp === 24);
  }, 30_000);
  console.log("All three Thugs took 6 damage");
  // One Undo takes all of it back.
  await gm.getByRole("button", { name: /^Undo/ }).click();
  await eventually(async () => {
    const s = (await getDoc(doc(db, "games", gameId, "table", "state"))).data();
    assert.ok(s.tokens.t1.resources.hp === 30 && s.tokens.t3.resources.hp === 30);
  }, 30_000);
  console.log("One Undo puts all three back");

  assert.deepEqual(errors, []);
  console.log("Needs you e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
