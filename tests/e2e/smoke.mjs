// End-to-end smoke test: the whole app on the Firebase emulators, in a real browser. A GM and a player
// sign in, the GM runs the game, and the player's phone and the board connect to the GM's browser
// over WebRTC and play a little. Run with `npm run test:e2e` (scripts/test-e2e.mjs starts everything).
import assert from "node:assert/strict";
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
await httpsCallable(fns, "joinGame")({ code });
await signOut(auth);
console.log(`game ${gameId}, invite ${code}`);

const browser = await chromium.launch();
const errors = [];
async function signedIn(who) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm"] })));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${who.name}: ${e.message}`));
  await page.goto(`${SITE}/login`);
  await page.fill("input[type=email]", who.email);
  await page.fill("input[type=password]", who.password);
  await page.click("button.big-button");
  await page.waitForURL(`${SITE}/`, { timeout: 20_000 });
  return page;
}

try {
  const gm = await signedIn(GM);
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  // The GM screen hosts the table: the starting map's token shows once it's up.
  await gm.waitForSelector("text=Sweeper", { timeout: 30_000 });
  console.log("GM screen is hosting");

  const player = await signedIn(PLAYER);
  await player.goto(`${SITE}/games/${gameId}`);
  await player.waitForSelector("text=Open my table view", { timeout: 20_000 });
  await player.goto(`${SITE}/games/${gameId}/play`);
  // Connected: the waiting card goes away and the phone shows the table.
  await player.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  await player.waitForSelector("text=/Not in combat|Make your character|Create my character/", { timeout: 20_000 });
  console.log("Player's phone connected to the GM's browser");

  const board = await (await player.context()).newPage();
  board.on("pageerror", (e) => errors.push(`board: ${e.message}`));
  await board.goto(`${SITE}/games/${gameId}/board`);
  await board.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  console.log("Board connected");

  // The board draws the table it got from the GM: the starting map's token is on it.
  await board.waitForSelector("text=Sweeper", { timeout: 20_000 });
  assert.deepEqual(errors, [], "no page crashed");
  console.log("Smoke test passed");
} finally {
  await browser.close();
}
process.exit(0);
