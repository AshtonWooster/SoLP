// Screenshots of the new mark in the top bar, the front page and the sign-in page (SHOTS_DIR, dark themes).
// `npm run test:e2e -- tests/e2e/brandShots.mjs`
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch();
const shoot = async (page, name, clip) => SHOTS && page.screenshot({ path: join(SHOTS, name), ...(clip ? { clip } : {}) });
const open = async (theme, path) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.addInitScript((t) => {
    if (!localStorage.getItem("solp-theme")) localStorage.setItem("solp-theme", t);
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "board", "library", "vfx"] }));
  }, theme);
  const page = await ctx.newPage();
  await page.goto(`${SITE}${path}`);
  return page;
};

let page = await open("library", "/");
await page.locator(".brand-mark-hero").waitFor();
assert.ok(await page.locator(".brand-mark-hero path").count() > 5, "the full mark on the front page");
await shoot(page, "1-front-page.png");

page = await open("library", "/signup");
await page.locator(".brand .solp-mark").waitFor();
await shoot(page, "2-sign-up.png");
await page.getByLabel(/name/i).first().fill("Brand Test");
await page.getByLabel(/email/i).fill(`brand${Date.now()}@example.com`);
await page.getByLabel(/password/i).first().fill("password123");
await page.locator("form button[type=submit], form .big-button").first().click();
await page.locator(".topbar .brand .solp-mark").waitFor({ timeout: 20000 });
const box = await page.locator(".topbar .brand .solp-mark").boundingBox();
assert.ok(box && box.width >= 20 && box.width <= 40, `the top bar mark is a sensible size (${box?.width})`);
await page.waitForTimeout(600);
await page.keyboard.press("Escape"); // the welcome tour
await page.waitForTimeout(400);
await shoot(page, "3-dashboard-library.png");
for (const t of ["facility", "limbus", "reception", "backstreets"]) {
  // The account's saved theme wins over this device's, so switch the page's theme directly.
  await page.evaluate((th) => (document.documentElement.dataset.theme = th), t);
  await page.waitForTimeout(400);
  await shoot(page, `4-topbar-${t}.png`, { x: 0, y: 0, width: 520, height: 64 });
}
console.log("Brand shots passed");
await browser.close();
process.exit(0);
