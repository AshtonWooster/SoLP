// Confirmation email (shared/verify.ts): sign-up sends the link, so Account settings holds its
// "Send the link again" button for a minute instead of letting a click hit Firebase's
// auth/too-many-requests, which restarts Firebase's own block. Run with
// `npm run test:e2e -- tests/e2e/confirmEmail.mjs`; SHOT=<file> also saves a screenshot.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const email = `confirm-${Date.now().toString(36)}@example.com`;
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 760 }, colorScheme: "dark" });
  await ctx.addInitScript(() => localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm"] })));
  const page = await ctx.newPage();
  await page.goto(`${SITE}/signup`);
  await page.fill("input[type=email]", email);
  await page.getByLabel("Display name").fill("Confirm Tester");
  await page.fill("input[type=password]", "password123");
  await page.click("button.big-button");
  await page.waitForURL(`${SITE}/`, { timeout: 20_000 });
  await page.goto(`${SITE}/settings`);
  const button = page.locator("button", { hasText: /Send (the link )?again/ }).first();
  await button.waitFor({ timeout: 20_000 });
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.disabled && /Send again in \d+s/.test(b.innerText)), null, {
    timeout: 10_000,
  });
  assert.equal(await button.isDisabled(), true, "the button waits after sign-up's email");
  if (process.env.SHOT) {
    const part = page.locator(".account-part", { hasText: "Not confirmed" });
    await part.scrollIntoViewIfNeeded();
    await page.screenshot({ path: process.env.SHOT, fullPage: false });
  }
  // Once the wait is over, the button sends again and waits once more.
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("solp.confirmEmail.nextSend.")) localStorage.setItem(k, "0");
  });
  await page.reload();
  await page.locator("button", { hasText: "Send the link again" }).first().waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => !b.disabled && /Send the link again/.test(b.innerText)));
  await page.locator("button", { hasText: "Send the link again" }).first().click();
  await page.getByRole("status").filter({ hasText: "Sent." }).waitFor({ timeout: 10_000 });
  assert.equal(await button.isDisabled(), true, "the button waits again after a send");
  console.log("confirm email: ok");
} finally {
  await browser.close();
}
