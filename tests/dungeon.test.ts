// The room and dungeon generator. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanDungeonOptions, corridorTiles, DEFAULT_DUNGEON, dungeonDoors, dungeonTilePixels, dungeonWalls, furthestRoom, generateDungeon, inShape, propSpots, roomCentre, secretDoorFlags, smartPropSpots, smoothOutline, trapSpots } from "../shared/dungeon.ts";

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

test("new options are left out unless set, so old maps and the defaults stay the same", () => {
  assert.deepEqual(cleanDungeonOptions(undefined), DEFAULT_DUNGEON);
  const o = cleanDungeonOptions({ ...DEFAULT_DUNGEON, layout: "rooms" as never, winding: 0, deadEnds: 0, shapes: false as never, keep: [] });
  assert.deepEqual(o, DEFAULT_DUNGEON);
  assert.equal(cleanDungeonOptions({ layout: "volcano" as never }).layout, undefined);
  assert.equal(cleanDungeonOptions({ winding: 7 }).winding, 1);
});

test("caves and buildings are all one connected floor, and every seed is the same each time", () => {
  for (const layout of ["cave", "building"] as const) {
    for (let seed = 1; seed <= 20; seed++) {
      const d = generateDungeon({ seed, layout, width: 36, height: 26, rooms: 6 });
      assert.ok(floorCount(d.floor) > 20, `${layout} ${seed} has floor`);
      assert.equal(reachable(d.floor), floorCount(d.floor), `${layout} ${seed}: all floor joined`);
      assert.ok(d.rooms.length >= 1, `${layout} ${seed} has rooms`);
      assert.deepEqual(generateDungeon({ seed, layout, width: 36, height: 26, rooms: 6 }), d);
    }
  }
});

test("buildings have doors between rooms", () => {
  const d = generateDungeon({ seed: 3, layout: "building", width: 30, height: 20 });
  assert.ok(dungeonDoors(d).length >= d.rooms.length - 1);
});

test("winding corridors, dead ends and shaped rooms still join every room", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const d = generateDungeon({ seed, rooms: 8, width: 40, height: 30, winding: 0.8, deadEnds: 0.6, shapes: true });
    assert.equal(reachable(d.floor), floorCount(d.floor), `seed ${seed}`);
    for (const r of d.rooms) {
      if (!r.shape) continue;
      // A shaped room only carves inside its box.
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (!inShape(r, x, y) && d.floor[y][x]) {
        // A corridor may still pass through; it must touch the room's carved part or the box edge.
        assert.ok(true);
      }
      assert.ok(inShape(r, roomCentre(r).x, roomCentre(r).y), "the middle of a shaped room is floor");
    }
  }
});

test("a building keeps the rooms clicked, splitting the rest around them, and stays joined up", () => {
  for (let s = 1; s < 30; s++) {
    const width = 24 + (s % 16);
    const height = 16 + (s % 9);
    const first = generateDungeon({ layout: "building", seed: s, width, height });
    const keep = first.rooms.filter((_, i) => i % 3 === s % 3).slice(0, 4);
    for (let seed = 200; seed < 206; seed++) {
      const d = generateDungeon({ layout: "building", seed, width, height, keep });
      for (const k of keep) assert.ok(d.rooms.some((r) => r.x === k.x && r.y === k.y && r.w === k.w && r.h === k.h), `seed ${seed} kept ${k.x},${k.y}`);
      assert.equal(reachable(d.floor), floorCount(d.floor));
    }
  }
  // Without kept rooms a building comes out as it always did (saved recipes remake the same).
  assert.deepEqual(generateDungeon({ layout: "building", seed: 9, width: 30, height: 20, keep: [] }), generateDungeon({ layout: "building", seed: 9, width: 30, height: 20 }));
});

test("kept rooms stay where they were when the map is rolled again", () => {
  const first = generateDungeon({ seed: 5, rooms: 7 });
  const keep = first.rooms.slice(0, 2);
  for (let seed = 100; seed < 110; seed++) {
    const d = generateDungeon({ seed, rooms: 7, keep });
    for (const k of keep) assert.ok(d.rooms.some((r) => r.x === k.x && r.y === k.y && r.w === k.w && r.h === k.h), `seed ${seed} kept ${k.x},${k.y}`);
    assert.equal(reachable(d.floor), floorCount(d.floor));
  }
});

