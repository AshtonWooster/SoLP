// End-to-end check of the availability poll, the .ics file and the difficulty estimate's reason
// (shared/sessions.ts, shared/encounters.ts). Run with
// `node scripts/test-e2e.mjs tests/e2e/sessionsAndEncounters.mjs`. SHOTS=<folder> saves dark screenshots.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter, blankNpc } from "../../shared/ruleset.ts";
import { newEntry } from "../../shared/library.ts";
import { newGroup } from "../../shared/encounters.ts";
import { cleanSession } from "../../shared/sessions.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-${run}@example.com`, password: "password123", name: "Poll GM" };
const PLAYERS = ["Ann", "Bo", "Cy"].map((name) => ({ email: `${name.toLowerCase()}-${run}@example.com`, password: "password123", name }));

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Poll ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
// The poll: five evenings from next week, and an enemy and an encounter for the guide.
const DAY = 86_400_000;
const start = new Date();
start.setDate(start.getDate() + 7);
start.setHours(19, 0, 0, 0);
const options = Array.from({ length: 5 }, (_, i) => ({ id: `o${i}`, at: start.getTime() + i * DAY }));
const now = Date.now();
await setDoc(doc(db, "games", gameId, "sessions", "s1"), cleanSession({ title: "Session 3", options, rsvps: {}, status: "planned", createdAt: now }, now));
const warden = { ...blankNpc(), name: "Warden", rank: 5, side: "enemy" };
await setDoc(doc(db, "games", gameId, "enemies", "warden"), warden);
const group = { ...newGroup("warden", "Warden"), count: 2 };
await setDoc(doc(db, "games", gameId, "library", "enc1"), newEntry("encounter", { name: "The vault", now, by: gmUid, encounter: { groups: [group] } }));
await signOut(auth);
const answers = [
  { o0: "no", o1: "yes", o2: "yes", o3: "maybe", o4: "no" },
  { o0: "yes", o1: "maybe", o2: "yes", o3: "no" },
  { o0: "yes", o1: "no", o2: "maybe", o3: "yes", o4: "maybe" },
];
for (const [i, p] of PLAYERS.entries()) {
  const uid = await account(p);
  await httpsCallable(fns, "joinGame")({ code });
  await setDoc(doc(db, "games", gameId, "characters", uid), blankCharacter(uid, p.name));
  await updateDoc(doc(db, "games", gameId, "sessions", "s1"), { [`rsvps.${uid}`]: answers[i] });
  await signOut(auth);
}
console.log(`game ${gameId}`);

const browser = await chromium.launch();
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true });
await ctx.addInitScript(() => {
  localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library"] }));
  localStorage.setItem("solp-theme", "reception");
});
const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push(e.message));
try {
  await page.goto(`${SITE}/login`);
  await page.fill("input[type=email]", GM.email);
  await page.fill("input[type=password]", GM.password);
  await page.click("button.big-button");
  await page.waitForURL(`${SITE}/`, { timeout: 20_000 });

  // The GM sees the grid, with the best time (Ann ✓, Bo ✓, Cy ?) marked.
  await page.goto(`${SITE}/games/${gameId}`);
  const panel = page.locator(".sessions-panel");
  await panel.locator(".poll-grid").waitFor({ timeout: 20_000 });
  assert.equal(await panel.locator(".poll-grid tbody tr").count(), 3);
  await panel.scrollIntoViewIfNeeded();
  if (SHOTS) await panel.screenshot({ path: `${SHOTS}/poll-grid.png` });
  const best = panel.getByRole("button", { name: /Pick the best/ });
  assert.match(await best.innerText(), new RegExp(new Intl.DateTimeFormat("en-GB", { day: "numeric" }).format(options[2].at)));
  await best.click();
  // Picked: the grid goes, and the calendar file downloads.
  await panel.getByRole("button", { name: /Add to calendar/ }).waitFor({ timeout: 10_000 });
  assert.equal(await panel.locator(".poll-grid").count(), 0);
  const [download] = await Promise.all([page.waitForEvent("download"), panel.getByRole("button", { name: /Add to calendar/ }).click()]);
  assert.equal(download.suggestedFilename(), "Session-3.ics");
  const ics = readFileSync(await download.path(), "utf8");
  assert.match(ics, /BEGIN:VEVENT/);
  assert.ok(ics.includes(`DTSTART:${new Date(options[2].at).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`));
  if (SHOTS) await panel.screenshot({ path: `${SHOTS}/poll-picked.png` });
  console.log("Poll picked the best time and the .ics file downloaded");

  // The encounter editor gives the guide's reason.
  await page.goto(`${SITE}/library/${gameId}?entry=enc1&edit=1`);
  const reason = page.locator(".enc-reason");
  await reason.waitFor({ timeout: 20_000 });
  const text = await reason.innerText();
  assert.match(text, /^Likely \w+: 2 Rank 5 enemies against 3 Rank 9 characters/);
  if (SHOTS) await page.locator(".enc-editor").screenshot({ path: `${SHOTS}/difficulty-reason.png` });
  console.log(`Difficulty: ${text}`);

  assert.deepEqual(errors, [], "no page crashed");
  console.log("Sessions and encounters test passed");
} finally {
  await browser.close();
}
process.exit(0);
