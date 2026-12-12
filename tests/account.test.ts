// Account settings: themes and display names. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanDisplayName, DEFAULT_THEME, displayNameError, isLightTheme, MAX_NAME, THEME_INFO, THEMES, themeOf } from "../shared/account.ts";

test("Library Hall is the house style: accounts that never picked a theme open in it", () => {
  assert.equal(DEFAULT_THEME, "library");
  assert.equal(themeOf(undefined), "library");
  assert.equal(themeOf(null), "library");
});

test("the retired Classic look opens as Library Hall, with nothing to migrate", () => {
  assert.equal(themeOf("classic"), "library");
  assert.equal((THEMES as readonly string[]).includes("classic"), false);
});

test("every Project Moon theme can be picked; anything else falls back to Library Hall", () => {
  assert.deepEqual([...THEMES], ["library", "reception", "facility", "limbus", "backstreets", "daylight"]);
  for (const t of THEMES) assert.equal(themeOf(t), t);
  assert.equal(themeOf("neon"), "library");
  assert.equal(themeOf(3), "library");
  for (const t of THEMES) assert.ok(THEME_INFO[t].name && THEME_INFO[t].description);
});

test("Daylight is the one light theme; the rest stay dark", () => {
  assert.equal(isLightTheme("daylight"), true);
  for (const t of THEMES) if (t !== "daylight") assert.equal(isLightTheme(t), false, t);
  assert.equal(isLightTheme(themeOf(undefined)), false);
});

test("the light theme can be picked and is stored under its own id", () => {
  assert.equal(themeOf("daylight"), "daylight");
  assert.equal(THEME_INFO.daylight.name, "Daylight");
  assert.equal(themeOf("light"), "library");
});

test("display names are trimmed, single-spaced and capped like signup", () => {
  assert.equal(cleanDisplayName("  Roland   the  Black "), "Roland the Black");
  assert.equal(cleanDisplayName("x".repeat(40)).length, MAX_NAME);
});

test("display names must be present and at most 32 characters", () => {
  assert.equal(displayNameError("Angela"), "");
  assert.equal(displayNameError("   "), "Enter a display name.");
  assert.equal(displayNameError("x".repeat(33)), "Keep it to 32 characters.");
  assert.equal(displayNameError(` ${"x".repeat(32)} `), "");
});

test("account settings are one column of boxes: Theme, Account, Preferences, then Data", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../src/screens/Account.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const boxes = [...page.matchAll(/<section className="panel settings-section[^"]*" aria-label="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(boxes, ["Theme", "Account", "Preferences", "Data"]);
  // Display name and password share the Account box; deleting the account sits in Data with Download my data.
  const account = page.slice(page.indexOf('aria-label="Account"'), page.indexOf('aria-label="Preferences"'));
  assert.match(account, /<h3>Display name<\/h3>/);
  assert.match(account, /<ChangePassword /);
  const data = page.slice(page.indexOf('aria-label="Data"'));
  assert.match(data, /<h3>Download my data<\/h3>[\s\S]*<MyDataButton \/>[\s\S]*<DeleteAccountSection /);
  // The boxes stay in one column (never the Game settings' two-column body), beside the same section list
  // Game settings has (design/cohesion-audit), and the themes stay in one row.
  const shell = readFileSync(new URL("../src/shell.css", import.meta.url), "utf8");
  assert.match(shell, /\.account-body \{ display: flex; flex-direction: column;/);
  assert.match(page, /className="tabs settings-tabs account-jump"/);
  assert.match(styles, /\.theme-options \{ display: grid; grid-auto-flow: column;/);
});
