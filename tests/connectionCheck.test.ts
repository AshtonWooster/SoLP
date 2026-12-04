// "Test my connection" (shared/connectionCheck.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeConnection, parseCandidate, verdictText } from "../shared/connectionCheck.ts";

const host = "candidate:1 1 udp 2122260223 192.168.1.20 54400 typ host generation 0";
const srflx = (port: number, rport = 54400) => `candidate:2 1 udp 1686052607 203.0.113.9 ${port} typ srflx raddr 192.168.1.20 rport ${rport} generation 0`;
const relay = "candidate:3 1 udp 41885439 104.30.1.1 61234 typ relay raddr 203.0.113.9 rport 61000 generation 0";

test("candidate lines parse", () => {
  assert.deepEqual(parseCandidate(host), { type: "host", address: "192.168.1.20", port: 54400 });
  assert.deepEqual(parseCandidate(srflx(61000)), { type: "srflx", address: "203.0.113.9", port: 61000, relatedPort: 54400 });
  assert.equal(parseCandidate("a=" + relay)?.type, "relay");
  assert.equal(parseCandidate("nonsense"), undefined);
  assert.equal(parseCandidate("candidate:1 1 udp 1 1.2.3.4 5 typ weird"), undefined);
});

test("a public address with the same port from both STUN servers: direct connections work", () => {
  const r = judgeConnection([host, srflx(61000), srflx(61000)].map((l) => parseCandidate(l)!));
  assert.equal(r.verdict, "direct");
  assert.equal(r.symmetric, false);
  assert.match(verdictText(r).title, /good to play/);
});

test("different public ports for one local port (symmetric NAT): the relay is needed", () => {
  const cands = [host, srflx(61000), srflx(61010)].map((l) => parseCandidate(l)!);
  assert.equal(judgeConnection(cands).verdict, "blocked");
  const withRelay = judgeConnection([...cands, parseCandidate(relay)!]);
  assert.equal(withRelay.verdict, "relay");
  assert.equal(withRelay.symmetric, true);
  assert.match(verdictText(withRelay).title, /through the relay/);
});

test("no public address at all: the relay or nothing", () => {
  assert.equal(judgeConnection([parseCandidate(host)!]).verdict, "blocked");
  assert.equal(judgeConnection([parseCandidate(host)!, parseCandidate(relay)!]).verdict, "relay");
  assert.match(verdictText(judgeConnection([])).text, /another network/);
});
