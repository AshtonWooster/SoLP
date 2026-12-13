// End-to-end: combat teams and the Healer autopilot (shared/teams.ts, shared/autopilot.ts), on the
// Firebase emulators. A three-way fight is saved mid-round: Mira and the City Watch (at peace with
// the party) against the Rats and the Sweepers. The GM opens the Teams tool, switches who fights whom,
// moves a character between teams from its token popup, and on Sister Ilse's turn (a Healer) the
// autopilot aims her Mend at the hurt Watchman. Her behaviour shows the heal threshold and the Pages
// that help allies.
// Run with `npm run test:e2e -- tests/e2e/teams.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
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
const GM = { email: `gm-teams-${run}@example.com`, password: "password123", name: "Teams GM" };
const PLAYER = { email: `mira-teams-${run}@example.com`, password: "password123", name: "Mira" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Teams ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
const miraUid = await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
const sd = (id, kind, sides, basePower) => ({ id, kind, counter: false, sides, basePower });
const miraPages = [{ id: "m-jab", name: "Quick Jab", kind: "basic", cost: 0, type: "melee", dice: [sd("m1", "pierce", 4, 2)], effect: "" }];
const mira = blankCharacter(miraUid, "Mira");
mira.weapons = [{ id: "knife", name: "Knife", description: "", hands: 1, passives: [], pages: miraPages }];
mira.deck = [{ pageId: "m-jab", copies: 9 }];
await setDoc(doc(db, "games", gameId, "characters", miraUid), mira);
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);

// Mend: heals whoever the Page is aimed at.
await setDoc(doc(db, "games", gameId, "effects", "mend-them"), {
  name: "Mend them", kind: "die", decay: "none", updatedAt: 1,
  rules: [{ id: "r1", when: "use", checks: [], actions: [{ kind: "heal", target: { who: "them" }, amount: { kind: "number", n: 12 } }] }],
});
let n = 0;
const die = (kind, sides, basePower) => ({ id: `d${n++}`, kind, counter: false, sides, basePower });
const page = (id, name, cost, dice, extra = {}) => ({ id, name, kind: "basic", cost, type: "melee", dice, effect: "", ...extra });
const mend = page("mend", "Mend", 1, [die("block", 4, 1)], { effectIds: ["mend-them"] });
const rod = page("rod", "Rod Strike", 0, [die("blunt", 4, 2)]);
const blade = page("blade", "Watch Blade", 1, [die("slash", 6, 3)]);
const bite = page("bite", "Gnaw", 0, [die("pierce", 4, 2)]);
const sweep = page("sweep", "Sweep Up", 1, [die("slash", 6, 3)]);
const deckOf = (...ids) => ids.map((pageId) => ({ pageId, copies: 4 }));
await setDoc(doc(db, "games", gameId, "enemies", "ilse"), { ...blankNpc(), name: "Sister Ilse", rank: 7, side: "enemy", color: "#6d8f3a", pages: [mend, rod], deck: deckOf("mend", "rod"), behavior: { preset: "healer" } });
await setDoc(doc(db, "games", gameId, "enemies", "watch"), { ...blankNpc(), name: "Watchman", rank: 8, side: "enemy", color: "#4c6b2c", pages: [blade], deck: deckOf("blade") });
await setDoc(doc(db, "games", gameId, "enemies", "rat"), { ...blankNpc(), name: "Rat Boss", rank: 7, side: "enemy", color: "#8e2b24", pages: [bite], deck: deckOf("bite") });
await setDoc(doc(db, "games", gameId, "enemies", "sweeper"), { ...blankNpc(), name: "Sweeper", rank: 7, side: "enemy", color: "#5d3a86", pages: [sweep], deck: deckOf("sweep") });
await updateDoc(doc(db, "games", gameId), { "settings.enemyAutopilot": true });

