// End-to-end: nothing on a lower layer shows through an open popup (the z-index scale in styles.css).
// For each popup it samples a grid of points across the popup's box and asks the browser what is
// painted on top there; every point must land inside the popup. It covers the bugs this guards:
//   - the game rail's game switcher, which the rail cut off so the page's text showed through it;
//   - the GM rail's tool names (shown on hover), which drew over an open tool menu;
//   - the map's own layers (weather, board VFX, cinematics), which drew over menus and popups
//     placed over the map whenever the map wasn't zoomed in.
// Runs on a desktop and on a phone. Run with `npm run test:e2e -- tests/e2e/layering.mjs`.
// Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { cleanVfx, newLayer } from "../../shared/vfx.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-layer-${run}@example.com`, password: "password123", name: "Layer GM" };

const app = initializeApp({ projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com" });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const fns = getFunctions(app);
connectFunctionsEmulator(fns, "127.0.0.1", 5001);

const cred = await createUserWithEmailAndPassword(auth, GM.email, GM.password);
await updateProfile(cred.user, { displayName: GM.name });
await setDoc(doc(db, "users", cred.user.uid), { displayName: GM.name, email: GM.email, theme: "library" });
// Two games, so the game switcher has one to offer.
const { data: made } = await httpsCallable(fns, "createGame")({ name: `The Long Night ${run}` });
await httpsCallable(fns, "createGame")({ name: `Backstreets Sweepers, a very long campaign name ${run}` });
const gameId = made.id;
// Steady rain over the map: its layer sits on top of the map's tiles and tokens.
await setDoc(doc(db, "games", gameId, "vfx", "rain"), cleanVfx({ name: "Rain", play: "loop", statuses: [], layers: [{ ...newLayer("weather"), weather: "rain", count: 60, opacity: 1 }] }));
const res = { hp: 44, maxHp: 44, stagger: 32, maxStagger: 32, light: 4, maxLight: 4, sanity: 0, maxSanity: 15 };
await setDoc(doc(db, "games", gameId, "table", "state"), {
  map: { id: "alley", name: "Back alley", width: 12, height: 8, weather: "rain" },
  tokens: {
    t1: { id: "t1", name: "Thug", side: "enemy", x: 3, y: 3, color: "#9b2f27", justice: 1, resources: res },
    t2: { id: "t2", name: "Thug 2", side: "enemy", x: 8, y: 5, color: "#9b2f27", justice: 1, resources: res },
  },
  log: [],
});
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);
await getDoc(doc(db, "games", gameId));

/** In the page: the points across `selector`'s box where something outside it is painted on top. */
const covered = (selector) => {
  const pop = document.querySelector(selector);
  if (!pop) return [`${selector} is not open`];
  // Layers that let clicks through still paint over things, so count them too.
  const style = document.createElement("style");
  style.textContent = "* { pointer-events: auto !important; }";
  document.head.append(style);
  // Something see-through (a tool name waiting for hover) paints nothing, so look past it.
  const seen = (el) => {
    if (getComputedStyle(el).visibility === "hidden") return false;
    for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).opacity === "0") return false;
    return true;
  };
  // Only the part on screen: a tall menu runs past the window's bottom edge.
  const b = pop.getBoundingClientRect();
  const top = Math.max(0, b.top), left = Math.max(0, b.left);
  const r = { top, left, width: Math.min(innerWidth, b.right) - left, height: Math.min(innerHeight, b.bottom) - top };
  const out = new Set();
  for (let i = 1; i < 24; i++)
    for (let j = 1; j < 24; j++) {
      const x = r.left + (r.width * i) / 24;
      const y = r.top + (r.height * j) / 24;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const hit = document.elementsFromPoint(x, y).find(seen);
      if (hit && !pop.contains(hit) && !hit.contains(pop)) out.add(`${hit.tagName.toLowerCase()}.${String(hit.className?.baseVal ?? hit.className).trim().replace(/\s+/g, ".")} "${(hit.textContent ?? "").trim().slice(0, 24)}"`);
    }
  style.remove();
  return [...out];
};
const assertOnTop = async (p, selector, what) => {
  // Let the popup finish opening: it fades and grows in, see-through for a moment.
  await p.waitForTimeout(400);
  const over = await p.evaluate(covered, selector);
  assert.deepEqual(over, [], `${what}: something shows through ${selector}: ${over.join(", ")}`);
};

