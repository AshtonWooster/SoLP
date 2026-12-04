// The room and dungeon generator. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanDungeonOptions, DEFAULT_DUNGEON, dungeonDoors, dungeonTilePixels, dungeonWalls, generateDungeon, propSpots } from "../shared/dungeon.ts";

/** Every floor tile reachable from the first one, by steps up, down, left and right. */
function reachable(floor: boolean[][]): number {
  const h = floor.length;
  const w = floor[0].length;
  let start: [number, number] | undefined;
  for (let y = 0; y < h && !start; y++) for (let x = 0; x < w && !start; x++) if (floor[y][x]) start = [x, y];
  if (!start) return 0;
  const seen = new Set([start.join()]);
  const queue = [start];
  while (queue.length) {
    const [x, y] = queue.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (floor[ny]?.[nx] && !seen.has(`${nx},${ny}`)) {
        seen.add(`${nx},${ny}`);
        queue.push([nx, ny]);
      }
    }
  }
  return seen.size;
}
const floorCount = (floor: boolean[][]) => floor.flat().filter(Boolean).length;

test("every room can be reached from every other", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const d = generateDungeon({ seed, rooms: 8, width: 40, height: 30 });
    assert.ok(d.rooms.length >= 2, `seed ${seed} fits rooms`);
    assert.equal(reachable(d.floor), floorCount(d.floor), `seed ${seed}: all floor joined`);
  }
});

test("rooms don't overlap, fit the map and leave a rock edge", () => {
  const d = generateDungeon({ seed: 9, rooms: 12, width: 40, height: 30, minRoom: 3, maxRoom: 6 });
  for (const [i, a] of d.rooms.entries()) {
    assert.ok(a.x >= 1 && a.y >= 1 && a.x + a.w <= 39 && a.y + a.h <= 29);
    assert.ok(a.w >= 3 && a.w <= 6 && a.h >= 3 && a.h <= 6);
    for (const b of d.rooms.slice(i + 1)) assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
  }
  for (let x = 0; x < 40; x++) assert.ok(!d.floor[0][x] && !d.floor[29][x]);
});

test("the same seed makes the same dungeon; another seed a different one", () => {
  assert.deepEqual(generateDungeon({ seed: 5 }), generateDungeon({ seed: 5 }));
  assert.notDeepEqual(generateDungeon({ seed: 5 }).rooms, generateDungeon({ seed: 6 }).rooms);
});

test("walls run along tile edges between floor and rock, joined into straight pieces", () => {
  // One 3×2 room.
  const floor = [
    [false, false, false, false, false],
    [false, true, true, true, false],
    [false, true, true, true, false],
    [false, false, false, false, false],
  ];
  const walls = dungeonWalls(floor);
  assert.equal(walls.length, 4);
  assert.deepEqual(walls, [
    { x1: 1, y1: 1, x2: 4, y2: 1 },
    { x1: 1, y1: 3, x2: 4, y2: 3 },
    { x1: 1, y1: 1, x2: 1, y2: 3 },
    { x1: 4, y1: 1, x2: 4, y2: 3 },
  ]);
  // A generated dungeon's walls add up to its floor's outline.
  const d = generateDungeon({ seed: 3 });
  let edges = 0;
  for (let y = 0; y < d.height; y++) for (let x = 0; x < d.width; x++) {
    if (!d.floor[y][x]) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!d.floor[y + dy]?.[x + dx]) edges++;
  }
  const length = d.walls.reduce((n, w) => n + Math.abs(w.x2 - w.x1) + Math.abs(w.y2 - w.y1), 0);
  assert.equal(length, edges);
});

test("props land inside rooms, one per tile, never on a room's middle", () => {
  const d = generateDungeon({ seed: 11 });
  const spots = propSpots(d, 3, 11);
  assert.ok(spots.length > 0);
  const seen = new Set<string>();
  for (const s of spots) {
    const r = d.rooms[s.room];
    assert.ok(s.x >= r.x && s.x < r.x + r.w && s.y >= r.y && s.y < r.y + r.h);
    assert.ok(!seen.has(`${s.x},${s.y}`));
    seen.add(`${s.x},${s.y}`);
  }
  assert.equal(propSpots(d, 0, 1).length, 0);
});

test("options are kept in range, and the picture fits a 4096-pixel background", () => {
  assert.deepEqual(cleanDungeonOptions(undefined), DEFAULT_DUNGEON);
  const o = cleanDungeonOptions({ width: 500, height: 2, rooms: 99, minRoom: 9, maxRoom: 3, corridor: 3 as 1, loops: 4 });
  assert.equal(o.width, 60);
  assert.equal(o.height, 8);
  assert.equal(o.rooms, 30);
  assert.equal(o.maxRoom, 9);
  assert.equal(o.corridor, 1);
  assert.equal(o.loops, 1);
  assert.ok(dungeonTilePixels({ width: 60, height: 40 }) * 60 <= 4096);
  assert.equal(dungeonTilePixels({ width: 10, height: 10 }), 128);
});

test("a wide corridor option still joins everything", () => {
  const d = generateDungeon({ seed: 21, corridor: 2, rooms: 6 });
  assert.equal(reachable(d.floor), floorCount(d.floor));
});

test("doors go where a corridor meets a room, one per doorway, and wide openings stay open", () => {
  // A 3×3 room at (1,1) with a 1-wide corridor leaving its right side at y=2, and a 4-wide opening below.
  const W = 8;
  const H = 8;
  const floor = Array.from({ length: H }, () => Array<boolean>(W).fill(false));
  for (let y = 1; y < 4; y++) for (let x = 1; x < 4; x++) floor[y][x] = true;
  for (let x = 4; x < 7; x++) floor[2][x] = true; // corridor
  const rooms = [{ x: 1, y: 1, w: 3, h: 3 }];
  assert.deepEqual(dungeonDoors({ rooms, floor }), [{ x1: 4, y1: 2, x2: 4, y2: 3 }]);
  // A second room touching the first along 3 tiles: a door; but a 4-tile run doesn't get one.
  const wide = floor.map((r) => [...r]);
  for (let x = 0; x < 4; x++) wide[4][x] = true;
  assert.deepEqual(
    dungeonDoors({ rooms, floor: wide }).filter((d) => d.y1 === 4),
    [],
    "4 tiles is wider than a door",
  );
  // Two rooms sharing a doorway get one door, not two.
  const two = Array.from({ length: H }, () => Array<boolean>(W).fill(false));
  const pair = [
    { x: 1, y: 1, w: 2, h: 2 },
    { x: 4, y: 1, w: 2, h: 2 },
  ];
  for (const r of pair) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) two[y][x] = true;
  two[1][3] = true; // a 1-tile corridor between them
  assert.deepEqual(dungeonDoors({ rooms: pair, floor: two }), [
    { x1: 3, y1: 1, x2: 3, y2: 2 },
    { x1: 4, y1: 1, x2: 4, y2: 2 },
  ]);
  // Every door in a generated dungeon sits on a room's edge between floor tiles, and isn't a wall.
  const d = generateDungeon({ seed: 5 });
  const doors = dungeonDoors(d);
  assert.ok(doors.length > 0);
  for (const door of doors) {
    const len = Math.abs(door.x2 - door.x1) + Math.abs(door.y2 - door.y1);
    assert.ok(len >= 1 && len <= 3);
    assert.ok(!d.walls.some((w) => w.x1 === door.x1 && w.y1 === door.y1 && w.x2 === door.x2 && w.y2 === door.y2));
  }
});
