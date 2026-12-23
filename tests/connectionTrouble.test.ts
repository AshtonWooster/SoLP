// The GM's screen noticing players who can't connect (shared/connectionTrouble.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HOST_WEBRTC_OFF, noteConnected, noteMiss, troubled, troubleText, TROUBLE_FORGET_MS, type Trouble } from "../shared/connectionTrouble.ts";

test("one miss is normal; two in a row tell the GM", () => {
  const all = new Map<string, Trouble>();
  noteMiss(all, "u1", "Sam", 0);
  assert.deepEqual(troubled(all, 1000), []);
  noteMiss(all, "u1", "Sam", 20_000);
  assert.deepEqual(troubled(all, 21_000), ["Sam"]);
});

test("connecting clears it", () => {
  const all = new Map<string, Trouble>();
  noteMiss(all, "u1", "Sam", 0);
  noteMiss(all, "u1", "Sam", 1);
  noteConnected(all, "u1");
  assert.deepEqual(troubled(all, 2), []);
  noteMiss(all, "u1", "Sam", 3);
  assert.deepEqual(troubled(all, 4), [], "starts counting again after a connection");
});

test("old misses are forgotten", () => {
  const all = new Map<string, Trouble>();
  noteMiss(all, "u1", "Sam", 0);
  noteMiss(all, "u1", "Sam", TROUBLE_FORGET_MS + 1);
  assert.deepEqual(troubled(all, TROUBLE_FORGET_MS + 2), [], "the first miss was too long ago");
  noteMiss(all, "u2", "Ada", 0);
  noteMiss(all, "u2", "Ada", 1);
  assert.deepEqual(troubled(all, TROUBLE_FORGET_MS + 2), []);
  assert.equal(all.has("u2"), false);
});

test("names A to Z, and the notice reads well for one, two and many", () => {
  const all = new Map<string, Trouble>();
  for (const [uid, name] of [["a", "Sam"], ["b", "Ada"]]) {
    noteMiss(all, uid, name, 0);
    noteMiss(all, uid, name, 1);
  }
  assert.deepEqual(troubled(all, 2), ["Ada", "Sam"]);
  assert.match(troubleText(["Sam"]), /^Sam is having trouble/);
  assert.match(troubleText(["Ada", "Sam"]), /^Ada and Sam are having trouble/);
  assert.match(troubleText(["A", "B", "C"]), /^A, B and C are/);
  assert.match(troubleText(["A", "B", "C", "D"]), /^A, B and 2 others are/);
  assert.match(troubleText(["Sam"]), /VPN/);
  assert.match(HOST_WEBRTC_OFF, /WebRTC turned off/);
});
