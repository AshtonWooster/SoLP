// The contrast and label check (beta plan A11): axe-core (open source, MPL-2.0) on the main pages in
// every theme. Fails on text that's too faint to read (WCAG AA) and on buttons, links, images and
// fields with no name a screen reader can say. Run with `npm run test:a11y`.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const run = Date.now().toString(36);
const GM = { email: `gm-${run}@example.com`, password: "password123", name: "Smoke GM" };
const PLAYER = { email: `player-${run}@example.com`, password: "password123", name: "Smoke Player" };

// Accounts and a game, made through the same functions the app calls.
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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Smoke ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
await account(PLAYER);
const playerUid = auth.currentUser.uid;
await httpsCallable(fns, "joinGame")({ code });
await signOut(auth);
console.log(`game ${gameId}, invite ${code}`);

const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const THEMES = ["library", "reception", "facility", "limbus", "backstreets", "daylight"];
const RULES = ["color-contrast", "button-name", "link-name", "image-alt", "input-button-name", "label", "select-name", "aria-command-name", "aria-input-field-name", "aria-toggle-field-name", "svg-img-alt"];
const PAGES = {
  out: ["/", "/login", "/signup", "/help", "/help/house-rules", "/privacy"],
  gm: ["/", `/games/${gameId}`, `/games/${gameId}/gm`, `/games/${gameId}/settings`, `/games/${gameId}/packages`, `/games/${gameId}/equipment`, "/settings", "/workshop", `/library/${gameId}`, `/games/${gameId}/maps`],
  player: [`/games/${gameId}/play`, `/games/${gameId}/characters/${playerUid}`, `/games/${gameId}/items`],
};
const only = process.env.A11Y_THEMES?.split(",") ?? THEMES;

const browser = await chromium.launch();
const found = new Map();
async function check(page, theme, path) {
  await page.goto(`${SITE}${path}`);
  // Live listeners keep the network busy, so wait for the page to draw rather than for quiet.
  await page.waitForLoadState("load");
  await page.waitForTimeout(2000);
  await page.addScriptTag({ path: AXE });
  const result = await page.evaluate((rules) => window.axe.run(document, { runOnly: { type: "rule", values: rules }, resultTypes: ["violations"] }), RULES);
  for (const v of result.violations) {
    for (const n of v.nodes) {
      const key = `${v.id} | ${n.target.join(" ")}`;
      const seen = found.get(key) ?? { rule: v.id, target: n.target.join(" "), html: n.html.slice(0, 200), why: n.failureSummary?.split("\n").slice(1, 2).join(" "), where: new Set() };
      seen.where.add(`${theme} ${path}`);
      found.set(key, seen);
    }
  }
}
async function context(theme, who) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript((t) => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm"] }));
    localStorage.setItem("solp-theme", t);
  }, theme);
  const page = await ctx.newPage();
  if (who) {
    await page.goto(`${SITE}/login`);
    await page.fill("input[type=email]", who.email);
    await page.fill("input[type=password]", who.password);
    await page.click("button.big-button");
    await page.waitForURL(`${SITE}/`, { timeout: 20_000 });
    // The account's own theme wins after login: set this one there too.
    await page.evaluate((t) => localStorage.setItem("solp-theme", t), theme);
  }
  return { ctx, page };
}
try {
  for (const theme of only) {
    for (const [who, paths] of Object.entries(PAGES)) {
      const { ctx, page } = await context(theme, who === "gm" ? GM : who === "player" ? PLAYER : undefined);
      for (const path of paths) await check(page, theme, path);
      await ctx.close();
    }
    console.log(`checked ${theme}`);
  }
} finally {
  await browser.close();
}
const list = [...found.values()].map((f) => ({ ...f, where: [...f.where] }));
writeFileSync(process.env.A11Y_OUT ?? "a11y-report.json", JSON.stringify(list, null, 2));
const byRule = {};
for (const f of list) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1;
console.log("A11Y SUMMARY", JSON.stringify(byRule));
process.exit(list.length ? 1 : 0);
