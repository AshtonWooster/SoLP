// End-to-end: ideas from other virtual tabletops (design/vtt-research.md), on the Firebase emulators.
// A fight is saved with the GM's Backstreets Thug to act first and Mira (who rolls her own dice) next.
// - Call link: the game's page and Mira's phone get "Join the call".
// - Plan ahead: while the Thug acts, Mira picks Quick Jab and the Thug; when her turn comes, "Use it".
// - Roll your own dice: her phone asks what her two dice rolled; the log marks it when the Page hits.
// - Rules quick look: tapping "Staggered" on the Page shows a short card.
// - Map pings: the GM Alt-clicks the map; the board and Mira's phone map show the ping.
// - Round summary: when round 2 ends, the GM screen sums it up (the Thug lost Health, Mira dealt it).
// Run with `npm run test:e2e -- tests/e2e/vttFeatures.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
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
const GM = { email: `gm-vtt-${run}@example.com`, password: "password123", name: "Vtt GM" };
const PLAYER = { email: `mira-vtt-${run}@example.com`, password: "password123", name: "Mira" };

const app = initializeApp({ projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com" });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const fns = getFunctions(app);
connectFunctionsEmulator(fns, "127.0.0.1", 5001);

async function account({ email, password, name }, prefs) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(cred.user, { displayName: name });
  await setDoc(doc(db, "users", cred.user.uid), { displayName: name, email, ...(prefs ? { prefs } : {}) });
  return cred.user.uid;
}

const gmUid = await account(GM);
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Night shift ${run}` });
const gameId = made.id;
await updateDoc(doc(db, "games", gameId), { "settings.callLink": "https://meet.jit.si/solp-night-shift" });
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
// Mira rolls her own dice (Account settings).
const miraUid = await account(PLAYER, { ownDice: true });
await httpsCallable(fns, "joinGame")({ code });
await setDoc(doc(db, "games", gameId, "characters", miraUid), blankCharacter(miraUid, "Mira"));
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);

let n = 0;
const die = (kind, sides, basePower) => ({ id: `d${n++}`, kind, counter: false, sides, basePower });
const page = (id, name, cost, dice, effect = "") => ({ id, name, kind: "basic", cost, type: "melee", dice, effect });
const jab = page("jab", "Quick Jab", 0, [die("pierce", 4, 1), die("slash", 6, 2)], "On Clash Win, the target loses 2 Stagger Resist and is closer to Staggered.");
const swipe = page("swipe", "Swipe", 0, [die("slash", 4, 1)]);
const res = (hp, max = 48) => ({ hp, maxHp: max, stagger: 32, maxStagger: 32, light: 4, maxLight: 4, sanity: 0, maxSanity: 15 });
const table = {
  map: { id: "street", name: "Back alley", width: 12, height: 8 },
  tokens: {
    thug: { id: "thug", name: "Backstreets Thug", side: "enemy", x: 5, y: 3, color: "#c0392b", justice: 100, rank: 7, pages: [swipe], deck: [{ pageId: "swipe", copies: 12 }], resources: res(40) },
    mira: { id: "mira", name: "Mira", side: "player", x: 6, y: 3, color: "#4fb3bf", ownerId: miraUid, justice: 0, resources: res(44) },
  },
  log: [],
};
const loadout = { pages: { jab }, deck: Array(12).fill("jab"), aux: [] };
const gmActor = { uid: gmUid, role: "gm", displayName: GM.name };
applyAction(table, { type: "startCombat", tokenIds: ["thug", "mira"] }, gmActor, { loadout: (id) => (id === "mira" ? loadout : undefined) });
table.combat.order.sort((a, b) => (a.tokenId === "thug" ? -1 : 1) - (b.tokenId === "thug" ? -1 : 1));
for (const c of table.combat.order) c.dice = 1;
table.combat.turn = 0;
await setDoc(doc(db, "games", gameId, "table", "state"), JSON.parse(JSON.stringify(table)));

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
const shot = async (p, name, target) => SHOTS && (await (target ?? p).screenshot({ path: join(SHOTS, `${name}.png`) }));
const endTurn = async (gm) => {
  await gm.getByRole("button", { name: /^(End turn|Next turn)$/i }).first().click();
  await gm.waitForTimeout(700);
};

try {
  const gm = await signedIn(GM, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  // Call link on the game page.
  await gm.goto(`${SITE}/games/${gameId}`);
  const call = gm.locator("a.call-link");
  await call.waitFor({ timeout: 20_000 });
  assert.equal(await call.getAttribute("href"), "https://meet.jit.si/solp-night-shift");
  assert.equal(await call.getAttribute("target"), "_blank");
  console.log("The game page has Join the call");

  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });

  const phone = await signedIn(PLAYER, { ...devices["Pixel 7"] });
  await phone.goto(`${SITE}/games/${gameId}/play`);
  await phone.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  await phone.locator(".pt-actions").waitFor({ timeout: 20_000 });
  assert.equal(await phone.locator('.pt-actions a[aria-label="Join the call"]').getAttribute("href"), "https://meet.jit.si/solp-night-shift");
  console.log("The phone has Join the call");

  // Rules quick look: tap "Staggered" on the Page.
  await phone.locator(".hand-row [role=listitem]").first().click();
  const link = phone.locator(".rules-link", { hasText: "Staggered" }).first();
  await link.waitFor({ timeout: 15_000 });
  await link.click();
  const peek = phone.locator(".rules-peek");
  await peek.waitFor();
  assert.match(await peek.innerText(), /Staggered/);
  assert.equal(await peek.getByRole("button", { name: /Open in the rules/ }).count(), 1);
  await phone.waitForTimeout(300); // its pop-in
  await shot(phone, "4-quick-look");
  await peek.getByRole("button", { name: "Close" }).click();
  console.log("Tapping a rule keyword shows a quick look");

  // Plan ahead: it's the Thug's turn; Mira picks Quick Jab and the Thug.
  await phone.getByRole("button", { name: "Select this Page" }).click();
  await phone.locator(".target-pick", { hasText: "Backstreets Thug" }).click();
  const planChip = phone.locator(".plan-chip");
  await planChip.waitFor({ timeout: 10_000 });
  assert.match(await planChip.innerText(), /Planned: Quick Jab → Backstreets Thug/);
  await shot(phone, "2a-planned");
  console.log("Mira planned her turn while waiting");

  await endTurn(gm); // The Thug's turn ends: Mira's starts.
  const ready = phone.locator(".plan-ready");
  await ready.waitFor({ timeout: 15_000 });
  await shot(phone, "2b-plan-ready");
  await ready.getByRole("button", { name: "Use it" }).click();
  await phone.locator(".die-card-actions button").first().click();
  // She rolls her own dice: a d4 and a d6.
  const dice = phone.locator(".hand-dice");
  await dice.waitFor({ timeout: 10_000 });
  assert.equal(await dice.locator(".hand-die").count(), 2);
  await dice.locator(".hand-die").nth(0).getByRole("radio", { name: "3" }).click();
  await dice.locator(".hand-die").nth(1).getByRole("radio", { name: "5" }).click();
  await shot(phone, "3-roll-your-own");
  await dice.getByRole("button", { name: "Use my roll" }).click();
  await dice.waitFor({ state: "detached" });
  console.log("Mira typed in her real dice");

  // Ping: the GM Alt-clicks the map; it shows on the GM screen and on Mira's phone map.
  await phone.locator("button.move-chip").click();
  await phone.getByRole("button", { name: "Show the map" }).click();
  await phone.locator(".move-map .grid").waitFor();
  const grid = gm.locator(".gm-map-frame .grid").first();
  const box = await grid.boundingBox();
  await gm.keyboard.down("Alt");
  await gm.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.3);
  await gm.keyboard.up("Alt");
  // (A ping is a point: its dot and name are what show.)
  await gm.locator(".map-ping-dot").first().waitFor({ timeout: 5_000 });
  await phone.locator(".move-map .map-ping-dot").first().waitFor({ timeout: 5_000 });
  assert.match(await phone.locator(".map-ping-name").first().innerText(), /Vtt GM/);
  await shot(phone, "1b-ping-phone");
  await shot(gm, "1a-ping-gm");
  console.log("The GM's ping shows on the phone's map");
  // And the player pings back with a long press on her map.
  const pgrid = await phone.locator(".move-map .grid").boundingBox();
  await phone.mouse.move(pgrid.x + pgrid.width * 0.3, pgrid.y + pgrid.height * 0.6);
  await phone.mouse.down();
  await phone.waitForTimeout(700);
  await phone.mouse.up();
  await gm.locator(".map-ping-name", { hasText: "Mira" }).first().waitFor({ timeout: 5_000 });
  console.log("Mira's long press pings the GM screen");
  await phone.locator(".overlay .overlay-head button[aria-label=Close]").last().click();

  // Round 1 ends with Mira's turn; round 2: the Thug, then Mira (her Jab hits One-Sided).
  await endTurn(gm); // Mira's turn ends → round 2, the Thug's turn
  await endTurn(gm); // the Thug's turn ends → Mira's turn: the Jab resolves
  await gm.waitForFunction(() => document.body.innerText.includes("rolled by hand: 3, 5"), null, { timeout: 15_000 });
  console.log("The log marks the roll made by hand");
  await endTurn(gm); // Mira's turn ends → round 3: the round summary
  // Round 1's card (a quiet round) is still up on the GM screen until round 2's replaces it.
  const summary = gm.locator(".round-summary", { hasText: /Round 2/i });
  await summary.waitFor({ timeout: 10_000 });
  const text = await summary.innerText();
  assert.match(text, /Backstreets Thug/);
  assert.match(text, /Health/);
  assert.match(text, /dealt/);
  await phone.locator(".round-summary", { hasText: /Round 2/i }).waitFor({ timeout: 10_000 });
  await gm.waitForTimeout(400);
  await shot(gm, "5a-round-summary-gm");
  await shot(phone, "5b-round-summary-phone");
  console.log("Round 2's summary shows on the GM screen and the phone");

  // Game settings: the call link field.
  await gm.goto(`${SITE}/games/${gameId}/settings`);
  const field = gm.getByLabel("Call link");
  await field.waitFor({ timeout: 20_000 });
  assert.equal(await field.inputValue(), "https://meet.jit.si/solp-night-shift");
  await field.fill("javascript:alert(1)");
  await field.blur();
  await gm.getByText("That isn't a web address").waitFor();
  console.log("Game settings refuse a link that isn't a web address");

  assert.deepEqual(errors, [], "no page crashed");
  console.log("VTT features e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
