// End-to-end: every page stays usable however the desktop window is sized (resizing the browser, a
// laptop that isn't maximised, browser zoom). At each size from a big monitor down to 900×600 and a
// short 1440×560, no page scrolls sideways and no button, link or field is cut off by a box that can't
// scroll; the GM's tool rail keeps every tool on screen; the game rail folds to icons below 1200px so
// editors keep their room; tab rows wrap instead of hiding tabs; the New VFX dialog fits the window.
// Run with `npm run test:e2e -- tests/e2e/windowSizes.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter } from "../../shared/ruleset.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const SIZES = [[1920, 1080], [1366, 768], [1280, 720], [1100, 800], [960, 720], [900, 600], [1440, 560]];
const run = Date.now().toString(36);
const GM = { email: `gm-ws-${run}@example.com`, password: "password123", name: "Window GM" };
const PL = { email: `pl-ws-${run}@example.com`, password: "password123", name: "Window Player" };

const app = initializeApp({ projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com" });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const fns = getFunctions(app);
connectFunctionsEmulator(fns, "127.0.0.1", 5001);

async function account(who) {
  const cred = await createUserWithEmailAndPassword(auth, who.email, who.password);
  await updateProfile(cred.user, { displayName: who.name });
  await setDoc(doc(db, "users", cred.user.uid), { displayName: who.name, email: who.email, theme: "library" });
  return cred.user.uid;
}
await account(GM);
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Windows ${run}` });
const g = made.id;
const code = (await getDoc(doc(db, "games", g, "gm", "meta"))).data().inviteCode;
await signOut(auth);
const plUid = await account(PL);
await httpsCallable(fns, "joinGame")({ code });
const die = (id, kind, sides, basePower) => ({ id, kind, counter: false, sides, basePower });
const ch = blankCharacter(plUid, PL.name);
ch.weapons = [{ id: "w1", name: "Ember Knife", hands: 1, description: "", passives: [], pages: [{ id: "k1", name: "Quick Slash", kind: "basic", cost: 1, type: "melee", dice: [die("a1", "slash", 4, 2)], effect: "" }] }];
ch.deck = [{ pageId: "k1", copies: 6 }];
await setDoc(doc(db, "games", g, "characters", plUid), ch);
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);
await setDoc(doc(db, "games", g, "items", "ration"), { name: "Ration Bar", kind: "usable", description: "Eat it to recover 6 Health.", effects: [], updatedAt: 1 });
await setDoc(doc(db, "games", g, "effects", "keen"), { name: "Keen Eye", kind: "status", stats: [], requires: [], note: "Sharper aim.", decay: "none", rules: [], updatedAt: 1 });
await setDoc(doc(db, "games", g, "pages", "cut"), { id: "cut", name: "Searing Cut", kind: "basic", cost: 2, type: "melee", dice: [die("d1", "slash", 6, 1), die("d2", "block", 4, 2)], effect: "A cut.", updatedAt: 1 });
await setDoc(doc(db, "games", g, "table", "state"), {
  map: { id: "yard", name: "Yard", width: 14, height: 10, items: [], walls: [] },
  tokens: { ghoul: { id: "ghoul", name: "Ghoul", side: "enemy", x: 5, y: 2, color: "#7a2e2e", resources: { hp: 20, maxHp: 20, stagger: 10, maxStagger: 10, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 } } },
  log: ["Table created."],
}, { merge: true });

// What the page looks like to someone using it: sideways scrolling, and controls cut off by a box they can't scroll.
function faults() {
  const vw = innerWidth;
  const shown = (el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.visibility !== "hidden" && s.display !== "none" && r.width > 0 && r.height > 0 && +s.opacity !== 0;
  };
  const label = (el) => (el.getAttribute("aria-label") || el.textContent || el.getAttribute("placeholder") || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
  const scrolls = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/(auto|scroll)/.test(s.overflowX + s.overflowY)) return true;
    }
    return false;
  };
  const clipper = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX !== "visible" || s.overflowY !== "visible") return p;
    }
    return null;
  };
  const out = [];
  if (document.documentElement.scrollWidth > vw + 1) out.push(`the page scrolls sideways (${document.documentElement.scrollWidth}px wide)`);
  const controls = [...document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [role=tab]")].filter(shown);
  for (const el of controls) {
    if (el.closest("canvas, .sr-only")) continue;
    const r = el.getBoundingClientRect();
    if (!scrolls(el) && (r.right > vw + 1 || r.left < -1)) out.push(`"${label(el)}" runs off the side`);
    const box = clipper(el);
    if (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowX + getComputedStyle(box).overflowY)) {
      const c = box.getBoundingClientRect();
      const partly = r.top < c.bottom && r.bottom > c.top && r.left < c.right && r.right > c.left;
      if (partly && (r.right > c.right + 2 || r.left < c.left - 2 || r.bottom > c.bottom + 2 || r.top < c.top - 2)) out.push(`"${label(el)}" is cut off`);
    }
  }
  return [...new Set(out)];
}

const browser = await chromium.launch();
const errors = [];
async function signIn(who) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "board", "library", "vfx"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${SITE}/login`);
  await page.fill("input[type=email]", who.email);
  await page.fill("input[type=password]", who.password);
  await page.click("button.big-button");
  await page.waitForURL(`${SITE}/`, { timeout: 20_000 });
  return page;
}
const size = async (page, w, h) => {
  await page.setViewportSize({ width: w, height: h });
  await page.waitForTimeout(350);
};

