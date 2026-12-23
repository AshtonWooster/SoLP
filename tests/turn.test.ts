// TURN relay credentials from Cloudflare (shared/turn.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanIceServers, cloudflareIceUrl, gatherDone, GATHER_MS, hasRelayServer, RELAY_GATHER_MS, savedTurnFresh, secretIsSet, TURN_REFRESH_EARLY_MS, TURN_TTL_S } from "../shared/turn.ts";
import { turnServers } from "../functions/src/turn.ts";

const CLOUDFLARE_ANSWER = {
  iceServers: [
    { urls: ["stun:stun.cloudflare.com:3478", "stun:stun.cloudflare.com:53"] },
    {
      urls: [
        "turn:turn.cloudflare.com:3478?transport=udp",
        "turn:turn.cloudflare.com:53?transport=udp",
        "turn:turn.cloudflare.com:3478?transport=tcp",
        "turns:turn.cloudflare.com:5349?transport=tcp",
        "turn:turn.cloudflare.com:80?transport=tcp",
        "turns:turn.cloudflare.com:443?transport=tcp",
      ],
      username: "user",
      credential: "secret",
    },
  ],
};

test("Cloudflare's servers are kept, without the port 53 ones browsers refuse", () => {
  const got = cleanIceServers(CLOUDFLARE_ANSWER);
  assert.equal(got.length, 2);
  assert.deepEqual(got[0], { urls: ["stun:stun.cloudflare.com:3478"] });
  assert.equal(got[1].username, "user");
  assert.equal(got[1].credential, "secret");
  assert.ok(got[1].urls.every((u) => !/:53\b/.test(u)), got[1].urls.join(" "));
  assert.equal(got[1].urls.length, 5);
});

test("odd answers clean to something safe", () => {
  assert.deepEqual(cleanIceServers(null), []);
  assert.deepEqual(cleanIceServers({}), []);
  assert.deepEqual(cleanIceServers({ iceServers: "turn:x" }), []);
  // An older endpoint answered with one object, not a list.
  assert.deepEqual(cleanIceServers({ iceServers: { urls: "turn:a.example:3478", username: "u", credential: "c" } }), [{ urls: ["turn:a.example:3478"], username: "u", credential: "c" }]);
  assert.deepEqual(cleanIceServers({ result: { iceServers: [{ urls: ["stun:a.example:3478"] }] } }), [{ urls: ["stun:a.example:3478"] }]);
  // Only stun:, turn: and turns: links, and only strings.
  assert.deepEqual(cleanIceServers({ iceServers: [{ urls: ["https://evil.example", 7, "turn:ok.example:443"], username: 5 }] }), [{ urls: ["turn:ok.example:443"] }]);
});

test("unset secrets mean no relay", () => {
  assert.equal(secretIsSet(undefined), false);
  assert.equal(secretIsSet(""), false);
  assert.equal(secretIsSet("  "), false);
  assert.equal(secretIsSet("none"), false);
  assert.equal(secretIsSet("NONE"), false);
  assert.equal(secretIsSet("abc123"), true);
});

test("a saved reply is used until shortly before it runs out", () => {
  const at = 1_000_000;
  const saved = { reply: { iceServers: [], ttl: TURN_TTL_S }, at };
  assert.equal(savedTurnFresh(saved, at), true);
  assert.equal(savedTurnFresh(saved, at + TURN_TTL_S * 1000 - TURN_REFRESH_EARLY_MS - 1), true);
  assert.equal(savedTurnFresh(saved, at + TURN_TTL_S * 1000 - TURN_REFRESH_EARLY_MS), false);
  assert.equal(savedTurnFresh(undefined, at), false);
  assert.equal(savedTurnFresh({ reply: { iceServers: [], ttl: 0 }, at }, at), false);
  assert.equal(savedTurnFresh(saved, at - 1), false, "a clock that went backwards asks again");
});

test("the function asks Cloudflare once, with the key, and counts the turn", async () => {
  const real = globalThis.fetch;
  const calls: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(CLOUDFLARE_ANSWER), { status: 201 });
  }) as typeof fetch;
  try {
    let turns = 0;
    const reply = await turnServers("key id", "tok", async () => void turns++);
    assert.equal(turns, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, cloudflareIceUrl("key id"));
    assert.ok(calls[0].url.includes("key%20id"));
    assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer tok");
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { ttl: TURN_TTL_S });
    assert.equal(reply.ttl, TURN_TTL_S);
    assert.equal(reply.iceServers.length, 2);
  } finally {
    globalThis.fetch = real;
  }
});

test("with no relay set up, the function answers at once without calling anyone", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async () => assert.fail("no call expected")) as typeof fetch;
  try {
    let turns = 0;
    const reply = await turnServers("none", "none", async () => void turns++);
    assert.deepEqual(reply.iceServers, []);
    assert.ok(reply.ttl > 0);
    assert.equal(turns, 0, "no rate-limit write when there's no relay");
  } finally {
    globalThis.fetch = real;
  }
});

test("a refused key is an error the device can shrug off", async () => {
  const real = globalThis.fetch;
  const log = console.error;
  console.error = () => {};
  globalThis.fetch = (async () => new Response("bad token", { status: 401 })) as typeof fetch;
  try {
    await assert.rejects(turnServers("k", "t", async () => {}), /relay/);
  } finally {
    globalThis.fetch = real;
    console.error = log;
  }
});

test("gathering addresses: waits a little longer for the relay's when there is one", () => {
  const at = (elapsedMs: number, o: { relayExpected: boolean; sawRelay: boolean; complete?: boolean }) => gatherDone({ elapsedMs, complete: false, ...o });
  // Done as soon as the browser has every address.
  assert.equal(at(100, { relayExpected: true, sawRelay: false, complete: true }), true);
  // Before the usual wait is up, keep going.
  assert.equal(at(GATHER_MS - 1, { relayExpected: false, sawRelay: false }), false);
  // No relay set up: the usual wait, as before.
  assert.equal(at(GATHER_MS, { relayExpected: false, sawRelay: false }), true);
  // A relay set up and its address in: the usual wait.
  assert.equal(at(GATHER_MS, { relayExpected: true, sawRelay: true }), true);
  // A relay set up but its address not in yet: wait for it, up to the longer limit.
  assert.equal(at(GATHER_MS + 3000, { relayExpected: true, sawRelay: false }), false);
  assert.equal(at(RELAY_GATHER_MS, { relayExpected: true, sawRelay: false }), true);
});

test("a list of ICE servers has a relay only with a turn: or turns: URL", () => {
  assert.equal(hasRelayServer([{ urls: ["stun:stun.l.google.com:19302"] }]), false);
  assert.equal(hasRelayServer([{ urls: "stun:a" }, { urls: ["turns:turn.cloudflare.com:443?transport=tcp"] }]), true);
  assert.equal(hasRelayServer([{ urls: "turn:turn.example.com:3478" }]), true);
  assert.equal(hasRelayServer([]), false);
});