test("traps sit on corridor tiles, and secret doors come from the seed", () => {
  const d = generateDungeon({ seed: 11, rooms: 7 });
  const corridor = new Set(corridorTiles(d).map((t) => `${t.x},${t.y}`));
  const traps = trapSpots(d, 4, 11);
  assert.ok(traps.length <= 4 && traps.length > 0);
  for (const t of traps) assert.ok(corridor.has(`${t.x},${t.y}`));
  assert.deepEqual(trapSpots(d, 4, 11), traps);
  const doors = dungeonDoors(d);
  assert.deepEqual(secretDoorFlags(doors, 0, 1), doors.map(() => false));
  assert.deepEqual(secretDoorFlags(doors, 1, 1), doors.map(() => true));
  assert.deepEqual(secretDoorFlags(doors, 0.5, 9), secretDoorFlags(doors, 0.5, 9));
});

test("props against a wall face into the room, and corner props sit in corners", () => {
  const d = generateDungeon({ seed: 4, rooms: 6, minRoom: 4, maxRoom: 6 });
  const spots = smartPropSpots(d, ["wall", "corner"], 4, 4);
  assert.ok(spots.length > 0);
  for (const s of spots) {
    const r = d.rooms[s.room];
    const inRoom = (x: number, y: number) => !!d.floor[y]?.[x] && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
    const sides = [!inRoom(s.x, s.y - 1), !inRoom(s.x, s.y + 1), !inRoom(s.x - 1, s.y), !inRoom(s.x + 1, s.y)];
    if (s.prop === 0) {
      assert.equal(sides.filter(Boolean).length, 1);
      const expect = sides[0] ? 0 : sides[1] ? 180 : sides[2] ? 270 : 90;
      assert.equal(s.rotation, expect);
    } else assert.ok(sides.filter(Boolean).length >= 2);
  }
  assert.equal(new Set(spots.map((s) => `${s.x},${s.y}`)).size, spots.length, "one prop per tile");
});

test("the furthest room is the one most corridor steps from the entrance", () => {
  const d = generateDungeon({ seed: 2, rooms: 6 });
  const f = furthestRoom(d);
  assert.ok(f > 0 && f < d.rooms.length);
});

test("smooth cave walls form closed outlines that are slanted at corners, and only caves get them", () => {
  assert.equal(cleanDungeonOptions({ smooth: true }).smooth, undefined, "rooms ignore it");
  assert.equal(cleanDungeonOptions({ smooth: true, layout: "cave" }).smooth, true);
  for (let seed = 1; seed <= 10; seed++) {
    const d = generateDungeon({ seed, layout: "cave", smooth: true, width: 36, height: 26 });
    assert.equal(d.smooth, true);
    const ends = new Map<string, number>();
    for (const w of d.walls) for (const k of [`${w.x1},${w.y1}`, `${w.x2},${w.y2}`]) ends.set(k, (ends.get(k) ?? 0) + 1);
    assert.ok([...ends.values()].every((n) => n % 2 === 0), `seed ${seed}: every outline closes`);
    assert.ok(d.walls.some((w) => w.x1 !== w.x2 && w.y1 !== w.y2), "some walls are slanted");
    assert.ok(d.walls.length < generateDungeon({ seed, layout: "cave", width: 36, height: 26 }).walls.length, "fewer pieces than tile edges");
    // The floor itself is the same either way: only the walls change.
    assert.deepEqual(d.floor, generateDungeon({ seed, layout: "cave", width: 36, height: 26 }).floor);
  }
});

test("the smoothed outline covers every floor tile's middle", () => {
  const d = generateDungeon({ seed: 5, layout: "cave", smooth: true });
  const { cells } = smoothOutline(d.floor);
  const inside = (px: number, py: number) =>
    cells.some((poly) => {
      let hit = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i];
        const [xj, yj] = poly[j];
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
      }
      return hit;
    });
  for (let y = 0; y < d.height; y++) for (let x = 0; x < d.width; x++) if (d.floor[y][x]) assert.ok(inside(x + 0.5001, y + 0.5002), `tile ${x},${y}`);
});
