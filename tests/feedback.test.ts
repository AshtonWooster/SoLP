import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { THEMES } from "../shared/account.ts";
import { sortShift, sortTarget } from "../src/components/drag.ts";
import { connectionToast } from "../src/components/feedback/connectionToast.ts";
import { currentToasts, dismissToast, toast } from "../src/components/feedback/toastStore.ts";

test("connection toasts only for drops and returns after being at the table", () => {
  assert.equal(connectionToast("connecting", "connecting"), null);
  assert.equal(connectionToast("connected", "unreachable")?.kind, "bad");
  assert.equal(connectionToast("unreachable", "connected")?.kind, "ok");
  assert.equal(connectionToast("connected", "waiting")?.kind, "info");
  assert.equal(connectionToast("connected", "closed")?.kind, "bad");
  // Waiting for the GM and retrying aren't worth a toast: the waiting card says so.
  assert.equal(connectionToast("waiting", "connecting"), null);
  assert.equal(connectionToast("unreachable", "waiting"), null);
});

test("toasts don't stack duplicates and keep at most three", () => {
  for (const t of [...currentToasts()]) dismissToast(t.id);
  toast("Back at the table.", "ok");
  toast("Back at the table.", "ok");
  assert.equal(currentToasts().length, 1);
  for (const t of ["a", "b", "c", "d"]) toast(t);
  assert.deepEqual(currentToasts().map((t) => t.text), ["b", "c", "d"]);
  for (const t of [...currentToasts()]) dismissToast(t.id);
  assert.equal(currentToasts().length, 0);
});

test("every dark theme draws its own loader, and screens use the shared loader", () => {
  const themes = readFileSync(new URL("../src/themes.css", import.meta.url), "utf8");
  for (const t of THEMES.filter((t) => t !== "daylight")) assert.match(themes, new RegExp(`data-theme="${t}"\\]\\) \\.loader i`), t);
  const main = readFileSync(new URL("../src/main.tsx", import.meta.url), "utf8");
  assert.match(main, /<PageLoader \/>/);
  assert.match(main, /<Toaster \/>/);
});

test("drag to reorder: where a row lands and how the others make room", () => {
  const mids = [10, 30, 50, 70];
  assert.equal(sortTarget(mids, 0, 12), 0);
  assert.equal(sortTarget(mids, 0, 55), 2);
  assert.equal(sortTarget(mids, 3, 25), 1);
  assert.equal(sortTarget(mids, 1, 200), 3);
  // Row 0 dragged to 2: rows 1 and 2 move up one slot, row 3 stays.
  assert.deepEqual([0, 1, 2, 3].map((i) => sortShift(i, 0, 2)), [0, -1, -1, 0]);
  // Row 3 dragged to 1: rows 1 and 2 move down.
  assert.deepEqual([0, 1, 2, 3].map((i) => sortShift(i, 3, 1)), [0, 1, 1, 0]);
});
