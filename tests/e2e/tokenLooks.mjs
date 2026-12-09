// End-to-end: token looks (shared/tokenLooks.ts). A player's sheet has two extra looks; the player
// switches their token to one from the phone, and the GM switches it to the other from the token
// popup. Run with `npm run test:e2e -- tests/e2e/tokenLooks.mjs`. Set SHOTS_DIR to save dark-theme
// screenshots, and LOOKS_BASE to a folder of usual.png, bleeding.png and angry.png the site serves.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter } from "../../shared/ruleset.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
// Any picture the site serves will do for the test; LOOKS_BASE gives nicer ones for screenshots.
const base = process.env.LOOKS_BASE;
const PIC = base
  ? { usual: `${SITE}/${base}/usual.png`, bleeding: `${SITE}/${base}/bleeding.png`, angry: `${SITE}/${base}/angry.png` }
  : { usual: `${SITE}/starter/statue.svg`, bleeding: `${SITE}/starter/bones.svg`, angry: `${SITE}/starter/brazier.svg` };
const run = Date.now().toString(36);
const GM = { email: `gm-lk-${run}@example.com`, password: "password123", name: "Looks GM" };
const PLAYER = { email: `pl-lk-${run}@example.com`, password: "password123", name: "Looks Player" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Looks ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
const playerId = await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
// The player's sheet, saved as the player: the security rules take the looks list.
const blank = blankCharacter(playerId, "Roland");
await setDoc(doc(db, "games", gameId, "characters", playerId), {
  ...blank,
  details: { ...blank.details, occupation: "Fixer", age: "31", appearance: "Black suit, tired eyes." },
  portrait: PIC.usual,
  looks: [{ name: "Bleeding", url: PIC.bleeding }, { name: "Angry", url: PIC.angry }],
});
await signOut(auth);

const browser = await chromium.launch();
const errors = [];
async function signedIn(who, viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${who.name}: ${e.message}`));
  await page.goto(`${SITE}/login`);
  await page.fill("input[type=email]", who.email);
  await page.fill("input[type=password]", who.password);
  await page.click("button.big-button");
  await page.waitForURL(`${SITE}/`, { timeout: 20_000 });
  return page;
}
const shot = async (page, name, opts = {}) => SHOTS && (await page.screenshot({ path: join(SHOTS, name), ...opts }));

try {
  const gm = await signedIn(GM, { width: 1440, height: 900 });
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector("text=Sweeper", { timeout: 30_000 });

  const phone = await signedIn(PLAYER, { width: 390, height: 844 });
  // The sheet: the looks sit on the Fixer License, under the photo and particulars.
  await phone.setViewportSize({ width: 1100, height: 1400 });
  await phone.goto(`${SITE}/games/${gameId}/characters/${playerId}`);
  const looksEditor = phone.locator(".license .token-looks");
  await looksEditor.waitFor({ timeout: 20_000 });
  assert.equal(await looksEditor.locator("input.token-look-name").count(), 2);
  if (SHOTS) await phone.locator(".license").screenshot({ path: join(SHOTS, "1-sheet-looks.png") });

  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(`${SITE}/games/${gameId}/play`);
  await phone.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  const myPortrait = phone.locator(".pt-who .portrait img");
  await myPortrait.waitFor({ timeout: 20_000 });
  assert.equal(await myPortrait.getAttribute("src"), PIC.usual);

  // The player switches from the phone: tap your portrait, pick a look.
  await phone.click(".pt-who");
  const switcher = phone.locator(".info-looks .look-switcher");
  await switcher.waitFor();
  assert.equal(await switcher.locator(".look-option").count(), 3, "Usual, Bleeding, Angry");
  await switcher.locator('.look-option[title="Bleeding"]').click();
  await phone.waitForFunction((src) => document.querySelector(".pt-who .portrait img")?.getAttribute("src") === src, PIC.bleeding, { timeout: 10_000 });
  await phone.locator('.look-option[title="Bleeding"][aria-pressed="true"]').waitFor();
  await shot(phone, "2-phone-switch.png");

  // The GM's map shows it, and the GM switches it from the token popup.
  const token = gm.locator('.grid button[title="Roland"]');
  await gm.waitForFunction((src) => (document.querySelector('.grid button[title="Roland"]')?.getAttribute("style") ?? "").includes(src), PIC.bleeding, { timeout: 10_000 });
  await token.click();
  const popup = gm.locator(".token-popup .look-switcher");
  await popup.waitFor();
  await popup.locator('.look-option[title="Angry"]').click();
  await gm.locator('.token-popup .look-option[title="Angry"][aria-pressed="true"]').waitFor({ timeout: 10_000 });
  await phone.waitForFunction((src) => document.querySelector(".pt-who .portrait img")?.getAttribute("src") === src, PIC.angry, { timeout: 10_000 });
  await shot(gm, "3-gm-popup.png");

  assert.deepEqual(errors, [], "no page crashed");
  console.log("Token looks test passed");
} finally {
  await browser.close();
}
process.exit(0);
