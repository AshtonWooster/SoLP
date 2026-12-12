// End-to-end: board VFX (Travel and Strike layers, shared/boardFx.ts) on the Firebase emulators. The
// GM gives two Thugs a status whose VFX has a big impact and a shockwave: they play on the map over
// both, bigger than the tokens, and dim it. Then the VFX editor previews a fire bolt flying from a user
// to a target. Run with `npm run test:e2e -- tests/e2e/boardFx.mjs`. Set SHOTS_DIR for screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { cleanVfx, VFX_TEMPLATES } from "../../shared/vfx.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-board-${run}@example.com`, password: "password123", name: "Board GM" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Board VFX ${run}` });
const gameId = made.id;

const tpl = (key) => VFX_TEMPLATES.find((t) => t.key === key).make();
await setDoc(doc(db, "games", gameId, "effects", "sundered"), { name: "Sundered", kind: "status", decay: "none", rules: [], updatedAt: 1 });
const slam = tpl("groundSlam");
await setDoc(doc(db, "games", gameId, "vfx", "slam"), cleanVfx({ ...slam, play: "gain", statuses: ["sundered"], screen: { ...slam.screen, dim: 0.35 }, layers: slam.layers.map((l) => ({ ...l, speed: 0.2 })) }));
await setDoc(doc(db, "games", gameId, "vfx", "bolt"), cleanVfx({ ...tpl("fireBolt"), layers: tpl("fireBolt").layers.map((l) => ({ ...l, speed: 0.12 })) }));
await setDoc(doc(db, "games", gameId, "vfx", "cross"), cleanVfx({ ...tpl("crossSlash"), layers: tpl("crossSlash").layers.map((l) => ({ ...l, speed: 0.3 })) }));

const res = { hp: 44, maxHp: 44, stagger: 32, maxStagger: 32, light: 4, maxLight: 4, sanity: 0, maxSanity: 15 };
const foe = (id, name, x, y) => ({ id, name, side: "enemy", x, y, color: "#9b2f27", justice: 1, resources: res });
await setDoc(doc(db, "games", gameId, "table", "state"), {
  map: { id: "yard", name: "Yard", width: 12, height: 8 },
  tokens: { t1: foe("t1", "Thug", 5, 3), t2: foe("t2", "Thug 2", 7, 4), hero: { id: "hero", name: "Rook", side: "ally", x: 2, y: 4, color: "#2f6a9b", justice: 0, resources: res } },
  log: [],
});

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
  const tokenBtn = (name) => gm.locator(`.gm-map-frame .token[title="${name}"]`);
  await tokenBtn("Thug").click({ modifiers: ["Shift"] });
  await tokenBtn("Thug 2").click({ modifiers: ["Shift"] });
  const bar = gm.locator(".group-bar");
  await bar.waitFor({ timeout: 5_000 });
  await bar.getByLabel("Status").selectOption({ label: "Sundered" });
  await bar.getByRole("button", { name: /Give all/ }).click();
  const fx = gm.locator(".gm-map-frame svg.board-fx");
  await fx.waitFor({ timeout: 10_000 });
  // One impact and one shockwave over each Thug.
  assert.equal(await fx.locator(":scope > g").count(), 2);
  await gm.waitForTimeout(350);
  await shot(gm, "board-1-impact", gm.locator(".gm-map-frame"));
  console.log("A status's Strike layers play on the map over both Thugs");
  await fx.waitFor({ state: "detached", timeout: 15_000 });
  console.log("…and are gone once played");

  // The VFX Studio's stage: back to the start, then play.
  const replay = async () => {
    await gm.locator(".studio-scrub").fill("0");
    await gm.getByRole("button", { name: "Play", exact: true }).click();
  };
  await gm.goto(`${SITE}/games/${gameId}/vfx?open=bolt`);
  const stage = gm.locator(".studio-stage");
  await stage.waitFor({ timeout: 15_000 });
  await gm.getByRole("radio", { name: "Attack", exact: true }).click();
  await replay();
  await stage.locator(".board-fx").waitFor({ timeout: 5_000 });
  await gm.waitForTimeout(500);
  await shot(gm, "board-3-bolt", stage);
  await replay();
  await gm.waitForTimeout(700);
  await shot(gm, "board-2-bolt-editor");
  console.log("The VFX Studio previews a Travel layer from user to target");
  await gm.goto(`${SITE}/games/${gameId}/vfx?open=cross`);
  await stage.waitFor({ timeout: 15_000 });
  await replay();
  await gm.waitForTimeout(900);
  await shot(gm, "board-4-cross", stage);

  assert.deepEqual(errors, []);
  console.log("Board VFX e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
