// The top bar's Library and its switcher between games (shared/libraryHub.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { libraryGames, pickLibrary } from "../shared/libraryHub.ts";
import type { GameDoc } from "../shared/types.ts";

const g = (name: string, gmId: string, memberIds: string[], createdAt: number) => ({ name, gmId, memberIds, members: {}, createdAt }) as unknown as GameDoc;

test("the switcher lists your games: the ones you run first, newest first", () => {
  const rows = libraryGames(
    [
      { id: "a", data: g("Old player game", "x", ["me", "x"], 1) },
      { id: "b", data: g("My old game", "me", ["me"], 2) },
      { id: "c", data: g("New player game", "x", ["me", "x"], 3) },
      { id: "d", data: g("My new game", "me", ["me"], 4) },
      { id: "e", data: g("Not mine", "x", ["x"], 5) },
    ],
    "me",
  );
  assert.deepEqual(rows.map((r) => r.id), ["d", "b", "c", "a"]);
  assert.equal(rows[0].role, "gm");
  assert.equal(rows[2].role, "player");
});

test("a game with no name still shows", () => {
  assert.equal(libraryGames([{ id: "a", data: g("", "me", ["me"], 1) }], "me")[0].name, "Untitled game");
});

test("the top bar opens the last library without reading the game list", () => {
  assert.equal(pickLibrary(undefined, "a"), "a");
});

test("a last library you're no longer in isn't opened once the list is known", () => {
  const games = libraryGames([{ id: "b", data: g("B", "me", ["me"], 1) }, { id: "c", data: g("C", "me", ["me"], 2) }], "me");
  assert.equal(pickLibrary(games, "gone"), undefined);
  assert.equal(pickLibrary(games, "b"), "b");
});

test("with one game and no last library it opens that one; with several you pick", () => {
  const one = libraryGames([{ id: "b", data: g("B", "me", ["me"], 1) }], "me");
  assert.equal(pickLibrary(one, null), "b");
  const two = libraryGames([{ id: "b", data: g("B", "me", ["me"], 1) }, { id: "c", data: g("C", "x", ["me"], 2) }], "me");
  assert.equal(pickLibrary(two, null), undefined);
  assert.equal(pickLibrary([], null), undefined);
});
