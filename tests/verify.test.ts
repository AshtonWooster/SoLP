// Email confirmation before uploads and Workshop posts (shared/verify.ts). Run with `npm run test:engine`.
// The storage rules side is in tests/rules.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { emailConfirmed, VERIFY_FOR_WORKSHOP, VERIFY_TO_UPLOAD } from "../shared/verify.ts";

test("only a true email_verified claim counts as confirmed", () => {
  assert.equal(emailConfirmed({ email_verified: true }), true);
  assert.equal(emailConfirmed({ email_verified: false }), false);
  assert.equal(emailConfirmed({ email_verified: "true" }), false);
  assert.equal(emailConfirmed({}), false);
  assert.equal(emailConfirmed(undefined), false);
  assert.equal(emailConfirmed(null), false);
});

test("the messages say what to do", () => {
  for (const m of [VERIFY_TO_UPLOAD, VERIFY_FOR_WORKSHOP]) {
    assert.match(m, /Confirm your email/);
    assert.match(m, /Account settings/);
  }
});

test("every upload in the app checks first, and every upload folder's rules need it", () => {
  const files = [
    "src/components/ImageUpload.tsx",
    "src/components/library/LibraryParts.tsx",
    "src/components/sessions/Sessions.tsx",
    "src/components/workshop/PublishForm.tsx",
    "src/screens/Packages.tsx",
  ];
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    assert.ok(!/\buploadBytes\(/.test(src), `${f} uploads without checking the email (use uploadFile from src/verify.ts)`);
  }
  const rules = readFileSync("storage.rules", "utf8");
  const writes = rules.match(/allow (?:write|create, update): if[^;]*;/g) ?? [];
  const uploads = writes.filter((w) => !/if false;/.test(w));
  assert.ok(uploads.length >= 6);
  for (const w of uploads) assert.match(w, /verified\(\)/, w);
});

test("the Workshop functions that post check it", () => {
  const src = readFileSync("functions/src/index.ts", "utf8");
  for (const fn of ["publishListing", "updateListing", "rateListing", "commentOnListing"]) {
    const line = src.split("\n").find((l) => l.startsWith(`export const ${fn} =`));
    assert.ok(line, fn);
    assert.match(line!, /confirmedCaller\(req\)/, fn);
  }
});
