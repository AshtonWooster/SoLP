// End-to-end: Motion layers in the VFX Studio, on the Firebase emulators in a real browser. Each
// movement (shake, bob, sway, throb) keeps the token on its tile instead of jumping half a token
// away, a Motion layer's Duration sets how long it moves for (exactly, even under one loop), it plays
// again on each pass of a looping VFX, and dragging the end of its timeline bar sets the Duration.
// Run with `npm run test:e2e -- tests/e2e/vfxMotion.mjs`. Set SHOTS_DIR for a dark-theme frame strip.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
// SHOTS_ONLY: just the frame strip, no checks (for a "before" picture of an older build).
const CHECK = !process.env.SHOTS_ONLY;
const run = Date.now().toString(36);
const GM = { email: `gm-motion-${run}@example.com`, password: "password123" };

const app = initializeApp({ projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com" });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const fns = getFunctions(app);
connectFunctionsEmulator(fns, "127.0.0.1", 5001);

const cred = await createUserWithEmailAndPassword(auth, GM.email, GM.password);
await setDoc(doc(db, "users", cred.user.uid), { displayName: "Motion GM", email: GM.email });
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Motion ${run}` });
const gameId = made.id;

const motion = (kind, extra = {}) => ({ id: "m", type: "motion", motion: kind, color: "#ffffff", size: 1.5, speed: 1, opacity: 1, ...extra });
const glow = { id: "g", type: "aura", aura: "glow", color: "#ff6a1a", size: 1, speed: 1, opacity: 0.6 };
const vfx = {
  shake: { name: "Shake", play: "loop", statuses: [], layers: [glow, motion("shake")] },
  bob: { name: "Bob", play: "loop", statuses: [], layers: [glow, motion("bob")] },
  sway: { name: "Sway", play: "loop", statuses: [], layers: [glow, motion("sway")] },
  throb: { name: "Throb", play: "loop", statuses: [], layers: [glow, motion("throb")] },
  quick: { name: "Quick shake", play: "loop", statuses: [], layers: [glow, motion("shake", { duration: 0.4 })] },
  long: { name: "Long shake", play: "proc", statuses: [], layers: [motion("shake", { duration: 4 })] },
};
for (const [id, d] of Object.entries(vfx)) await setDoc(doc(db, "games", gameId, "vfx", id), { ...d, updatedAt: 1 });
const saved = async (id) => (await getDoc(doc(db, "games", gameId, "vfx", id))).data();

async function eventually(check, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await check();
    } catch (err) {
      if (Date.now() > end) throw err;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

/** The moving token's centre against the centre of its tile, in px, and its size. */
const offCentre = (page) =>
  page.evaluate(() => {
    const t = document.querySelector(".studio-stage .studio-token[style*='vfx-']");
    if (!t) return null;
    const r = t.getBoundingClientRect();
    const b = t.parentElement.getBoundingClientRect();
    const x = b.left + (parseFloat(t.style.left) / 100) * b.width;
    const y = b.top + (parseFloat(t.style.top) / 100) * b.height;
    return { dx: r.left + r.width / 2 - x, dy: r.top + r.height / 2 - y, size: t.offsetWidth };
  });
/** The token's Motion animation: its timing as the browser plays it. */
const motionAnim = (page) =>
  page.evaluate(() => {
    const t = document.querySelector(".studio-stage .studio-token[style*='vfx-']");
    const a = t?.getAnimations().find((x) => x.animationName?.startsWith("vfx-"));
    if (!a) return null;
    const c = a.effect.getComputedTiming();
    return { name: a.animationName, total: c.activeDuration, state: a.playState };
  });

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const gm = await ctx.newPage();
  gm.on("pageerror", (e) => errors.push(e.message));
  await gm.goto(`${SITE}/login`);
  await gm.fill("input[type=email]", GM.email);
  await gm.fill("input[type=password]", GM.password);
  await gm.click("button.big-button");
  await gm.waitForURL(`${SITE}/`, { timeout: 20_000 });

  const open = async (id) => {
    await gm.goto(`${SITE}/games/${gameId}/vfx?open=${id}`);
    await gm.locator(".studio-stage .studio-token").first().waitFor({ timeout: 20_000 });
  };
  const seek = async (ms) => {
    await gm.locator(".studio-scrub").fill(String(ms));
    await gm.waitForTimeout(120);
  };

  // Every movement stays on its tile: held at points through its loop, the token's centre is never
  // further from the tile's centre than the movement itself (a few % of the token), where before
  // Shake and Bob put it half a token down and to the right.
  const frames = {};
  for (const kind of ["shake", "bob", "sway", "throb"]) {
    await open(kind);
    frames[kind] = [];
    for (const ms of [0, 180, 360, 540, 720]) {
      await seek(ms);
      const o = await offCentre(gm);
      if (CHECK) {
        assert.ok(o, `${kind}: the token moves`);
        const most = o.size * 0.15;
        assert.ok(Math.abs(o.dx) <= most && Math.abs(o.dy) <= most, `${kind} at ${ms} ms is ${o.dx.toFixed(1)}, ${o.dy.toFixed(1)} px off its tile (token ${o.size}px)`);
      }
      if (SHOTS) {
        // A crosshair on the tile's centre, then a picture of the stage around the token.
        const box = await gm.evaluate(() => {
          const t = document.querySelector(".studio-stage .studio-token");
          const b = t.parentElement.getBoundingClientRect();
          const x = b.left + (parseFloat(t.style.left) / 100) * b.width;
          const y = b.top + (parseFloat(t.style.top) / 100) * b.height;
          document.querySelector("#mo-cross")?.remove();
          const c = document.createElement("div");
          c.id = "mo-cross";
          c.style.cssText = `position:fixed;left:${x - 60}px;top:${y - 60}px;width:120px;height:120px;pointer-events:none;z-index:99999;background:linear-gradient(#4de0ff,#4de0ff) center/1px 100% no-repeat,linear-gradient(#4de0ff,#4de0ff) center/100% 1px no-repeat;opacity:.8`;
          document.body.append(c);
          return { x: x - 85, y: y - 85, width: 170, height: 170 };
        });
        const path = join(SHOTS, `frame-${kind}-${ms}.png`);
        await gm.screenshot({ path, clip: box });
        frames[kind].push(path);
        await gm.evaluate(() => document.querySelector("#mo-cross")?.remove());
      }
    }
  }
  console.log("Shake, Bob, Sway and Throb stay centred on the token's tile");

  if (CHECK) {
    // Duration: a 0.4 s shake shakes for 0.4 s, not a whole 0.9 s loop.
    await open("quick");
    await eventually(async () => assert.equal((await motionAnim(gm))?.total, 400));
    // A 4 s one: moves for 4 s (four 1 s shakes), not 3.6 s.
    await open("long");
    await eventually(async () => assert.equal((await motionAnim(gm))?.total, 4000));
    console.log("Duration sets exactly how long the token moves");

    // A looping VFX with a short Motion: after it stops, Play again moves the token again.
    await open("quick");
    await eventually(async () => assert.equal(await motionAnim(gm), null), 6_000);
    await gm.getByRole("button", { name: "Play", exact: true }).click();
    await eventually(async () => assert.equal((await motionAnim(gm))?.state, "running"), 3_000);
    console.log("Play again moves the token again");

    // The Motion track's bar is as long as its Duration, and dragging its end changes the Duration.
    const track = gm.locator(".studio-track", { hasText: "Motion" });
    const bar = track.locator(".studio-bar");
    const lane = await track.locator(".studio-lane").boundingBox();
    const b0 = await bar.boundingBox();
    assert.ok(b0.width < lane.width * 0.4, "a 0.4 s Motion bar doesn't fill the timeline");
    const end = await track.locator(".studio-bar-end").boundingBox();
    await gm.mouse.move(end.x + end.width / 2, end.y + end.height / 2);
    await gm.mouse.down();
    await gm.mouse.move(end.x + end.width / 2 + lane.width * 0.25, end.y + end.height / 2, { steps: 6 });
    await gm.mouse.up();
    await eventually(async () => {
      const d = (await saved("quick")).layers[1];
      assert.ok(d.duration > 0.6, `duration now ${d.duration}`);
      assert.ok(!("length" in d), "Motion keeps no length");
    });
    console.log("Dragging the Motion bar's end sets its Duration");
  }

  if (SHOTS) {
    // The frames side by side: a row per movement.
    const rows = Object.entries(frames)
      .map(([k, list]) => `<div class=r><b>${k}</b>${list.map((p) => `<img src="data:image/png;base64,${readFileSync(p).toString("base64")}">`).join("")}</div>`)
      .join("");
    const strip = await ctx.newPage();
    await strip.setContent(`<style>body{margin:0;background:#0b0908;color:#e9dcc6;font:600 15px system-ui;padding:14px}.r{display:flex;align-items:center;gap:8px;margin:6px 0}b{width:64px;text-transform:capitalize}img{width:150px;height:150px;border:1px solid #3a2f25;border-radius:6px}</style><p style="margin:0 0 8px">${process.env.STRIP_TITLE ?? "Motion layers held at 0, 0.18, 0.36, 0.54 and 0.72 s (cyan: the tile's centre)"}</p>${rows}`);
    await strip.waitForTimeout(500);
    await strip.screenshot({ path: join(SHOTS, process.env.STRIP_NAME ?? "motion-strip.png"), fullPage: true });
  }
  assert.deepEqual(errors, []);
  console.log("vfxMotion passed");
} finally {
  await browser.close();
}
process.exit(0);
