// End-to-end: starting kits, the Share picture with its deck code, and the Rank Up card
// (shared/kits.ts, shared/shareCard.ts, shared/deckCode.ts, shared/rankUp.ts) on the Firebase
// emulators. The GM saves Rook's build as a kit and opens Share on it; Mira, new to the game, picks
// the kit on "Create your character"; then the GM raises Mira's Rank and her phone shows the card.
// Run with `npm run test:e2e -- tests/e2e/shareKits.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter } from "../../shared/ruleset.ts";
import { decodeDeck } from "../../shared/deckCode.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-kits-${run}@example.com`, password: "password123", name: "Kits GM" };
const ROOK = { email: `rook-kits-${run}@example.com`, password: "password123", name: "Rook" };
const MIRA = { email: `mira-kits-${run}@example.com`, password: "password123", name: "Mira" };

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

await account(GM);
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Thorns ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);

let n = 0;
const die = (kind, lo, hi) => ({ id: `d${n++}`, kind, counter: false, sides: hi - lo + 1, basePower: lo - 1 });
const page = (id, name, cost, dice) => ({ id, name, kind: "basic", cost, type: "melee", dice, effect: "" });
const rookUid = await account(ROOK);
await httpsCallable(fns, "joinGame")({ code });
const rook = blankCharacter(rookUid, "Rook");
rook.details.occupation = "Fixer, Thorn Office";
rook.details.age = "27";
rook.primary = { fortitude: 1, prudence: 1, justice: 1, temperance: 1 };
rook.secondary = { ...rook.secondary, athletics: 2, insight: 2, medicine: 2 };
rook.proficiencies = [
  { id: "pf1", name: "Blade Mastery", description: "", passives: [] },
  { id: "pf2", name: "Quick Step", description: "", passives: [] },
];
const pages = [
  page("lunge", "Lunge", 1, [die("pierce", 3, 7), die("pierce", 2, 5)]),
  page("parry", "Parry", 0, [die("block", 3, 6)]),
  page("riposte", "Riposte", 2, [die("evade", 2, 6), die("slash", 4, 8)]),
  page("flurry", "Thorn Flurry", 3, [die("slash", 3, 6), die("slash", 3, 6), die("pierce", 4, 9)]),
];
rook.weapons = [{ id: "rapier", name: "Thorn Rapier", description: "", passives: [], pages, hands: 1 }];
rook.armor = { id: "coat", name: "Leather Coat", description: "", passives: [], pages: [] };
rook.deck = [
  { pageId: "lunge", copies: 4 },
  { pageId: "parry", copies: 4 },
  { pageId: "riposte", copies: 3 },
  { pageId: "flurry", copies: 1 },
];
await setDoc(doc(db, "games", gameId, "characters", rookUid), rook);
await signOut(auth);
const miraUid = await account(MIRA);
await httpsCallable(fns, "joinGame")({ code });
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);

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
  await gm.goto(`${SITE}/games/${gameId}/characters/${rookUid}`);
  await gm.getByRole("button", { name: "Starting kits" }).click();
  const kits = gm.getByRole("dialog", { name: "Starting kits" });
  await kits.getByText("No kits yet").waitFor({ timeout: 10_000 });
  await kits.getByLabel("Name").fill("Thorn Duelist");
  await kits.getByLabel("One line about it").fill("A quick blade that parries and strikes back");
  await kits.getByRole("button", { name: "Save as a kit" }).click();
  await kits.locator(".kit-list li", { hasText: "Thorn Duelist" }).waitFor({ timeout: 10_000 });
  await shot(gm, "kits-1-gm");
  console.log("The GM saves Rook's build as a starting kit");
  await gm.keyboard.press("Escape");

  await gm.getByRole("button", { name: "Share" }).click();
  const share = gm.getByRole("dialog", { name: "Share Rook" });
  await share.locator("canvas.share-canvas").waitFor();
  await gm.waitForTimeout(800);
  const deckCode = await share.getByLabel("Deck code", { exact: true }).inputValue();
  const read = decodeDeck(deckCode);
  assert.equal(read.weapons[0].name, "Thorn Rapier");
  assert.equal(read.deck.reduce((a, e) => a + e.copies, 0), 12);
  // The canvas really drew something (not a blank or tainted canvas).
  const drawn = await share.locator("canvas.share-canvas").evaluate((c) => c.toDataURL("image/png").length);
  assert.ok(drawn > 20_000, `picture drawn (${drawn} bytes)`);
  await shot(gm, "share-1-dialog");
  await shot(gm, "share-2-card", share.locator("canvas.share-canvas"));
  console.log("Share draws the picture and gives a deck code that reads back");
  await gm.keyboard.press("Escape");

  const mira = await signedIn(MIRA, { ...devices["Pixel 7"] });
  await mira.goto(`${SITE}/games/${gameId}/characters/${miraUid}`);
  const kitCard = mira.getByRole("button", { name: /Thorn Duelist/ });
  await kitCard.waitFor({ timeout: 15_000 });
  await shot(mira, "kits-2-picker");
  await kitCard.click();
  await eventually(async () => {
    const d = (await getDoc(doc(db, "games", gameId, "characters", miraUid))).data();
    assert.equal(d?.weapons?.[0]?.name, "Thorn Rapier");
    assert.equal(d.name, "Mira");
    assert.equal(d.proficiencies.length, 2);
  });
  console.log("Mira picks the kit and her sheet gets its build");

  // The Rank Up card: Mira's phone is open when the GM raises her Rank.
  await mira.goto(`${SITE}/games/${gameId}/play`);
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });
  await mira.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  await mira.locator(".pt-actions").waitFor({ timeout: 20_000 });
  await mira.waitForTimeout(500);
  await updateDoc(doc(db, "games", gameId, "characters", miraUid), { rank: 8 });
  const card = mira.getByRole("dialog", { name: "Rank 8" });
  await card.waitFor({ timeout: 15_000 });
  await card.getByText("Rank 9 → Rank 8").waitFor();
  await card.getByText("Pick 4 more Proficiencies").waitFor();
  await shot(mira, "rankup-1-phone");
  await card.getByRole("button", { name: "Later" }).click();
  await card.waitFor({ state: "detached" });
  // Seen: a reload doesn't show it again.
  await mira.reload();
  await mira.locator(".pt-actions").waitFor({ timeout: 45_000 });
  await mira.waitForTimeout(1500);
  assert.equal(await mira.getByRole("dialog", { name: "Rank 8" }).count(), 0);
  console.log("Mira's phone shows the Rank Up card once");

  assert.deepEqual(errors, []);
  console.log("Share, kits and Rank Up e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
