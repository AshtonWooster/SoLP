// Shared party notes: "Players can add and edit shared notes" (shared/library.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { editedLabel, newEntry, partyCanEdit, partyOwns } from "../shared/library.ts";
import { halfFromCard, publicCard } from "../shared/people.ts";
import { type GameDoc, playersCanEditLibrary } from "../shared/types.ts";

test("Players can add and edit shared notes is off by default, and needs the library open to players", () => {
  assert.equal(playersCanEditLibrary(undefined), false);
  assert.equal(playersCanEditLibrary({ settings: {} } as GameDoc), false);
  assert.equal(playersCanEditLibrary({ settings: { playersEditLibrary: true } } as GameDoc), false, "the library is closed to players");
  assert.equal(playersCanEditLibrary({ settings: { playersEditLibrary: true, playersReadLibrary: true } } as GameDoc), true);
  assert.equal(playersCanEditLibrary({ settings: { playersReadLibrary: true } } as GameDoc), false);
});

test("a player's new note is shared with everyone and signed as theirs; folders never are", () => {
  const note = newEntry("doc", { now: 5, by: "ann", visibility: "all", name: "Untitled note" });
  assert.equal(note.visibility, "all");
  assert.equal(note.createdBy, "ann");
  assert.equal(note.editedBy, "ann");
  assert.equal(newEntry("folder", { now: 5, visibility: "all" }).visibility, "gm", "folders stay the GM's");
  assert.equal(newEntry("doc", { now: 5 }).visibility, "gm", "the GM's entries start private");
});

test("the party edits documents, people and factions shared with everyone; cards and deleting only on their own", () => {
  const shared = (kind: "doc" | "person" | "faction" | "image" | "folder", createdBy?: string) => ({ kind, visibility: "all" as const, createdBy });
  assert.equal(partyCanEdit(shared("doc")), true);
  assert.equal(partyCanEdit(shared("person")), true);
  assert.equal(partyCanEdit(shared("faction")), true);
  assert.equal(partyCanEdit(shared("image")), false, "uploads stay as they are");
  assert.equal(partyCanEdit({ kind: "doc", visibility: "some" }), false, "only what the whole party shares");
  assert.equal(partyCanEdit({ kind: "doc", visibility: "gm" }), false);
  assert.equal(partyOwns(shared("person", "ann"), "ann"), true);
  assert.equal(partyOwns(shared("person", "ann"), "ben"), false);
  assert.equal(partyOwns(shared("person"), "ann"), false, "the GM's own people");
  assert.equal(partyOwns(shared("person", "ann"), ""), false);
});

test("who added and last edited an entry", () => {
  const names = { gm: "Ashton", ann: "Ann", ben: "Ben" };
  assert.equal(editedLabel({ createdBy: "ann", editedBy: "ann" }, names), "Added by Ann");
  assert.equal(editedLabel({ createdBy: "ann", editedBy: "ben" }, names), "Added by Ann · last edited by Ben");
  assert.equal(editedLabel({ editedBy: "gm" }, names), "Last edited by Ashton", "entries made before signing");
  assert.equal(editedLabel({ createdBy: "gone" }, names), "Added by someone who left");
  assert.equal(editedLabel({}, names), "");
});

test("a person a player wrote keeps every part shown when the GM first opens them", () => {
  const card = { role: "Fixer", faction: "hana", location: "District 12", met: "Session 3", portrait: "https://x/p.png" };
  const half = halfFromCard(card);
  assert.deepEqual(publicCard(half.profile, half.reveal), card, "the GM's first save leaves the party's card as it was");
  assert.equal(half.notes, "");
});
