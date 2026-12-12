// End-to-end: "Let them choose", set bonuses and Proficiency paths and ranks on the Firebase emulators.
// An effect of Mira's asks her to choose on her phone; the GM sees it in Needs you; she picks, and only
// that choice happens. The GM's effect editor shows the choices. Mira's Proficiency tree filters by
// path, and with "Proficiency ranks" on she raises one to Rank II.
// Run with `npm run test:e2e -- tests/e2e/chooseRanks.mjs`. Set SHOTS_DIR for screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter } from "../../shared/ruleset.ts";
import { applyAction } from "../../shared/engine.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-choose-${run}@example.com`, password: "password123", name: "Choice GM" };
const PLAYER = { email: `mira-choose-${run}@example.com`, password: "password123", name: "Mira" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Choose ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
const miraUid = await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
const slash = { id: "slash", name: "Riposte", kind: "basic", cost: 0, type: "melee", dice: [{ id: "d1", kind: "slash", counter: false, sides: 4, basePower: 2 }], effect: "" };
const mira = blankCharacter(miraUid, "Mira");
mira.proficiencies = [{ id: "pf1", name: "Bladework", description: "", effectId: "blade" }];
await setDoc(doc(db, "games", gameId, "characters", miraUid), mira);
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);
await updateDoc(doc(db, "games", gameId), { "settings.proficiencyRanks": true });

const num = (n) => ({ kind: "number", n });
const choices = [
  { label: "Mend", actions: [{ kind: "heal", target: { who: "me" }, amount: num(6) }] },
  { label: "Mark them", actions: [{ kind: "give", target: { who: "them" }, amount: num(2), effectId: "mark" }] },
  { label: "Steady", actions: [{ kind: "gainLight", target: { who: "me" }, amount: num(1) }, { kind: "recoverStagger", target: { who: "me" }, amount: num(4) }] },
];
const effects = {
  mark: { name: "Mark", kind: "status", decay: "none", rules: [], updatedAt: 1 },
  fork: { name: "Fork in the Road", kind: "passive", slot: "weapon", cost: 1, decay: "none", rules: [{ id: "r1", when: "hit", checks: [], actions: [{ kind: "choose", amount: num(1), choices, fallback: 0 }] }], updatedAt: 1 },
  vow: { name: "Ashen Vow", kind: "passive", slot: "armor", cost: 0, decay: "none", rules: [{ id: "r1", when: "hit", checks: [{ kind: "setPieces", text: "Ashen Vow", cmp: "atLeast", n: 2 }], actions: [{ kind: "extraDamage", amount: num(3) }] }], updatedAt: 1 },
  blade: { name: "Bladework", kind: "proficiency", decay: "none", path: "Blade", maxRank: 3, note: "", rules: [{ id: "r1", when: "hit", checks: [], actions: [{ kind: "extraDamage", amount: { kind: "perStack", n: 1 } }] }], updatedAt: 1 },
  parry: { name: "Riposte Training", kind: "proficiency", decay: "none", path: "Blade", requires: ["blade"], minRank: 7, rules: [], note: "Counter after a won Clash.", updatedAt: 1 },
  draw: { name: "Quick Draw", kind: "proficiency", decay: "none", path: "Blade", requires: ["blade"], rules: [], note: "Draw a Page when combat starts.", updatedAt: 1 },
  medic: { name: "Field Medic", kind: "proficiency", decay: "none", path: "Medicine", rules: [], note: "Heal 2 more.", updatedAt: 1 },
  surgeon: { name: "Surgeon", kind: "proficiency", decay: "none", path: "Medicine", requires: ["medic"], minRank: 6, rules: [], note: "", updatedAt: 1 },
};
for (const [id, d] of Object.entries(effects)) await setDoc(doc(db, "games", gameId, "effects", id), d);