const browser = await chromium.launch();
const errors = [];
async function signIn(opts) {
  const ctx = await browser.newContext({ colorScheme: "dark", ...opts, deviceScaleFactor: SHOTS ? 2 : opts.deviceScaleFactor ?? 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library", "sheet"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${SITE}/login`);
  await p.fill("input[type=email]", GM.email);
  await p.fill("input[type=password]", GM.password);
  await p.click("button.big-button");
  await p.waitForURL(`${SITE}/`, { timeout: 20_000 });
  return p;
}
const shot = async (p, name) => SHOTS && (await p.screenshot({ path: join(SHOTS, `${name}.png`) }));

try {
  const gm = await signIn({ viewport: { width: 1440, height: 900 } });

  // The game switcher at the top of the rail: wider than the rail, it must not be cut off by it.
  await gm.goto(`${SITE}/games/${gameId}/items`);
  await gm.locator(".game-rail-crest").click();
  await gm.locator(".game-rail-menu .game-rail-menu-item").nth(1).waitFor({ timeout: 15_000 });
  await assertOnTop(gm, ".game-rail-menu", "Game switcher");
  await shot(gm, "1-game-switcher");
  await gm.keyboard.press("Escape");
  // Folded to icons, the rail is narrower still.
  await gm.getByRole("button", { name: "Hide the page names" }).click();
  await gm.locator(".game-rail-crest").click();
  await gm.locator(".game-rail-menu .game-rail-menu-item").nth(1).waitFor();
  await assertOnTop(gm, ".game-rail-menu", "Game switcher, folded rail");
  await gm.keyboard.press("Escape");
  await gm.getByRole("button", { name: "Show the page names" }).click();

  // The GM screen: a tool menu stays above the other tools' names and the map's rain.
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector(".gm-map-frame .vfx-weather-layer", { timeout: 30_000 });
  const menu = gm.locator(".gm-toolbar .toolbar-menu").first();
  await menu.locator(".rail-btn").click();
  const dropdown = gm.locator(".gm-toolbar .toolbar-dropdown");
  await dropdown.waitFor();
  // Hover each tool below it: its name pops out beside it, where the open menu is.
  const box = await dropdown.boundingBox();
  const tips = gm.locator(".gm-toolbar .rail-btn:not(.on)");
  let hovered = 0;
  let first;
  for (let i = 0; i < (await tips.count()); i++) {
    const b = await tips.nth(i).boundingBox();
    if (!b || b.y < box.y || b.y > box.y + box.height) continue;
    first ??= b;
    await gm.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await gm.waitForTimeout(180);
    await assertOnTop(gm, ".gm-toolbar .toolbar-dropdown", `Tool menu, hovering tool ${i}`);
    hovered++;
  }
  assert.ok(hovered > 0, "no tool sits beside the open menu to hover");
  await gm.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await gm.waitForTimeout(300);
  await shot(gm, "2-tool-menu-hover");
  // And the rain over the map stays under the menu where it overlaps the map.
  const map = await gm.locator(".gm-map-frame .map-viewport").boundingBox();
  assert.ok(box.x + box.width > map.x, "the open menu doesn't reach over the map");
  await assertOnTop(gm, ".gm-toolbar .toolbar-dropdown", "Tool menu over the rainy map");
  await gm.keyboard.press("Escape");

  // A token's popup over the rainy map.
  await gm.locator(".token", { hasText: "Thug" }).first().click();
  await gm.locator(".token-popup").waitFor();
  await assertOnTop(gm, ".token-popup", "Token popup over the rainy map");
  await shot(gm, "3-token-popup-rain");

  // On a phone: the More sheet, and a token's popup.
  const phone = await signIn({ ...devices["Pixel 7"] });
  await phone.goto(`${SITE}/games/${gameId}/items`);
  await phone.locator(".game-tabbar").waitFor({ timeout: 20_000 });
  await phone.locator(".game-tabbar").getByRole("button", { name: /More/ }).click();
  await phone.locator(".game-tabbar-sheet").waitFor();
  await assertOnTop(phone, ".game-tabbar-sheet", "Phone More sheet");
  await shot(phone, "4-phone-more");
  await phone.keyboard.press("Escape");
  // A tool menu on the map editor stays above the bottom tab bar.
  await phone.goto(`${SITE}/games/${gameId}/maps`);
  // The desktop GM screen above still holds the table: close it to edit maps here.
  await phone.getByRole("button", { name: "Close the table and edit here" }).click({ timeout: 20_000 });
  const phoneMenu = phone.getByRole("button", { name: "Map settings" });
  await phoneMenu.waitFor({ timeout: 20_000 });
  await phoneMenu.click();
  await phone.locator(".toolbar-dropdown").waitFor();
  await assertOnTop(phone, ".toolbar-dropdown", "Phone map tool menu over the tab bar");
  await shot(phone, "5-phone-tool-menu");
  await phone.goto(`${SITE}/games/${gameId}/gm`);
  const host = phone.getByRole("button", { name: "Move hosting here" });
  await Promise.race([host.waitFor({ timeout: 20_000 }).then(() => host.click()), phone.waitForSelector(".vfx-weather-layer", { state: "attached", timeout: 20_000 })]);
  await phone.waitForSelector(".vfx-weather-layer", { state: "attached", timeout: 30_000 });
  await phone.locator(".token", { hasText: "Thug" }).first().click();
  await phone.locator(".token-popup").waitFor();
  await assertOnTop(phone, ".token-popup", "Phone token popup over the rainy map");
  await shot(phone, "6-phone-token-popup");

  assert.deepEqual(errors, [], `page errors: ${errors.join("; ")}`);
  console.log("Layering e2e passed.");
} finally {
  await browser.close();
}
process.exit(0);