try {
  const gm = await signIn(GM);
  const pages = [
    ["home", "/", ".game-tile"],
    ["account", "/settings", "h1"],
    ["game", `/games/${g}`, "nav.game-rail"],
    ["sheet", `/games/${g}/characters/${plUid}`, "[data-tour=sheet-tabs]"],
    ["characters", `/games/${g}/npcs`, ".page-head"],
    ["settings", `/games/${g}/settings`, "input[aria-label='Game name']"],
    ["items", `/games/${g}/items`, "text=Ration Bar"],
    ["equipment", `/games/${g}/equipment`, ".page-head"],
    ["pages", `/games/${g}/pages`, "text=Searing Cut"],
    ["effects", `/games/${g}/effects`, "text=Keen Eye"],
    ["vfx", `/games/${g}/vfx`, ".studio"],
    ["packages", `/games/${g}/packages`, ".page-head"],
    ["library", `/library/${g}`, "nav.game-rail"],
    ["help", "/help", "h1"],
    ["learn", "/learn", "h1"],
    ["workshop", "/workshop", "h1"],
    ["gm", `/games/${g}/gm`, ".gm-toolbar"],
    ["gm-edit", `/games/${g}/gm?mode=edit`, ".gm-toolbar"],
  ];
  const problems = [];
  for (const [name, path, ready] of pages) {
    await size(gm, 1920, 1080);
    await gm.goto(SITE + path);
    await gm.locator(ready).first().waitFor({ timeout: 30_000 });
    await gm.waitForTimeout(800);
    for (const [w, h] of SIZES) {
      await size(gm, w, h);
      for (const f of await gm.evaluate(faults)) problems.push(`${name} at ${w}×${h}: ${f}`);
      if (name === "gm") {
        // Every tool on the GM's rail stays on screen.
        const lowest = await gm.evaluate(() => Math.max(...[...document.querySelectorAll(".gm-toolbar .rail-btn")].map((b) => b.getBoundingClientRect().bottom)));
        if (lowest > h) problems.push(`gm at ${w}×${h}: a rail tool sits below the window (${Math.round(lowest)}px)`);
      }
      if (SHOTS && ((w === 900 && h === 600) || (w === 1440 && h === 560))) await gm.screenshot({ path: join(SHOTS, `${name}-${w}x${h}.png`) });
    }
  }
  assert.deepEqual(problems, [], "every page is usable at every window size");
  console.log(`${pages.length} pages at ${SIZES.length} window sizes: nothing cut off, no sideways scrolling`);

  // The game rail folds to icons below 1200px, and comes back on a wide window.
  await gm.goto(`${SITE}/games/${g}/items`);
  await gm.locator("nav.game-rail").waitFor({ timeout: 20_000 });
  await size(gm, 1366, 768);
  assert.equal(await gm.locator(".shell.rail-collapsed").count(), 0, "names on a 1366px window");
  await size(gm, 1100, 800);
  await gm.locator(".shell.rail-collapsed").waitFor();
  await gm.getByRole("button", { name: "Show the page names" }).click();
  await gm.locator(".shell:not(.rail-collapsed)").waitFor();
  await size(gm, 1366, 768);
  await gm.reload();
  await gm.locator("nav.game-rail").waitFor({ timeout: 20_000 });
  assert.equal(await gm.locator(".shell.rail-collapsed").count(), 0, "opening it on a narrow window doesn't change the saved choice");
  console.log("The game rail folds to icons below 1200px");

  // Every tab of the character sheet stays on screen: the row wraps instead of hiding the last ones.
  await gm.goto(`${SITE}/games/${g}/characters/${plUid}`);
  const tabs = gm.locator("[data-tour=sheet-tabs]");
  await tabs.waitFor({ timeout: 20_000 });
  for (const [w, h] of [[900, 600], [960, 720]]) {
    await size(gm, w, h);
    const hidden = await tabs.evaluate((row) => {
      const box = row.getBoundingClientRect();
      return [...row.children].filter((t) => t.getBoundingClientRect().right > box.right + 1).map((t) => t.textContent);
    });
    assert.deepEqual(hidden, [], `every sheet tab shows at ${w}×${h}`);
  }
  console.log("Tab rows wrap");

  // The New VFX dialog fits a short window; its last choice can be reached and the templates keep their names.
  await size(gm, 1440, 560);
  await gm.goto(`${SITE}/games/${g}/vfx`);
  await gm.getByRole("button", { name: "New VFX", exact: true }).last().click({ timeout: 20_000 });
  const dialog = gm.getByRole("dialog", { name: "New VFX" });
  await dialog.waitFor();
  const box = await dialog.locator(".overlay-box").boundingBox();
  assert.ok(box.y >= 0 && box.y + box.height <= 560, `the dialog fits the window (${Math.round(box.y)}–${Math.round(box.y + box.height)})`);
  const last = dialog.locator(".studio-kind").last();
  await last.scrollIntoViewIfNeeded();
  await last.click();
  const caption = dialog.locator(".studio-template-cap").first();
  assert.ok((await caption.boundingBox()).height > 20, "template names show");
  if (SHOTS) await gm.screenshot({ path: join(SHOTS, "new-vfx-1440x560.png") });
  console.log("The New VFX dialog fits a short window");

  assert.deepEqual(errors, [], "no page crashed");
  console.log("windowSizes: all good");
} finally {
  await browser.close();
}
process.exit(0);
