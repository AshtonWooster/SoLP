// Backing off when the GM's screen can't be reached (shared/reconnect.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FIRST_RETRY_MS, MAX_RETRY_MS, relayOnlyTry, retryDelayMs, retryMessage, WEBRTC_OFF_MESSAGE } from "../shared/reconnect.ts";

test("each failed try waits twice as long, up to five minutes", () => {
  assert.equal(retryDelayMs(1), FIRST_RETRY_MS);
  assert.equal(retryDelayMs(2), 6000);
  assert.equal(retryDelayMs(3), 12_000);
  assert.equal(retryDelayMs(7), 192_000);
  assert.equal(retryDelayMs(8), MAX_RETRY_MS);
  assert.equal(retryDelayMs(1000), MAX_RETRY_MS);
  assert.equal(retryDelayMs(0), FIRST_RETRY_MS, "nonsense counts as the first failure");
  assert.equal(retryDelayMs(Number.NaN), FIRST_RETRY_MS);
});

test("a device left open all night tries about a hundred times, not 1,600", () => {
  // Each try is a connection request (a write and a delete): 15 s waiting for an answer, then the back-off.
  let t = 0;
  let tries = 0;
  for (let failures = 1; t < 8 * 3600_000; failures++) {
    t += 15_000 + retryDelayMs(failures);
    tries++;
  }
  assert.ok(tries < 110, `${tries} tries`);
});

test("the message says when it will try next once the wait is long", () => {
  assert.match(retryMessage(3000), /Retrying/);
  assert.match(retryMessage(60_000), /1 minute,/);
  assert.match(retryMessage(MAX_RETRY_MS), /5 minutes/);
});

test("every second try in a row goes through the relay only, when there is one", () => {
  assert.equal(relayOnlyTry(0, true), false);
  assert.equal(relayOnlyTry(1, true), true);
  assert.equal(relayOnlyTry(2, true), false);
  assert.equal(relayOnlyTry(3, true), true);
  // No relay: always try every path.
  assert.equal(relayOnlyTry(1, false), false);
  assert.equal(relayOnlyTry(Number.NaN, true), false);
});

test("WebRTC turned off: the device says why instead of retrying", () => {
  assert.match(WEBRTC_OFF_MESSAGE, /WebRTC is turned off/);
});
