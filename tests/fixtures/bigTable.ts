// A large table for the size and speed checks (tests/largeTable.test.ts, tests/e2e/largeTable.mjs).
import { newTable, seatPlayer } from "../../shared/engine.ts";
import { blankNpc, normalizeNpc } from "../../shared/ruleset.ts";
import type { MapItem, SavedMap, TableState, Token } from "../../shared/types.ts";
/** A big campaign: 8 players, 16 enemies with decks, a 60×60 map with 100 assets and fog, 12 saved maps, a full log. */
export function bigTable(): TableState {
  const t = newTable();
  t.map = {
    ...t.map,
    width: 60,
    height: 60,
    background: "https://firebasestorage.googleapis.com/v0/b/x/o/games%2Fg%2Fmaps%2Fbg.png?alt=media&token=" + "a".repeat(36),
  };
  const url = (i: number) =>
    `https://firebasestorage.googleapis.com/v0/b/solp.firebasestorage.app/o/games%2Fgame123%2Fassets%2Fasset${i}.png?alt=media&token=${"b".repeat(36)}`;
  t.map.items = Array.from(
    { length: 100 },
    (_, i): MapItem => ({
      id: "i" + i,
      kind: i % 5 ? "image" : "pin",
      x: i % 60,
      y: Math.floor(i / 2),
      w: 2,
      h: 2,
      url: i % 5 ? url(i) : undefined,
      name: "Asset " + i,
      note: i % 5 ? undefined : "A note about this place ".repeat(5),
      hidden: i % 7 === 0,
    }),
  );
  t.map.fog = {
    rects: Array.from({ length: 150 }, (_, i) => ({
      x: i % 60,
      y: Math.floor(i / 3),
      w: 3,
      h: 2,
    })),
  };
  for (let p = 0; p < 8; p++)
    seatPlayer(
      t,
      { uid: "p" + p, role: "player", displayName: "P" + p },
      {
        name: "Player " + p,
        max: { maxHp: 80, maxStagger: 22, maxSanity: 16, maxLight: 3 },
        justice: 2,
        portrait: url(900 + p),
      },
    );
  const npc = normalizeNpc({ ...blankNpc(), name: "Thug" });
  for (let e = 0; e < 16; e++) {
    const id = "e" + e;
    t.tokens[id] = {
      id,
      name: "Thug " + e,
      side: "enemy",
      x: e,
      y: 30,
      color: "#d9534f",
      resources: Object.values(t.tokens)[0].resources,
      pages: npc.pages,
      deck: npc.deck,
      portrait: url(800 + e),
      effects: [],
    } as Token;
  }
  t.maps = Object.fromEntries(
    Array.from({ length: 12 }, (_, m): [string, SavedMap] => [
      "m" + m,
      {
        ...structuredClone(t.map),
        id: "m" + m,
        name: "Map " + m,
        tokens: Object.fromEntries(Object.entries(t.tokens).filter(([k]) => k.startsWith("e"))),
        positions: {},
      },
    ]),
  );
  t.log = Array.from({ length: 150 }, (_, i) => `Round ${i}: Thug ${i % 16} clashed with Player ${i % 8} and won 7 to 4, dealing 9 damage.`);
  return t;
}
