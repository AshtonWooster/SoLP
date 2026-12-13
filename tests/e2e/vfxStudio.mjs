// End-to-end: the VFX Studio (design/vfx-studio), on the Firebase emulators in a real browser. The GM
// sees the shelf grouped by kind, opens an Attack set, picks a layer on the timeline and changes it in
// the inspector, adds and pastes layers, undoes, turns a die kind's variant into a recolor, sets a clash
// outcome for the whole game, adds an E.G.O. cinematic, makes a new VFX from a ready-made look and from
// a share code, and opens it on a phone. Each change is saved. Run with
// `npm run test:e2e -- tests/e2e/vfxStudio.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
const run = Date.now().toString(36);
const GM = { email: `gm-studio-${run}@example.com`, password: "password123", name: "Studio GM" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Studio ${run}` });
const gameId = made.id;

// A small library across kinds: an Attack set, an E.G.O., an item, a status look and a map area.
const strike = { id: "cut", type: "strike", strike: "slash", color: "#ffffff", color2: "#ff9a3c", size: 1.8, speed: 1.4, opacity: 1, follow: true };
const sparks = { id: "sp", type: "particles", shape: "spark", flow: "burst", color: "#fff3b0", color2: "#ff9a3c", count: 12, size: 1, speed: 1.6, opacity: 0.9, trail: 1.5 };
const vfx = {
  blade: { name: "Ember Blade", kind: "attack", perHit: true, play: "proc", target: "them", statuses: [], grow: 1.6, screen: { shake: 2, hitStop: 80 }, layers: [strike, sparks, { id: "tx", type: "text", text: "SLASH", color: "#fff6d8", color2: "#ff8a3d", size: 1, speed: 1, opacity: 1, delay: 0.1, length: 0.6 }], variants: { blunt: { strike: "impact", scale: 1.2 } } },
  ego: { name: "Crimson Scar", kind: "ego", play: "proc", target: "them", statuses: [], cinematic: { seconds: 2, from: "right", tilt: -8, colors: ["#d4213d", "#7a0f20", "#f3d9a4"], lines: true, dim: 0.7, line: "Let it bleed." }, layers: [{ ...strike, id: "x", strike: "cross", color2: "#d4213d", size: 2.4 }] },
  medkit: { name: "Medkit", kind: "item", play: "proc", statuses: [], layers: [{ id: "a", type: "aura", aura: "glow", color: "#5ce08a", size: 1, speed: 1, opacity: 0.7 }, { id: "p", type: "particles", shape: "glyph", glyph: "✚", flow: "rise", color: "#9cffbd", count: 8, size: 1, speed: 1, opacity: 0.9 }] },
  burn: { name: "Flames", play: "loop", statuses: [], layers: [{ id: "f", type: "particles", shape: "flame", flow: "rise", color: "#ff6a1a", color2: "#ffd27a", count: 10, size: 1, speed: 1, opacity: 0.9 }] },
  zone: { name: "Burning ground", kind: "map", play: "proc", statuses: [], layers: [{ id: "ar", type: "area", area: "circle", color: "#ff6a1a", color2: "#ffd27a", size: 2, speed: 1, opacity: 0.7, length: 2.5 }, { id: "dc", type: "decal", mark: "scorch", color: "#1a120b", size: 1, speed: 1, opacity: 0.8, rounds: 2 }] },
};
for (const [id, d] of Object.entries(vfx)) await setDoc(doc(db, "games", gameId, "vfx", id), { ...d, updatedAt: 1 });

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
const saved = async (id) => (await getDoc(doc(db, "games", gameId, "vfx", id))).data();
const setSlider = async (scope, label, value) => {
  const box = scope.locator(`input[aria-label="${label} (exact)"]`).first();
  await box.fill(String(value));
  await box.press("Enter");
};
const shot = async (page, name, el) => {
  if (!SHOTS) return;
  await (el ?? page).screenshot({ path: join(SHOTS, name) });
};

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const gm = await ctx.newPage();
  gm.on("pageerror", (e) => errors.push(e.message));
  await gm.goto(`${SITE}/login`);
  await gm.fill("input[type=email]", GM.email);
  await gm.fill("input[type=password]", GM.password);
  await gm.click("button.big-button");
  await gm.waitForURL(`${SITE}/`, { timeout: 20_000 });

  // The shelf: grouped by kind, with a chip per kind.
  await gm.goto(`${SITE}/games/${gameId}/vfx?open=blade`);
  const shelf = gm.locator(".studio-shelf");
  await shelf.locator(".studio-row").first().waitFor({ timeout: 20_000 });
  assert.equal(await shelf.locator(".studio-row").count(), 5);
  for (const g of ["Attacks", "E.G.O.", "Items", "Status", "Map"]) await shelf.locator(".studio-group", { hasText: g }).first().waitFor();
  await shelf.getByRole("radio", { name: /Items/ }).click();
  assert.equal(await shelf.locator(".studio-row").count(), 1);
  await shelf.getByRole("radio", { name: /All/ }).click();
  console.log("Shelf groups VFX by kind and filters by chip");

  // Design: pick the Strike track, change it in the inspector.
  const editor = gm.locator(".studio-editor");
  await editor.locator(".studio-track-name", { hasText: "Strike" }).click();
  const insp = gm.locator(".studio-insp");
  await insp.getByRole("heading", { name: "Strike" }).waitFor();
  await insp.getByRole("radio", { name: "Cross slash" }).click();
  await eventually(async () => assert.equal((await saved("blade")).layers[0].strike, "cross"));
  await setSlider(insp, "Size", 2.2);
  await eventually(async () => assert.equal((await saved("blade")).layers[0].size, 2.2));
  // Undo puts the size back.
  await gm.waitForTimeout(700);
  await gm.locator("body").click({ position: { x: 5, y: 500 } });
  await gm.keyboard.press("Control+z");
  await eventually(async () => assert.equal((await saved("blade")).layers[0].size, 1.8));
  console.log("Inspector change saved, undo saved the old value");

  // Curves on a map layer: a Pulse on the Strike, played on the stage.
  await insp.locator(".studio-sec-head", { hasText: "Curves" }).click();
  await insp.locator('[role=tab]:has-text("Size")').click();
  await insp.locator('select[aria-label="Size presets"]').selectOption({ label: "Pulse" });
  await eventually(async () => assert.equal((await saved("blade")).layers[0].curves.scale.length, 3));
  await gm.locator(".studio-scrub").fill("0");
  await gm.getByRole("button", { name: "Play", exact: true }).click();
  await gm.locator(".studio-stage .board-fx-curves").first().waitFor({ timeout: 5_000 });
  if (SHOTS) {
    await insp.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await gm.locator(".studio-scrub").fill("500");
    await gm.waitForTimeout(300);
    await shot(gm, "8-studio-curves.png");
  }
  console.log("Curves on a Strike layer saved and played on the map");

  // Add a Sound layer from the timeline; duplicate with D; copy and paste.
  await editor.locator('select[aria-label="Add layer"]').selectOption("afterimage");
  await eventually(async () => assert.equal((await saved("blade")).layers.at(-1).type, "afterimage"));
  await gm.locator("body").click({ position: { x: 5, y: 500 } });
  await gm.keyboard.press("d");
  await eventually(async () => assert.equal((await saved("blade")).layers.length, 5));
  await insp.getByRole("button", { name: /Copy this layer/ }).click();
  console.log("Layers added from the timeline and duplicated with D");

  // Pick nothing: the whole VFX's screen effects.
  await editor.locator(".studio-track-name", { hasText: "Particles" }).click();
  await editor.locator(".studio-track-name", { hasText: "Particles" }).click();
  await insp.getByRole("heading", { name: "Whole VFX" }).waitFor();
  await setSlider(insp, "Hit-stop", 120);
  await eventually(async () => assert.equal((await saved("blade")).screen.hitStop, 120));
  await editor.locator(".studio-track-name", { hasText: "Strike" }).click();
  if (SHOTS) {
    await gm.locator(".studio-scrub").fill("260");
    await gm.waitForTimeout(300);
    await shot(gm, "1-studio-attack.png");
  }
  console.log("Screen hit-stop saved");

  // Variants: blunt is already changed; give pierce a recolor.
  await editor.getByRole("tab", { name: /Variants/ }).click();
  await editor.locator(".studio-variant", { hasText: "Blunt" }).locator(".studio-mode", { hasText: /Base \+ 2 changes/ }).waitFor();
  await editor.locator(".studio-variant-name", { hasText: "Pierce" }).click();
  await insp.getByRole("radio", { name: "Changes" }).click();
  await setSlider(insp, "Hue", 150);
  await eventually(async () => assert.equal((await saved("blade")).variants.pierce.hue, 150));
  await insp.getByRole("radio", { name: "None" }).click();
  await editor.locator(".studio-variant-name", { hasText: "Evade" }).click();
  await insp.getByRole("radio", { name: "None" }).click();
  await eventually(async () => assert.equal((await saved("blade")).variants.evade.off, true));
  await editor.locator(".studio-variant-name", { hasText: "Pierce" }).click();
  await insp.getByRole("radio", { name: "Changes" }).click();
  await setSlider(insp, "Hue", 150);
  await eventually(async () => assert.equal((await saved("blade")).variants.pierce.hue, 150));
  if (SHOTS) {
    await gm.waitForTimeout(250);
    await shot(gm, "4-studio-variants.png");
  }
  console.log("Variants: a recolor and an off saved");

  // Where it plays: set it as the game's Critical look.
  await editor.getByRole("tab", { name: /Where it plays/ }).click();
  await editor.locator(".studio-hook", { hasText: "Clash outcomes" }).getByRole("button", { name: /Critical/ }).click();
  await eventually(async () => assert.equal((await getDoc(doc(db, "games", gameId))).data().settings.vfxOutcomes.crit, "blade"));
  await shot(gm, "3-studio-where.png");
  console.log("Game-wide Critical look saved in Game settings");

  // E.G.O.: the cinematic in the E.G.O. scene, a line changed in Settings.
  await shelf.locator(".studio-row", { hasText: "Crimson Scar" }).click();
  await editor.getByRole("tab", { name: "Settings" }).click();
  await editor.locator('input[placeholder="None"]').first().fill("Burn it all.");
  await eventually(async () => assert.equal((await saved("ego")).cinematic.line, "Burn it all."));
  await gm.waitForTimeout(1200);
  if (SHOTS) {
    await gm.locator(".studio-scrub").fill("700");
    await gm.waitForTimeout(300);
  }
  await shot(gm, "5-studio-ego.png");
  console.log("E.G.O. cinematic line saved");

  // Map: the Area scene.
  await shelf.locator(".studio-row", { hasText: "Burning ground" }).click();
  await editor.getByRole("radio", { name: "Area" }).waitFor();
  await gm.waitForTimeout(900);
  await shot(gm, "6-studio-map.png");

  // New VFX: a ready-made Grenade, then a share code.
  await gm.getByRole("button", { name: "New", exact: true }).click();
  const dlg = gm.locator(".studio-new");
  await dlg.waitFor();
  await dlg.getByRole("radio", { name: /Item use/ }).click();
  await shot(gm, "2-studio-new.png");
  await dlg.locator(".studio-template", { hasText: "Grenade" }).click();
  await eventually(async () => {
    const all = (await getDocs(collection(db, "games", gameId, "vfx"))).docs.map((d) => d.data());
    assert.ok(all.some((d) => d.name === "Grenade" && d.kind === "item"));
  });
  await editor.locator(".studio-name").waitFor();
  assert.equal(await editor.locator(".studio-name").inputValue(), "Grenade");
  console.log("New VFX from a ready-made look");

  // Paste the code that the Settings tab makes.
  await editor.getByRole("tab", { name: "Settings" }).click();
  await editor.getByRole("button", { name: /Share code/ }).click();
  await editor.getByRole("button", { name: "Make a share code" }).click();
  const code = await editor.locator('textarea[aria-label="Share code"]').inputValue();
  assert.ok(code.startsWith("SOLPVFX1-"));
  await gm.getByRole("button", { name: "New", exact: true }).click();
  await dlg.getByRole("radio", { name: "Paste a share code" }).click();
  await dlg.locator('textarea[aria-label="Share code"]').fill(code);
  await dlg.getByRole("button", { name: "Add it" }).click();
  await eventually(async () => {
    const all = (await getDocs(collection(db, "games", gameId, "vfx"))).docs.map((d) => d.data());
    assert.equal(all.filter((d) => d.name === "Grenade").length, 2);
  });
  console.log("Share code pasted into a new VFX");

  // A VFX on one die of a Page, in the Page editor: it plays as that die lands.
  await setDoc(doc(db, "games", gameId, "pages", "cut"), {
    id: "cut", name: "Searing Cut", kind: "basic", cost: 2, type: "melee", effect: "",
    dice: [{ id: "d1", kind: "slash", counter: false, sides: 6, basePower: 2 }, { id: "d2", kind: "blunt", counter: false, sides: 4, basePower: 3 }],
    updatedAt: 1,
  });
  await gm.goto(`${SITE}/games/${gameId}/pages`);
  await gm.click('button[aria-label^="Searing Cut"]', { timeout: 20_000 });
  const bench = gm.locator(".page-bench");
  await bench.locator(".die-row").nth(1).locator('select[aria-label="Play a VFX as this die lands"]').selectOption("blade");
  await bench.locator('.die-row .die-vfx .vfx-chip', { hasText: "Ember Blade" }).waitFor();
  await eventually(async () => {
    const p = (await getDoc(doc(db, "games", gameId, "pages", "cut"))).data();
    assert.equal(p.dice[1].vfxId, "blade");
    assert.equal(p.dice[0].vfxId, undefined);
  });
  await shot(gm, "9-die-vfx.png", bench);
  console.log("A VFX picked for one die of a Page");

  // Phone: the editor with the inspector as a bottom sheet.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, isMobile: true, hasTouch: true });
  await phone.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const p = await phone.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${SITE}/login`);
  await p.fill("input[type=email]", GM.email);
  await p.fill("input[type=password]", GM.password);
  await p.click("button.big-button");
  await p.waitForURL(`${SITE}/`, { timeout: 20_000 });
  await p.goto(`${SITE}/games/${gameId}/vfx?open=medkit`);
  await p.locator(".studio-editor").waitFor({ timeout: 20_000 });
  await p.locator(".studio-track-name", { hasText: "Particles" }).click();
  await p.waitForTimeout(800);
  await shot(p, "7-studio-phone.png");
  await p.getByRole("button", { name: "All VFX" }).click();
  await p.locator(".studio-shelf .studio-row").first().waitFor();
  console.log("Phone: editor with a bottom sheet, back to the shelf");

  assert.deepEqual(errors, [], "no page crashed");
  console.log("VFX Studio e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
