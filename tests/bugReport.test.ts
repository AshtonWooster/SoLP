// "Report a problem" (shared/bugReport.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ISSUES_URL, MAX_ERRORS, recordError, redact, reportBody, reportUrl } from "../shared/bugReport.ts";

test("links and email addresses never go in a report", () => {
  const out = redact("Failed to load https://firebasestorage.googleapis.com/v0/b/x/o/a.png?alt=media&token=SECRET for ashton@example.com");
  assert.ok(!out.includes("SECRET"));
  assert.ok(!out.includes("ashton@example.com"));
  assert.match(out, /\[link\].*\[email\]/);
});

test("the tab keeps its last few errors, without repeats in a row", () => {
  let list = recordError([], new Error("boom"), 1);
  list = recordError(list, new Error("boom"), 2);
  assert.equal(list.length, 1);
  for (let i = 0; i < 20; i++) list = recordError(list, { message: `e${i}` }, i);
  assert.equal(list.length, MAX_ERRORS);
  assert.equal(list[list.length - 1].message, "e19");
  assert.equal(recordError([], { message: undefined }, 1)[0].message, "Unknown error");
});

test("the issue is filled in and stays under GitHub's link limit", () => {
  const errors = Array.from({ length: MAX_ERRORS }, (_, i) => ({ at: i, message: "x".repeat(480), where: "y".repeat(400) }));
  const d = { version: "abc123", page: "/games/g1/play?open=secret", browser: "Test browser", errors };
  const body = reportBody(d);
  assert.match(body, /Build: abc123/);
  assert.match(body, /Page: \/games\/g1\/play$/m);
  assert.ok(!body.includes("open=secret"));
  const url = reportUrl(d);
  assert.ok(url.startsWith(`${ISSUES_URL}?labels=bug&title=`));
  assert.ok(url.length <= 7000);
  assert.match(reportBody({ ...d, errors: [] }), /None this visit/);
});
