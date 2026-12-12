// The standalone Map editor: edits maps without opening the live game. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { applyAction, newTable, type Actor } from "../shared/engine.ts";
import { editorGate, hasChanges, liveGameStarted, savedParts, tableChanges, upgradeTable } from "../shared/mapEditor.ts";
import type { TableAction, TableState } from "../shared/types.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const act = (t: TableState, a: TableAction) => applyAction(t, a, gm, { loadout: () => undefined });

test("the Map editor page doesn't host or join the live game", () => {
  const page = read("src/screens/MapsPage.tsx");
  assert.doesNotMatch(page, /net\/hooks|net\/host|net\/client|net\/rtc|net\/takeover/, "no WebRTC, hosting or takeover");
  assert.match(page, /useMapEditorTable/);
  assert.match(page, /<GameShell gameId=/, "the top bar (in the game shell) stays");
  const editor = read("src/net/mapEditor.ts") + read("src/net/useMapEditor.ts");
  const imports = editor.split("\n").filter((l) => l.startsWith("import")).join("\n");
  assert.doesNotMatch(imports, /rtc\.ts|host\.ts|client\.ts|hooks\.ts|takeover\.ts/);
  assert.doesNotMatch(editor, /RTCPeerConnection/);
  // Reads only the session document (to step aside for a GM screen) and the table: no characters, items, effects or signals.
  assert.doesNotMatch(editor, /"characters"|"items"|"effects"|"signals"|"inbox"/);
  assert.doesNotMatch(editor, /setDoc\(this\.sessionRef/, "it never announces itself as a host, so phones and the board don't try to connect");
});

test("no GM screen running: edit straight away; one may be running: ask first", () => {
  assert.deepEqual(editorGate(undefined), { status: "edit" });
  assert.deepEqual(editorGate({ sessionId: "s1", hostUid: "gm", startedAt: 123 }), { status: "ask", since: 123 });
  assert.equal(liveGameStarted(undefined), false);
  assert.equal(liveGameStarted({ sessionId: "s2", hostUid: "gm", startedAt: 1 }), true);
});

test("a map edit saves only the parts of the table it changed", () => {
  const stored = newTable();
  stored.log = [{ id: "l1", at: 1, text: "Round 1" } as never];
  const table = upgradeTable(structuredClone(stored));
  let last = savedParts(stored);
  assert.equal(hasChanges(tableChanges(table, last)), false, "loading and upgrading a saved table writes nothing");

  act(table, { type: "createMap", name: "Backstreets", width: 8, height: 6 });
  let c = tableChanges(table, last);
  assert.ok("maps" in c.set);
  assert.ok(!("tokens" in c.set) && !("map" in c.set), "parts the edit didn't touch aren't written back");
  assert.deepEqual(c.removed, []);
  last = c.next;
  assert.equal(hasChanges(tableChanges(table, last)), false, "nothing new after a save");

  act(table, { type: "createMapFolder", name: "Act 1" });
  c = tableChanges(table, last);
  assert.deepEqual(Object.keys(c.set), ["mapFolders"]);
  last = c.next;

  delete table.mapFolders;
  c = tableChanges(table, last);
  assert.deepEqual(c.removed, ["mapFolders"], "a removed part is deleted, not left behind");
});

test("a game whose table was never saved still opens in the editor", () => {
  const t = upgradeTable(newTable());
  assert.ok(t.map.id);
  assert.ok(t.tokens && Array.isArray(t.log));
});

test("a GM screen stops, after saving, when the Map editor closes its table", () => {
  const host = read("src/net/host.ts");
  assert.match(host, /else if \(!s\) \{[\s\S]*?this\.flush\(\)\.finally\([\s\S]*?status: "closed"/);
  assert.match(read("src/screens/Gm.tsx"), /link === "host" && snapshot\.status === "closed"/);
  assert.match(host, /import \{ upgradeTable \} from "..\/..\/shared\/mapEditor.ts"/, "the GM screen and the editor upgrade old tables the same way");
});
