// The front page's order and the Campaign library's way back to its game. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the front page shows your games above the Library, Workshop and Help doors", () => {
  const home = read("../src/screens/Home.tsx");
  const games = home.indexOf('className="home-games"');
  const doors = home.indexOf('className="home-doors"');
  assert.ok(games > 0 && doors > 0, "both sections are on the page");
  assert.ok(games < doors, "games come first");
});

test("the Campaign library links back to its game", () => {
  const library = read("../src/screens/Library.tsx");
  const header = library.slice(library.indexOf("function Header("), library.indexOf("function GmLibrary("));
  assert.match(header, /<Link to=\{`\/games\/\$\{gameId\}`\} className="lib-back"/);
  assert.match(header, /Back to \$\{game\.name \|\| "the game"\}/);
});

test("every game you're in shows on the front page: hiding games is gone", () => {
  const home = read("../src/screens/Home.tsx");
  const membership = read("../src/components/GameMembership.tsx");
  assert.doesNotMatch(home, /hiddenGames|Show hidden games/);
  assert.doesNotMatch(membership, /hiddenGames|Hide from my games/);
});
