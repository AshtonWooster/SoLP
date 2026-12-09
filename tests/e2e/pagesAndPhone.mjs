// End-to-end: Page, slider and phone fixes. The front page says "Seed of Light Project"; the Page editor's
// Counter is a real switch and a Proficiency's Page editor isn't squeezed; a Page's automated effect tells
// what it does on hover; Help shows a whole Act on one page; on a phone the action labels fit, a Page says
// which Weapon it's from when two are equipped, and moving is eight arrows.
// Run with `npm run test:e2e -- tests/e2e/pagesAndPhone.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter } from "../../shared/ruleset.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
const run = Date.now().toString(36);
const GM = { email: `gm-pp-${run}@example.com`, password: "password123", name: "Page GM" };
const PLAYER = { email: `pl-pp-${run}@example.com`, password: "password123", name: "Yuri" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Pages ${run}` });
const gameId = made.id;

const them = { who: "them" };
const dieFx = (name, when, actions) => ({ name, kind: "die", decay: "none", rules: [{ id: "r1", when, checks: [], actions }], updatedAt: 1 });
await setDoc(doc(db, "games", gameId, "effects", "searing"), dieFx("Searing", "hit", [{ kind: "give", target: them, amount: { kind: "number", n: 2 }, effectId: "preset:burn" }]));
await setDoc(doc(db, "games", gameId, "effects", "keen"), { name: "Keen Eye", kind: "proficiency", stats: [], requires: [], note: "Sharper aim.", decay: "none", rules: [], updatedAt: 1 });
const die = (id, kind, sides, basePower, extra = {}) => ({ id, kind, counter: false, sides, basePower, ...extra });
await setDoc(doc(db, "games", gameId, "pages", "cut"), {
  id: "cut", name: "Searing Cut", kind: "basic", cost: 2, type: "melee",
  dice: [die("d1", "slash", 6, 1, { effectIds: ["searing"] }), die("d2", "block", 4, 2)],
  effect: "A cut that keeps burning.", updatedAt: 1,
});
await setDoc(doc(db, "games", gameId, "table", "state"), {
  map: { id: "yard", name: "Yard", width: 10, height: 8, items: [], walls: [] },
  tokens: { ghoul: { id: "ghoul", name: "Ghoul", side: "enemy", x: 5, y: 2, color: "#7a2e2e", resources: { hp: 20, maxHp: 20, stagger: 10, maxStagger: 10, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 } } },
  log: ["Table created."],
}, { merge: true });

const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
const playerUid = await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
const page = (id, name, dice) => ({ id, name, kind: "basic", cost: 1, type: "melee", dice, effect: "" });
const ch = blankCharacter(playerUid, PLAYER.name);
ch.weapons = [
  { id: "w1", name: "Ember Knife", hands: 1, description: "", passives: [], pages: [page("k1", "Quick Slash", [die("a1", "slash", 4, 2, { effectIds: ["searing"] })])] },
  { id: "w2", name: "Iron Buckler", hands: 1, description: "", passives: [], pages: [page("b1", "Shield Bash", [die("a2", "blunt", 4, 1)])] },
];
ch.deck = [{ pageId: "k1", copies: 6 }, { pageId: "b1", copies: 6 }];
await setDoc(doc(db, "games", gameId, "characters", playerUid), ch);
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);

async function eventually(check, ms = 10_000) {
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
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game"] }));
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
  const gm = await signedIn(GM, { viewport: { width: 1440, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await gm.locator(".home-kicker", { hasText: "Seed of Light Project" }).waitFor();
  console.log("Front page says Seed of Light Project");

  // The Page editor: Counter is a switch; the Dice effect tells what it does on hover.
  await gm.goto(`${SITE}/games/${gameId}/pages`);
  await gm.click('button[aria-label^="Searing Cut"]', { timeout: 20_000 });
  const bench = gm.locator(".page-bench");
  await bench.waitFor();
  const counter = bench.locator(".die-row").nth(1).locator('[role="switch"].die-counter');
  assert.equal(await counter.getAttribute("aria-checked"), "false");
  await counter.click();
  assert.equal(await counter.getAttribute("aria-checked"), "true");
  await bench.locator(".bench-card .effect-tip", { hasText: "Searing" }).hover();
  await gm.locator(".effect-tip-card", { hasText: "Burn" }).waitFor();
  console.log("Page editor: Counter switch, effect hover");
  await shot(gm, "page-editor");
  await gm.mouse.move(0, 0);

  // A Proficiency's Page gets the full editor, not a squeezed one.
  await gm.goto(`${SITE}/games/${gameId}/effects?kind=proficiency&open=keen`);
  await gm.click("text=+ Add a Page to the Auxiliary Deck", { timeout: 20_000 });
  const profBench = gm.locator(".prof-page .page-bench");
  await profBench.waitFor();
  const w = (await profBench.boundingBox()).width;
  assert.ok(w > 500, `the Proficiency's Page editor is ${w}px wide`);
  console.log("Proficiency Page editor is full width");
  await profBench.scrollIntoViewIfNeeded();
  await shot(gm, "proficiency-page");

  // Help: a whole Act on one page, opened at the heading asked for.
  await gm.goto(`${SITE}/help/rules?s=panic`);
  await gm.locator(".rules-act h3", { hasText: "Act 8: Combat" }).waitFor({ timeout: 20_000 });
  assert.ok((await gm.locator(".rules-act .rules-sub").count()) > 4, "the Act's headings are on one page");
  await gm.locator('.rules-sub.current[data-rules-id="panic"]').waitFor();
  console.log("Help shows a whole Act on one page");
  await shot(gm, "help-act");

  // With two Weapons equipped, each Page says which Weapon it's from.
  await gm.goto(`${SITE}/games/${gameId}/characters/${playerUid}?tab=decks`);
  const row = gm.locator(".deck-row", { hasText: "Quick Slash" });
  await row.waitFor({ timeout: 20_000 });
  await row.locator("text=Ember Knife").waitFor();
  await row.hover();
  await gm.locator(".inv-peek .pv-from", { hasText: "Ember Knife" }).waitFor();
  console.log("Pages say which Weapon they're from");
  await shot(gm, "weapon-source");
  await gm.mouse.move(0, 0);

  // Host the table, so the phone can join.
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });

  const phone = await signedIn(PLAYER, { ...devices["Pixel 7"] });
  await phone.goto(`${SITE}/games/${gameId}/play`);
  await phone.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  await phone.locator(".pt-actions").waitFor({ timeout: 20_000 });
  // No action label runs past its button.
  const spills = await phone.locator(".pt-actions .act").evaluateAll((els) =>
    els
      .filter((e) => {
        const box = e.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(e.querySelector(".act-label") ?? e);
        const text = range.getBoundingClientRect();
        return e.scrollWidth > e.clientWidth + 1 || text.left < box.left || text.right > box.right;
      })
      .map((e) => e.textContent),
  );
  await shot(phone, "phone-top");
  assert.deepEqual(spills, [], "action labels fit");
  console.log("Phone labels fit");

  // Moving: eight arrows.
  await phone.click("button.move-chip");
  const pad = phone.locator(".move-pad");
  await pad.waitFor();
  assert.equal(await pad.locator("button.move-pad-arrow").count(), 8);
  await shot(phone, "phone-move");
  const start = await eventually(async () => {
    const t = (await getDoc(doc(db, "games", gameId, "table", "state"))).data();
    const me = Object.values(t.tokens).find((x) => x.ownerId === playerUid);
    assert.ok(me);
    return { x: me.x, y: me.y };
  }, 30_000);
  await pad.locator('button[aria-label="Move right"]').click();
  await eventually(async () => {
    const t = (await getDoc(doc(db, "games", gameId, "table", "state"))).data();
    const me = Object.values(t.tokens).find((x) => x.ownerId === playerUid);
    assert.ok(me, "the player's token is on the map");
    assert.equal(me.x, start.x + 1, "one tile right");
    assert.equal(me.y, start.y, "and no higher or lower");
  }, 30_000);
  console.log("Phone moves with arrows");

  assert.deepEqual(errors, [], "no page crashed");
  console.log("Pages and phone e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
