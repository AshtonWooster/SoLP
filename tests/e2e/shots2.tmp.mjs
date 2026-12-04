// Temporary: dark-theme screenshots for the beta round 3 PR. Not committed.
import { createRequire } from "node:module";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require("firebase-admin/app").initializeApp({ projectId: "demo-solp" }, "shots");
const adb = require("firebase-admin/firestore").getFirestore(admin);

const OUT = process.env.SHOTS_OUT;
const SITE = "http://localhost:5173";
const run = Date.now().toString(36);
const GM = { email: `gm-${run}@example.com`, password: "password123", name: "Ashton" };
const app = initializeApp({ projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com" });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const fns = getFunctions(app);
connectFunctionsEmulator(fns, "127.0.0.1", 5001);
const cred = await createUserWithEmailAndPassword(auth, GM.email, GM.password);
await updateProfile(cred.user, { displayName: GM.name });
await setDoc(doc(db, "users", cred.user.uid), { displayName: GM.name, email: GM.email });
const { data: made } = await httpsCallable(fns, "createGame")({ name: "The Smoke War" });
await signOut(auth);
const uid = cred.user.uid;
const now = Date.now();
const contents = [{ kind: "npcs", id: "a", name: "Thumb Soldato" }, { kind: "npcs", id: "b", name: "Thumb Capo" }];
const v = { n: 1, at: now, changelog: "First version", summary: "2 characters", size: 1000, state: "public", contents, automated: false };
const listing = {
  title: "Thumb Enforcers of District 23", description: "Two Thumb soldiers and their Capo, with decks ready for a street fight.", tags: ["thumb", "syndicate"], type: "npc",
  creatorUid: uid, creatorName: "Ashton", creatorBadge: "admin", hidden: false, unlisted: false, commentsOff: false, visible: true, listed: true, pending: false,
  version: 1, latest: 1, versions: [v], contents, summary: "2 characters", rankMin: 7, rankMax: 7, automated: false, words: ["thumb", "enforcers", "syndicate"],
  adds: 12, ratingSum: 18, ratingCount: 4, ratingAvg: 4.5, comments: 3, createdAt: now - 86400000, updatedAt: now,
};
await adb.doc("workshop/thumbs").set(listing);
await adb.doc("workshop/streets").set({ ...listing, title: "Backstreet Alley Maps", type: "map", creatorUid: "x1", creatorName: "Mira", creatorBadge: "trusted", words: ["backstreet"], contents: [{ kind: "maps", id: "m", name: "Alley" }], summary: "1 map", adds: 4 });
await adb.doc("workshop/rats").set({ ...listing, title: "Rats of the Backstreets", creatorUid: "x2", creatorName: "Pip", creatorBadge: null, words: ["rats"], adds: 1 });
await adb.doc("publicProfiles/" + uid).set({ name: "Ashton", adds: 12, trusted: false, admin: true, bytes: 0, updatedAt: now });
const c = (by, name, text, extra) => adb.collection("workshop/thumbs/comments").add({ by, name, text, at: now, creator: false, ...extra });
await c("x1", "Mira", "Ran these last night. The Capo's deck is brutal.", { badge: "trusted" });
await c("x3", "Ashton fan", "Could you add a ranged Thumb?", {});
await c(uid, "Ashton", "Thanks! A Thumb gunner is coming in the next version.", { badge: "admin", creator: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
await ctx.addInitScript(() => {
  localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm"] }));
  localStorage.setItem("solp-theme", "library");
});
const page = await ctx.newPage();
await page.goto(`${SITE}/login`);
await page.fill("input[type=email]", GM.email);
await page.fill("input[type=password]", GM.password);
await page.click("button.big-button");
await page.waitForURL(`${SITE}/`, { timeout: 20_000 });
try {
  await page.goto(`${SITE}/workshop`);
  await page.waitForSelector(".creator-badge", { timeout: 20_000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/1-workshop-badges.png` });
  await page.goto(`${SITE}/workshop/thumbs`);
  await page.waitForSelector(".workshop-comments .creator-badge", { timeout: 20_000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/2-listing-admin-badge.png`, fullPage: true });
  await page.goto(`${SITE}/settings`);
  await page.waitForSelector("text=Download my data");
  await page.locator("section[aria-label=Data]").scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  await page.locator("section[aria-label=Data]").screenshot({ path: `${OUT}/3-download-my-data.png` });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("text=Download my data")]);
  console.log("downloaded", dl.suggestedFilename());
  await page.goto(`${SITE}/help/house-rules`);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/4-help-house-rules.png` });
} finally {
  await browser.close();
}
process.exit(0);
