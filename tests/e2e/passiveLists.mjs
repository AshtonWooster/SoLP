// End-to-end: long Passive and effect lists (shared/facets.ts) on the Firebase emulators.
// The GM filters the Effects page by status, groups it by When and tags a Passive for a build; their
// Effects page writes nameless teasers of the Passive they hid. A player slots a Passive from the
// large picker, filtered by Burn (the hidden one shows as "Hidden by GM"), opens the Burn lens, and
// at the table sees which Passives matter now (Advanced clash details on). On a phone the picker's
// filters open as a sheet. Run with `npm run test:e2e -- tests/e2e/passiveLists.mjs`. Set SHOTS_DIR
// for dark-theme screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter } from "../../shared/ruleset.ts";
import { applyAction } from "../../shared/engine.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-lists-${run}@example.com`, password: "password123", name: "Ashen GM" };
const PLAYER = { email: `vesna-lists-${run}@example.com`, password: "password123", name: "Vesna" };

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
  await setDoc(doc(db, "users", cred.user.uid), { displayName: name, email, theme: "library", ...(prefs ? { prefs } : {}) });
  return cred.user.uid;
}

await account(GM);
const { data: made } = await httpsCallable(fns, "createGame")({ name: `The Ashen City ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
// Vesna turned on Advanced clash details in her account settings.
const uid = await account(PLAYER, { clashDetails: true });
await httpsCallable(fns, "joinGame")({ code });
// The sheet starts blank as the player makes it; the GM fills it in below.
await setDoc(doc(db, "games", gameId, "characters", uid), JSON.parse(JSON.stringify(blankCharacter(uid, "Vesna"))));

const num = (n) => ({ kind: "number", n });
const give = (effectId, n, who = "them") => ({ kind: "give", effectId, target: { who }, amount: num(n) });
const rule = (when, actions, checks = []) => ({ id: `r${Math.random().toString(36).slice(2, 7)}`, when, checks, actions });
const passive = (name, cost, rules, extra = {}) => ({ name, kind: "passive", slot: "augment", cost, decay: "none", rules, updatedAt: 1, ...extra });
const effects = {
  burn: { name: "Burn", kind: "status", decay: "halfAtTurnEnd", rules: [rule("turnEnd", [{ kind: "damage", target: { who: "me" }, amount: { kind: "perStack", n: 1 } }])], updatedAt: 1 },
  bleed: { name: "Bleed", kind: "status", decay: "none", rules: [], updatedAt: 1 },
  poise: { name: "Poise", kind: "status", decay: "none", rules: [], updatedAt: 1 },
  kindling: passive("Kindling Edge", 1, [rule("hit", [give("burn", 1)])], { tags: ["Pyromancer"] }),
  stoke: passive("Stoke the Flames", 2, [rule("hit", [{ kind: "extraDamage", amount: { kind: "effectStacks", effectId: "burn", whose: "them", n: 1, per: 3 } }])], { tags: ["Pyromancer"] }),
  ember: passive("Ember Heart", 2, [rule("turnStart", [{ kind: "gainLight", target: { who: "me" }, amount: num(1) }], [{ kind: "effect", effectId: "burn", whose: "them", cmp: "atLeast", n: 5 }])]),
  resolve: passive("Smoldering Resolve", 1, [rule("clashWin", [give("poise", 2, "me")], [{ kind: "effect", effectId: "burn", whose: "them", cmp: "atLeast", n: 1 }])]),
  pyre: passive("Pyre Ward", 3, [rule("takingDamage", [{ kind: "reduceDamage", amount: { kind: "effectStacks", effectId: "burn", whose: "them", n: 1, per: 2, max: 3 } }])]),
  douse: passive("Fireproof Lining", 1, [rule("turnEnd", [{ kind: "clear", effectId: "burn", target: { who: "me" }, amount: num(0) }])]),
  blood: passive("Bloodletter", 2, [rule("rollMax", [give("bleed", 2)])], { tags: ["Duelist"] }),
  mist: passive("Red Mist", -1, [rule("hit", [{ kind: "extraDamage", amount: num(2) }, { kind: "loseSanity", target: { who: "me" }, amount: num(1) }])]),
  veteran: passive("Clash Veteran", 2, [rule("clashWin", [{ kind: "addPower", amount: num(1) }])], { tags: ["Duelist"] }),
  draw: passive("Quick Draw", 1, [rule("combatStart", [{ kind: "draw", amount: num(1) }])]),
  hide: passive("Thick Hide", 1, [rule("wasHit", [{ kind: "lessStaggerTaken", amount: num(1) }])]),
  wind: passive("Second Wind", 2, [rule("staggered", [{ kind: "recoverStagger", target: { who: "me" }, amount: num(5) }])]),
  habit: passive("Old Habit", 1, [], { note: "When you hit, inflict 2 Bleed." }),
  keen: { ...passive("Keen Edge", 1, [rule("roll", [{ kind: "addPower", amount: num(1) }])]), slot: "weapon" },
  ignite: { name: "Ignite", kind: "die", decay: "none", rules: [rule("hit", [give("burn", 2)])], updatedAt: 1 },
  fire: { name: "Firebrand", kind: "proficiency", decay: "none", rules: [rule("hit", [give("burn", 1)])], updatedAt: 1 },
};
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);
for (const [id, d] of Object.entries(effects)) await setDoc(doc(db, "games", gameId, "effects", id), d);
// A boss Passive the GM hid from players: they may only learn it exists, and that it gives Burn.
await setDoc(doc(db, "games", gameId, "effectsGm", "brand"), passive("Boss Brand", 2, [rule("hit", [give("burn", 3)])]));

const slash = { id: "slash", name: "Cinder Slash", kind: "basic", cost: 1, type: "melee", effect: "", dice: [{ id: "d1", kind: "slash", counter: false, sides: 8, basePower: 1, effectIds: ["ignite"] }] };
const vesna = blankCharacter(uid, "Vesna");
vesna.augment = { name: "Ember Graft", description: "", passives: [{ id: "a1", name: "Kindling Edge", description: "", cost: 1, effectId: "kindling" }, { id: "a2", name: "Thick Hide", description: "", cost: 1, effectId: "hide" }] };
vesna.weapons = [{ id: "w1", name: "Ashen Sabre", description: "", hands: 1, passives: [], pages: [slash] }];
vesna.proficiencies = [{ id: "f1", name: "Firebrand", description: "", effectId: "fire" }];
await setDoc(doc(db, "games", gameId, "characters", uid), JSON.parse(JSON.stringify(vesna)));

// A fight: Vesna's Cinder Slash is slotted against an Ash Hound with 7 Burn.
const res = { hp: 40, maxHp: 44, stagger: 30, maxStagger: 32, light: 3, maxLight: 4, sanity: 0, maxSanity: 15 };
const table = {
  map: { id: "alley", name: "Back alley", width: 12, height: 8 },
  tokens: {
    vesna: { id: "vesna", name: "Vesna", side: "player", x: 3, y: 4, color: "#2f6a9b", ownerId: uid, justice: 3, resources: res },
    hound: { id: "hound", name: "Ash Hound", side: "enemy", x: 5, y: 4, color: "#9b2f27", justice: 1, resources: { ...res, hp: 30, maxHp: 30 }, effects: [{ id: "e1", name: "Burn", count: 7, description: "", defId: "burn" }], pages: [{ ...slash, id: "bite", name: "Bite", dice: [{ id: "b1", kind: "pierce", counter: false, sides: 6, basePower: 1 }] }] },
  },
  log: [],
};
const ctx = { loadout: (id) => (id === "vesna" ? { pages: { slash }, deck: Array(9).fill("slash"), aux: [] } : undefined), effectDef: (id) => effects[id] };
applyAction(table, { type: "startCombat", tokenIds: ["vesna", "hound"] }, { uid: "gm", role: "gm", displayName: "GM" }, ctx);
table.combat.slots = [{ id: "s1", ownerId: "vesna", die: 0, pageId: Object.keys(table.combat.pages)[0] ?? "slash", targets: [{ tokenId: "hound", die: 0 }] }];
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

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const errors = [];
async function signedIn(who, opts) {
  const bctx = await browser.newContext({ colorScheme: "dark", ...opts });
  await bctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library", "sheet", "effects"] }));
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
  // ---- The GM's Effects page: filters, groups, build tags ----
  const gm = await signedIn(GM, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await gm.goto(`${SITE}/games/${gameId}/effects?kind=passive`);
  await gm.waitForSelector(".effect-group-head", { timeout: 30_000 });
  assert.ok(await gm.locator(".effect-group-head", { hasText: "When I hit" }).count(), "grouped by When");
  await gm.locator(".facet-menu summary", { hasText: "Status effect" }).click();
  await gm.locator(".facet-pop .facet-option", { hasText: "Burn" }).click();
  await gm.locator(".facet-menu summary", { hasText: "Status effect" }).click();
  await gm.getByText("7 of 15 Passives").waitFor();
  await gm.locator(".effect-row", { hasText: "Stoke the Flames" }).click();
  await gm.locator(".facet-editor").waitFor();
  await gm.getByLabel("New build tag").fill("Starter friendly");
  await gm.locator(".facet-editor").getByRole("button", { name: "Add", exact: true }).first().click();
  await eventually(async () => assert.deepEqual((await getDoc(doc(db, "games", gameId, "effects", "stoke"))).data().tags, ["Pyromancer", "Starter friendly"]));
  await gm.locator(".effect-row", { hasText: "Stoke the Flames" }).scrollIntoViewIfNeeded();
  await shot(gm, "2-effects-page");
  console.log("The GM filtered by Burn, grouped by When, and tagged a Passive");

  // The GM's page keeps the teasers in step: the hidden Passive, nameless, as "gives Burn".
  await eventually(async () => {
    const t = (await getDoc(doc(db, "games", gameId, "teasers", "effects"))).data();
    assert.deepEqual(t, { list: [{ k: "passive", slot: "augment", s: { burn: "g" } }] });
  });
  console.log("Teasers of the hidden Passive written without its name");
  const host = await signedIn(GM, { viewport: { width: 1280, height: 800 } });
  await host.goto(`${SITE}/games/${gameId}/gm`);
  await host.waitForSelector(".gm-map-frame", { timeout: 30_000 });

  // ---- The player's picker ----
  const pl = await signedIn(PLAYER, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await pl.goto(`${SITE}/games/${gameId}/characters/${uid}?tab=augment`);
  await pl.click("button.browse-open:has-text('Slot an Augment Passive')", { timeout: 30_000 });
  const picker = pl.locator(".effect-browser");
  await picker.waitFor();
  assert.equal(await picker.locator(".browse-card:not(.teaser)").count(), 13, "only Augment Passives");
  await picker.locator(".browse-side .facet-option", { hasText: "Burn" }).click();
  await picker.locator(".browse-card.teaser", { hasText: "Hidden by GM" }).waitFor();
  await picker.locator(".browse-side").getByRole("button", { name: "Pays off" }).click();
  await picker.getByText("4 of 13 Augment Passives").waitFor();
  assert.equal(await picker.locator(".browse-card.teaser").count(), 0, "the hidden one only gives Burn");
  const names = await picker.locator(".browse-card .browse-name").allTextContents();
  assert.deepEqual(names.sort(), ["Ember Heart", "Pyre Ward", "Smoldering Resolve", "Stoke the Flames"]);
  await picker.locator(".browse-side").getByRole("button", { name: "Any role" }).click();
  await picker.locator(".browse-card.teaser").waitFor();
  await shot(pl, "1-passive-browser");
  // The Burn lens, from a status chip.
  await picker.locator(".browse-card", { hasText: "Stoke the Flames" }).locator("button.status-chip").click();
  const lens = pl.locator(".status-lens");
  await lens.waitFor();
  await lens.locator(".lens-row.teaser", { hasText: "Hidden by GM" }).waitFor();
  assert.ok(await lens.locator(".lens-col", { hasText: "Gives Burn" }).locator(".lens-row", { hasText: "Ignite" }).count(), "a Dice effect that gives Burn");
  await shot(pl, "3-status-lens");
  await lens.getByRole("button", { name: "Close" }).click();
  await picker.locator(".browse-card", { hasText: "Stoke the Flames" }).getByRole("button", { name: "Slot" }).click();
  await eventually(async () => assert.ok((await getDoc(doc(db, "games", gameId, "characters", uid))).data().augment.passives.some((p) => p.effectId === "stoke")));
  console.log("Vesna slotted Stoke the Flames from the picker, after reading the Burn lens");

  // ---- At the table: Passives that matter now ----
  const phone = await signedIn(PLAYER, { ...devices["Pixel 7"] });
  await phone.goto(`${SITE}/games/${gameId}/play`);
  await phone.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  await phone.getByRole("button", { name: "Character information" }).click();
  await phone.locator(".info-tile", { hasText: "All Passives" }).click();
  const panel = phone.locator(".passives-panel");
  await panel.waitFor();
  await panel.locator(".held-group.now .held-passive", { hasText: "Stoke the Flames" }).waitFor({ timeout: 20_000 });
  assert.equal(await panel.locator(".held-group.now .held-passive", { hasText: "Stoke the Flames" }).locator(".now-tag").textContent(), "Ash Hound has 7 Burn");
  assert.ok(await panel.locator(".held-passive.quiet", { hasText: "Thick Hide" }).count(), "not targeted: Thick Hide dims");
  await shot(phone, "4-passives-now-phone");
  console.log("The phone's Passives panel lifts the ones that matter now");

  // ---- Phone picker: filters as a sheet ----
  await phone.goto(`${SITE}/games/${gameId}/characters/${uid}?tab=augment`);
  await phone.click("button.browse-open:has-text('Slot an Augment Passive')", { timeout: 30_000 });
  const small = phone.locator(".effect-browser");
  await small.locator(".browse-filters-button").click();
  await small.locator(".browse-side .facet-option", { hasText: "Burn" }).click();
  await shot(phone, "5-phone-filters");
  await small.locator(".browse-show").click();
  await small.locator(".browse-card", { hasText: "Kindling Edge" }).waitFor();
  await shot(phone, "5-phone-picker");

  // ---- Account: the preference lives under Advanced clash details ----
  await pl.goto(`${SITE}/settings`);
  const section = pl.locator("#account-clash-details");
  await section.waitFor();
  assert.equal(await section.getByRole("switch", { name: "Passives that matter now" }).isChecked(), true);
  await shot(pl, "6-account-clash-details", section);

  assert.deepEqual(errors, []);
  console.log("passive lists: ok");
} finally {
  await browser.close();
}
process.exit(0);
