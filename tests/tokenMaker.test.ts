// The token maker's frames. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { IMAGE_PRESETS } from "../src/imageSize.ts";
import { frameById, frameGeometry, markAngles, ringColor, TOKEN_FRAMES, TOKEN_SIZE } from "../shared/tokenMaker.ts";
import { THEMES } from "../shared/account.ts";

test("every theme has a frame, plus a plain ring", () => {
  for (const t of THEMES) assert.ok(TOKEN_FRAMES.some((f) => f.id === t), `a ${t} frame`);
  assert.equal(TOKEN_FRAMES[0].id, "ring");
  assert.equal(frameById("nope").id, "ring");
});

test("a token is stored no bigger than a portrait", () => {
  assert.ok(TOKEN_SIZE <= IMAGE_PRESETS.portrait.width && TOKEN_SIZE <= IMAGE_PRESETS.portrait.height);
});

test("the picture, inner line and ring nest inside the token", () => {
  for (const f of TOKEN_FRAMES) {
    const k = frameGeometry(f, 512);
    assert.ok(k.ringRadius + k.ringWidth / 2 < 256, `${f.id} ring inside the edge`);
    assert.ok(k.pictureRadius <= k.ringRadius, `${f.id} picture under the ring`);
    assert.ok(k.innerRadius < k.ringRadius && k.innerRadius > 0);
  }
});

test("marks are spread evenly round the ring", () => {
  assert.equal(markAngles(undefined).length, 0);
  assert.equal(markAngles("notches").length, 4);
  assert.equal(markAngles("ticks").length, 24);
  const a = markAngles("notches");
  assert.ok(Math.abs(a[0] + Math.PI / 2) < 1e-9, "the first is at the top");
});

test("only the plain ring takes the GM's colour, and only a real colour", () => {
  const ring = frameById("ring");
  assert.equal(ringColor(ring, "#123456"), "#123456");
  assert.equal(ringColor(ring, "red"), ring.color);
  assert.equal(ringColor(frameById("limbus"), "#123456"), frameById("limbus").color);
});
