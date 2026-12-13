// End-to-end: the second batch of ideas from other virtual tabletops (design/vtt-research.md).
// - Session zero: Mira answers the GM's questions from the game's page; the GM reads them in Settings.
// - Foreground layer: a roof over Mira goes see-through on the GM screen.
// - Token lock: the GM locks the Thug; trying to move it is refused.
// - Emotes: Mira reacts from her phone; the GM screen shows it over her token.
// - Session chat: Mira and the GM talk above the log; the phone counts the GM's new line.
// - Character file: Mira downloads her sheet, it's changed, and loading the file puts it back.
// Run with `npm run test:e2e -- tests/e2e/vttBatch2.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter } from "../../shared/ruleset.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-vtt2-${run}@example.com`, password: "password123", name: "Vtt GM" };
const PLAYER = { email: `mira-vtt2-${run}@example.com`, password: "password123", name: "Mira" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Rooftops ${run}` });
const gameId = made.id;
await updateDoc(doc(db, "games", gameId), {
  "settings.sessionZero": {
    intro: "Before our first night out, a few questions.",
    questions: [
      { id: "tone", text: "What kind of story are you hoping for?" },
      { id: "lines", text: "Lines: what should never come up in our game?" },
      { id: "past", text: "Anything from your character's past you'd like the story to pick up?" },
    ],
  },
});
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
const miraUid = await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
const sheet = blankCharacter(miraUid, "Mira");
sheet.primary.justice = 2;
sheet.details = { ...sheet.details, occupation: "Ran the night trains." };
await setDoc(doc(db, "games", gameId, "characters", miraUid), sheet);
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);

// A roof: tiled shingles as an SVG picture, over the house Mira stands in.
const roofSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"><defs><pattern id="s" width="24" height="16" patternUnits="userSpaceOnUse"><rect width="24" height="16" fill="#6b3a2a"/><path d="M0 16 Q12 4 24 16" fill="#8a4b34" stroke="#3b1f16" stroke-width="2"/></pattern></defs><rect width="240" height="160" fill="url(#s)"/><rect x="2" y="2" width="236" height="156" fill="none" stroke="#2a1510" stroke-width="4"/></svg>`;
const roofUrl = `data:image/svg+xml;utf8,${encodeURIComponent(roofSvg)}`;
const res = (hp, max = 48) => ({ hp, maxHp: max, stagger: 32, maxStagger: 32, light: 4, maxLight: 4, sanity: 0, maxSanity: 15 });
const table = {
  map: { id: "roofs", name: "Rooftops", width: 12, height: 8, items: [{ id: "roof", kind: "image", x: 2, y: 1, w: 4, h: 3, url: roofUrl, name: "Roof", above: true }, { id: "roof2", kind: "image", x: 4, y: 5, w: 3, h: 2, url: roofUrl, name: "Shed roof", above: true }] },
  tokens: {
    thug: { id: "thug", name: "Backstreets Thug", side: "enemy", x: 7, y: 2, color: "#c0392b", resources: res(40) },
    mira: { id: "mira", name: "Mira", side: "player", x: 3, y: 2, color: "#4fb3bf", ownerId: miraUid, resources: res(44) },
  },
  log: ["Mira slipped into the old house."],
};
await setDoc(doc(db, "games", gameId, "table", "state"), JSON.parse(JSON.stringify(table)));

const browser = await chromium.launch();
const errors = [];
async function signedIn(who, opts) {
  const ctx = await browser.newContext({ colorScheme: "dark", acceptDownloads: true, ...opts });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library", "sheet"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${who.name}: ${e.message}`));
  await p.goto(`${SITE}/login`);
  await p.fill("input[type=email]", who.email);
  await p.fill("input[type=password]", who.password);
  await p.click("button.big-button");
  await p.waitForURL(`${SITE}/`, { timeout: 20_000 });
  return p;
}
const shot = async (p, name, target) => SHOTS && (await (target ?? p).screenshot({ path: join(SHOTS, `${name}.png`) }));

try {
  // ---- Session zero: Mira answers from the game's page ----
  const phone = await signedIn(PLAYER, { ...devices["Pixel 7"] });
  await phone.goto(`${SITE}/games/${gameId}`);
  const card = phone.locator(".session-zero-card");
  await card.waitFor({ timeout: 20_000 });
  assert.match(await card.innerText(), /3 questions/);
  await card.getByRole("button", { name: "Answer" }).click();
  const form = phone.locator(".session-zero-form");
  await form.waitFor();
  await form.getByLabel(/What kind of story/).fill("Something grim, with a little hope at the end.");
  await form.getByLabel(/Lines:/).fill("Nothing with spiders, please.");
  await phone.waitForTimeout(300);
  await shot(phone, "4a-session-zero-phone");
  await form.getByRole("button", { name: "Send to my GM" }).click();
  await form.waitFor({ state: "detached" });
  await phone.locator(".session-zero-card", { hasText: "answered 2 of 3" }).waitFor({ timeout: 10_000 });
  console.log("Mira answered session zero");

  // ---- The GM reads them in Settings ----
  const gm = await signedIn(GM, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await gm.goto(`${SITE}/games/${gameId}/settings`);
  const section = gm.locator(".session-zero-settings");
  await section.waitFor({ timeout: 20_000 });
  assert.equal(await section.getByRole("textbox", { name: "Question 1", exact: true }).inputValue(), "What kind of story are you hoping for?");
  await section.locator("summary", { hasText: "Read players' answers" }).click();
  const miraRow = section.locator(".sz-player", { hasText: "Mira" });
  await miraRow.locator("summary").click();
  await miraRow.locator("dd", { hasText: "spiders" }).waitFor({ timeout: 10_000 });
  await section.scrollIntoViewIfNeeded();
  await shot(gm, "4b-session-zero-gm", section);
  console.log("The GM reads Mira's answers");

  // ---- Roof and lock on the GM screen ----
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });
  const roofs = gm.locator(".gm-map-frame .map-layer.roof .map-asset");
  await roofs.first().waitFor({ timeout: 20_000 });
  assert.equal(await roofs.count(), 2);
  assert.equal(await gm.locator(".gm-map-frame .map-layer.roof .map-asset.see-through").count(), 1, "only the roof over Mira goes see-through");
  console.log("The roof over Mira is see-through; the empty one isn't");

  await gm.locator(".gm-map-frame .token", { hasText: "Backstreets Thug" }).click();
  const popup = gm.locator(".token-popup");
  await popup.waitFor();
  await popup.getByRole("button", { name: "Lock token in place" }).click();
  await gm.locator(".gm-map-frame .token.locked").waitFor({ timeout: 5_000 });
  await popup.getByRole("button", { name: "Cheer" }).click();
  await gm.locator(".map-emote[aria-label='Backstreets Thug: Cheer']").waitFor({ timeout: 5_000 });
  await popup.getByRole("button", { name: "Close" }).click();
  // Try to move it: pick it, then a tile.
  await gm.locator(".gm-map-frame .token", { hasText: "Backstreets Thug" }).click();
  await gm.locator(".token-popup").waitFor();
  const cell = gm.locator(".gm-map-frame .cell").nth(6 * 12 + 1);
  await cell.click({ force: true });
  await gm.getByText(/locked in place\. Unlock it to move it/).first().waitFor({ timeout: 5_000 });
  console.log("A locked token can't be moved");

  // ---- Emote from the phone ----
  await phone.goto(`${SITE}/games/${gameId}/play`);
  await phone.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  await phone.locator(".pt-actions").waitFor({ timeout: 20_000 });
  await phone.getByRole("button", { name: "Float an emote over your character" }).click();
  await phone.locator(".emote-sheet").waitFor();
  await phone.locator(".emote-sheet").getByRole("button", { name: "Cheer" }).click();
  if (await gm.locator(".token-popup").count()) await gm.locator(".token-popup").getByRole("button", { name: "Close" }).click();
  const emote = gm.locator(".map-emote[aria-label='Mira: Cheer']");
  await emote.waitFor({ timeout: 10_000 });
  await gm.waitForTimeout(350);
  await shot(gm, "1-roof-lock-emote-gm", gm.locator(".gm-map-frame"));
  console.log("Mira's emote floats over her token on the GM screen");

  // ---- Session chat ----
  await phone.getByRole("button", { name: "Chat and table log" }).click();
  const say = phone.locator(".phone-talk .chat-say input");
  await say.fill("Is anyone home?");
  await say.press("Enter");
  await gm.locator(".gm-chat .chat-line", { hasText: "Is anyone home?" }).waitFor({ timeout: 10_000 });
  assert.match(await gm.locator(".gm-chat .chat-line").first().innerText(), /Mira/);
  await phone.locator(".overlay").getByRole("button", { name: "Close" }).first().click();
  const gmSay = gm.locator(".gm-chat .chat-say input");
  await gmSay.fill("The floorboards creak upstairs.");
  await gmSay.press("Enter");
  await phone.locator(".pt-actions .count-badge", { hasText: "1" }).waitFor({ timeout: 10_000 });
  console.log("The phone counts the GM's new line");
  await shot(gm, "3a-chat-gm", gm.locator(".gm-side"));
  await phone.getByRole("button", { name: "Chat and table log" }).click();
  await phone.locator(".phone-talk .chat-line", { hasText: "floorboards" }).waitFor({ timeout: 10_000 });
  await phone.waitForTimeout(300);
  await shot(phone, "3b-chat-phone");
  assert.equal(await phone.locator(".pt-actions .count-badge").count(), 0, "reading clears the count");
  await phone.locator(".overlay").getByRole("button", { name: "Close" }).first().click();
  console.log("Mira and the GM talk in the session chat");

  // ---- Character file ----
  await phone.goto(`${SITE}/games/${gameId}/characters/${miraUid}?tab=sheet`);
  const more = phone.getByRole("button", { name: "More for this character" });
  await more.waitFor({ timeout: 20_000 });
  await more.click();
  const [dl] = await Promise.all([phone.waitForEvent("download"), phone.getByRole("menuitem", { name: "Download character file" }).click()]);
  assert.equal(dl.suggestedFilename(), "Mira.solp");
  const file = join("/tmp", `mira-${run}.solp`);
  await dl.saveAs(file);
  console.log("Mira downloaded her character file");
  // Her sheet changes (as the GM, behind her back)…
  await updateDoc(doc(db, "games", gameId, "characters", miraUid), { name: "Someone else", "primary.justice": 0 });
  await phone.reload();
  await more.waitFor({ timeout: 20_000 });
  await more.click();
  const [chooser] = await Promise.all([phone.waitForEvent("filechooser"), phone.getByRole("menuitem", { name: "Load a character file…" }).click()]);
  await chooser.setFiles(file);
  const load = phone.locator(".character-load");
  await load.waitFor({ timeout: 10_000 });
  assert.match(await load.innerText(), /Mira/);
  await phone.waitForTimeout(300);
  await shot(phone, "5-character-file-phone");
  await load.getByRole("button", { name: "Replace this sheet" }).click();
  await phone.locator(".character-file-note", { hasText: "Loaded Mira" }).waitFor({ timeout: 20_000 });
  const back = (await getDoc(doc(db, "games", gameId, "characters", miraUid))).data();
  assert.equal(back.name, "Mira");
  assert.equal(back.primary.justice, 2);
  assert.equal(back.details.occupation, "Ran the night trains.");
  console.log("Loading the file put her sheet back");

  assert.deepEqual(errors, [], "no page crashed");
  console.log("VTT batch 2 e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