const res = (hp, max = 48) => ({ hp, maxHp: max, stagger: 32, maxStagger: 32, light: 4, maxLight: 4, sanity: 0, maxSanity: 15 });
const npc = (id, name, templateId, x, y, pages, deck, team, hp, extra = {}) => ({ id, name, side: "enemy", x, y, color: "#888", templateId, justice: 0, rank: 7, pages, deck, resources: res(hp), ...(team ? { team } : {}), ...extra });
const table = {
  map: { id: "yard", name: "Watch yard", width: 14, height: 9 },
  tokens: {
    mira: { id: "mira", name: "Mira", side: "player", x: 3, y: 4, color: "#2f6a9b", ownerId: miraUid, justice: 100, resources: res(30) },
    ilse: npc("ilse", "Sister Ilse", "ilse", 3, 5, [mend, rod], deckOf("mend", "rod"), "watch", 40, { color: "#6d8f3a", justice: 50 }),
    watchman: npc("watchman", "Watchman", "watch", 4, 5, [blade], deckOf("blade"), "watch", 12, { color: "#4c6b2c" }),
    rat: npc("rat", "Rat Boss", "rat", 8, 3, [bite], deckOf("bite"), undefined, 40, { color: "#8e2b24" }),
    sweeper: npc("sweeper", "Sweeper", "sweeper", 9, 6, [sweep], deckOf("sweep"), "sweep", 40, { color: "#5d3a86" }),
  },
  log: [],
  teams: [
    { id: "enemies", name: "Rats", color: "#c8483d" },
    { id: "watch", name: "City Watch", color: "#8fb35a", peace: ["party"], shown: true },
    { id: "sweep", name: "Sweepers", color: "#a77bd6" },
  ],
};
const loadout = { pages: { "m-jab": miraPages[0] }, deck: Array(9).fill("m-jab"), aux: [] };
const ctx = { loadout: (id) => (id === "mira" ? loadout : undefined) };
const gmActor = { uid: gmUid, role: "gm", displayName: GM.name };
const order = ["mira", "ilse", "watchman", "rat", "sweeper"];
applyAction(table, { type: "startCombat", tokenIds: order }, gmActor, ctx);
table.combat.order.sort((a, b) => order.indexOf(a.tokenId) - order.indexOf(b.tokenId));
applyAction(table, { type: "endTurn" }, gmActor, ctx);
assert.equal(table.combat.order[table.combat.turn].tokenId, "ilse");
// Ilse holds a Mend and a Rod Strike.
const hd = table.combat.decks.ilse;
const pool = [...hd.hand, ...hd.draw];
const take = (id) => pool.splice(pool.findIndex((c) => c.pageId === id), 1)[0];
hd.hand = [take("mend"), take("rod"), take("rod")];
hd.draw = pool;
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
  await gm.goto(`${SITE}/games/${gameId}/gm`);

  // Ilse's turn: the Healer's first Page step is Mend on the hurt Watchman, and the popup says whom she fights.
  const popup = gm.locator(".turn-popup");
  const pilot = popup.locator(".autopilot");
  await pilot.locator(".ap-step").first().waitFor({ timeout: 45_000 });
  const fights = await pilot.locator(".ap-fights").innerText();
  assert.match(fights, /Rats/);
  assert.match(fights, /Sweepers/);
  assert.doesNotMatch(fights, /Party/);
  const heal = pilot.locator(".ap-step", { hasText: "Mend" }).first();
  await heal.waitFor({ timeout: 10_000 });
  const reason = await heal.locator(".ap-reason").innerText();
  console.log(`Autopilot: ${reason}`);
  assert.match(reason, /Mend on Watchman/);
  // Mira is on its side: healing her is fine, hitting her never.
  assert.doesNotMatch(await pilot.innerText(), /(Rod Strike|Watch Blade) on Mira/);
  if (SHOTS) await popup.screenshot({ path: `${SHOTS}/3-healer-turn.png` });
  await popup.locator(".popup-head button[aria-label=Close]").click();

  // The Teams tool: teams, who's on them, and who fights whom.
  await gm.locator(".rail-btn[aria-label^='Teams']").first().click();
  const menu = gm.locator(".teams-menu");
  await menu.waitFor({ timeout: 10_000 });
  assert.match(await menu.innerText(), /City Watch/);
  assert.equal(await menu.locator(".fight-cell.peace").count(), 2, "the Party and the City Watch, both ways");
  if (SHOTS) await gm.screenshot({ path: `${SHOTS}/1-teams-tool.png` });
  // The Sweepers make peace with the Rats: both squares switch.
  await menu.getByRole("cell", { name: "Rats and Sweepers: fight. Click to switch." }).click();
  await menu.locator(".fight-cell.peace").nth(3).waitFor({ timeout: 10_000 });
  assert.equal(await menu.locator(".fight-cell.peace").count(), 4);
  // A new team.
  await menu.getByLabel("New team's name").fill("Cult");
  await menu.getByRole("button", { name: "Add team" }).click();
  await menu.locator(".team-row", { hasText: "Cult" }).waitFor({ timeout: 10_000 });
  console.log("Teams tool: peace made, a team added");
  await gm.keyboard.press("Escape");

  // The Rat Boss joins the Cult from its token popup.
  await gm.locator(".gm-map-area .token", { hasText: "Rat Boss" }).first().click();
  const tp = gm.locator(".token-popup");
  await tp.locator(".team-picker select").waitFor({ timeout: 10_000 });
  await tp.locator(".team-picker select").selectOption({ label: "Cult" });
  await tp.locator(".team-picker-note", { hasText: "Fights" }).waitFor({ timeout: 10_000 });
  assert.match(await tp.locator(".team-picker-note").innerText(), /Party/);
  if (SHOTS) await tp.screenshot({ path: `${SHOTS}/2-token-team.png` });
  console.log("The Rat Boss joined the Cult");

  // Saved with the table (the host saves every few seconds).
  let saved;
  for (let i = 0; i < 30; i++) {
    saved = (await getDoc(doc(db, "games", gameId, "table", "state"))).data();
    if (saved.tokens.rat.team && saved.teams.some((t) => t.name === "Cult")) break;
    await gm.waitForTimeout(500);
  }
  const cult = saved.teams.find((t) => t.name === "Cult");
  assert.ok(cult);
  assert.equal(saved.tokens.rat.team, cult.id);
  assert.ok(saved.teams.find((t) => t.id === "sweep").peace.includes("enemies"));

  // Ilse's behaviour: the heal threshold, and the Pages that help allies.
  await gm.goto(`${SITE}/games/${gameId}/npcs?npc=ilse`);
  await gm.locator(".npc-preview", { hasText: "Sister Ilse" }).first().click({ timeout: 20_000 }).catch(() => {});
  const behavior = gm.locator(".npc-behavior");
  await behavior.waitFor({ timeout: 20_000 });
  await behavior.locator("summary").click();
  await behavior.locator(".behavior-support").waitFor();
  assert.match(await behavior.locator(".behavior-heal").innerText(), /70% Health/);
  assert.match(await behavior.locator(".behavior-support").innerText(), /Mend\s+Heals/);
  if (SHOTS) {
    await behavior.locator(".behavior-heal").scrollIntoViewIfNeeded();
    await behavior.screenshot({ path: `${SHOTS}/4-healer-behaviour.png` });
  }
  console.log("Behaviour editor shows the Healer's heal threshold and support Pages");

  assert.deepEqual(errors, []);
  console.log("teams e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