// A fight already going, with Fork in the Road waiting for Mira's pick (as the engine leaves it).
const res = { hp: 30, maxHp: 44, stagger: 32, maxStagger: 32, light: 3, maxLight: 4, sanity: 0, maxSanity: 15 };
const table = {
  map: { id: "alley", name: "Back alley", width: 12, height: 8 },
  tokens: {
    mira: { id: "mira", name: "Mira", side: "player", x: 3, y: 4, color: "#2f6a9b", ownerId: miraUid, justice: 3, resources: res },
    thug: { id: "thug", name: "Thug", side: "enemy", x: 4, y: 4, color: "#9b2f27", justice: 1, resources: { ...res, hp: 30, maxHp: 30 }, pages: [{ ...slash, id: "bash", name: "Bash" }] },
  },
  log: ["Mira's Riposte hits Thug.", "  Thug takes 5 slash damage.", "  Mira chooses what Fork in the Road does."],
};
const ctx = { loadout: (id) => (id === "mira" ? { pages: { slash }, deck: Array(9).fill("slash"), aux: [] } : undefined), effectDef: (id) => effects[id] };
applyAction(table, { type: "startCombat", tokenIds: ["mira", "thug"] }, { uid: "gm", role: "gm", displayName: "GM" }, ctx);
const c = table.combat;
c.choices = [{ id: "ch1", tokenId: "mira", otherId: "thug", defId: "fork", name: "Fork in the Road", stacks: 1, choices, fallback: 0, round: c.round, turn: c.turn }];
await setDoc(doc(db, "games", gameId, "table", "state"), JSON.parse(JSON.stringify(table)));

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
async function signedIn(who, opts) {
  const bctx = await browser.newContext({ colorScheme: "dark", ...opts });
  await bctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library", "sheet"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const p = await bctx.newPage();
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
  const overlay = phone.locator(".choice-picks");
  await overlay.waitFor({ timeout: 20_000 });
  await phone.getByText("Fork in the Road: pick one").waitFor();
  assert.equal(await overlay.locator(".choice-pick").count(), 3);
  await phone.getByText("They gain 2 Mark").waitFor();
  await shot(phone, "g6-choose-1-phone");
  console.log("Mira's phone asks her to choose");

  await gm.click(".rail-btn[aria-label='Needs you']");
  const item = gm.locator(".needs-you-item.kind-choice", { hasText: "chooses what Fork in the Road does" });
  await item.waitFor({ timeout: 10_000 });
  await item.getByText("If nobody picks before the turn ends: Mend").waitFor();
  await shot(gm, "g6-choose-2-gm", gm.locator(".needs-you"));
  console.log("The GM sees it in Needs you, with a button per choice");

  await overlay.getByRole("button", { name: /Mark them/ }).click();
  await overlay.waitFor({ state: "detached", timeout: 10_000 });
  await gm.locator(".gm-log", { hasText: "Mira's Fork in the Road: Mark them." }).waitFor({ timeout: 10_000 });
  await eventually(async () => {
    const t = (await getDoc(doc(db, "games", gameId, "table", "state"))).data();
    assert.equal(t.tokens.thug.effects.find((e) => e.defId === "mark").count, 2);
    assert.equal(t.tokens.mira.resources.hp, 30, "Mend didn't happen");
    assert.equal(t.combat.choices, undefined);
  }, 30_000);
  console.log("Mira picks Mark them: only that happens");

  // The effect editor: the choices under the action.
  await gm.goto(`${SITE}/games/${gameId}/effects?kind=passive&open=fork`);
  const editor = gm.locator(".choices-editor");
  await editor.waitFor({ timeout: 20_000 });
  assert.equal(await editor.locator(".choice-card").count(), 3);
  const offered = await editor.locator(".choice-card").first().locator('select[aria-label="Action"] option').allTextContents();
  assert.ok(!offered.includes("Add Power to the die"), "a choice can't change a die");
  await gm.locator("text=I choose one: Mend").first().waitFor();
  await shot(gm, "g6-choose-3-editor", gm.locator('section[aria-label="Rule 1"]'));
  console.log("The effect editor shows the choices");

  // Mira's Proficiency tree: paths, a Rank gate, and Rank II.
  const sheet = await signedIn(PLAYER, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await sheet.goto(`${SITE}/games/${gameId}/characters/${miraUid}?tab=proficiencies`);
  await sheet.locator(".prof-paths").waitFor({ timeout: 30_000 });
  await sheet.locator(".prof-paths").getByRole("button", { name: "Blade" }).click();
  await sheet.locator('[data-node="medic"]').waitFor({ state: "detached" });
  await sheet.locator('[data-node="parry"]', { hasText: "Rank 7" }).waitFor();
  await sheet.locator('[data-node="blade"]').click();
  await sheet.getByRole("button", { name: "Raise to Rank II" }).click();
  await sheet.locator(".slot-row", { hasText: "Bladework" }).locator(".prof-rank", { hasText: "II" }).waitFor();
  await sheet.locator(".inv-head", { hasText: "2 / " }).waitFor();
  await shot(sheet, "g6-ranks-1-tree", sheet.locator(".proficiencies-tab"));
  await eventually(async () => {
    const d = (await getDoc(doc(db, "games", gameId, "characters", miraUid))).data();
    assert.equal(d.proficiencies[0].rank, 2);
  });
  console.log("Mira's tree filters by path and she raises Bladework to Rank II");

  assert.deepEqual(errors, []);
  console.log("Let them choose, set bonuses and Proficiency ranks e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
