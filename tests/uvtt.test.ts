// Universal VTT map import (.dd2vtt, .uvtt). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { imageTypeOf, parseUvtt, UvttError, uvttImageBytes, uvttMapName } from "../shared/uvtt.ts";

// A 1×1 transparent PNG.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const file = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    format: 0.3,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 20, y: 12 }, pixels_per_grid: 128 },
    line_of_sight: [
      [
        { x: 0, y: 0 },
        { x: 5, y: 0 },
        { x: 5, y: 4 },
      ],
    ],
    objects_line_of_sight: [[{ x: 8, y: 8 }, { x: 9, y: 8 }]],
    portals: [{ position: { x: 2, y: 4 }, bounds: [{ x: 1.5, y: 4 }, { x: 2.5, y: 4 }], rotation: 0, closed: true, freestanding: false }],
    image: PNG,
    ...extra,
  });

test("reads the grid size, picture, walls and doors of a .dd2vtt file", () => {
  const m = parseUvtt(file());
  assert.equal(m.width, 20);
  assert.equal(m.height, 12);
  assert.equal(m.pixelsPerGrid, 128);
  assert.equal(m.imageType, "image/png");
  // A wall line through three points is two walls; objects' walls come in too.
  assert.deepEqual(m.walls, [
    { x1: 0, y1: 0, x2: 5, y2: 0 },
    { x1: 5, y1: 0, x2: 5, y2: 4 },
    { x1: 8, y1: 8, x2: 9, y2: 8 },
  ]);
  assert.deepEqual(m.doors, [{ x1: 1.5, y1: 4, x2: 2.5, y2: 4, closed: true }]);
});

test("points are moved by the map's origin, and repeated points make no wall", () => {
  const m = parseUvtt(
    file({
      resolution: { map_origin: { x: 2, y: 1 }, map_size: { x: 10, y: 10 }, pixels_per_grid: 70 },
      line_of_sight: [[{ x: 2, y: 1 }, { x: 2, y: 1 }, { x: 4, y: 1 }]],
      objects_line_of_sight: [],
      portals: [{ bounds: [{ x: 3, y: 3 }, { x: 3, y: 3 }] }, { bounds: [{ x: 3, y: 3 }, { x: 4, y: 3 }], closed: false }],
    }),
  );
  assert.deepEqual(m.walls, [{ x1: 0, y1: 0, x2: 2, y2: 0 }]);
  assert.deepEqual(m.doors, [{ x1: 1, y1: 2, x2: 2, y2: 2, closed: false }]);
});

test("a map bigger than SoLP's biggest is refused with a clear message", () => {
  assert.throws(() => parseUvtt(file({ resolution: { map_size: { x: 80, y: 20 }, pixels_per_grid: 100 } })), (e: Error) => e instanceof UvttError && /80×20/.test(e.message) && /60×60/.test(e.message));
});

test("tiny maps grow to the smallest map size", () => {
  const m = parseUvtt(file({ resolution: { map_size: { x: 2, y: 3 }, pixels_per_grid: 100 } }));
  assert.deepEqual([m.width, m.height], [4, 4]);
});

test("not a map file, or a map without its picture, says so", () => {
  assert.throws(() => parseUvtt("not json"), UvttError);
  assert.throws(() => parseUvtt("{}"), UvttError);
  assert.throws(() => parseUvtt(file({ image: "" })), /no picture/);
  assert.throws(() => parseUvtt(file({ image: "R0lGODlh" })), /no picture/);
  assert.throws(() => parseUvtt(file({ resolution: { map_size: { x: 0, y: 5 } } })), /grid squares/);
});

test("the picture's type comes from its bytes, and decodes to them", () => {
  assert.equal(imageTypeOf(PNG), "image/png");
  assert.equal(imageTypeOf("/9j/4AAQSkZJRg"), "image/jpeg");
  assert.equal(imageTypeOf("UklGRiQAAABXRUJQVlA4"), "image/webp");
  assert.equal(imageTypeOf("data"), undefined);
  // A data: URL prefix and line breaks are tolerated.
  const m = parseUvtt(file({ image: `data:image/png;base64,${PNG.slice(0, 20)}\n${PNG.slice(20)}` }));
  const bytes = uvttImageBytes(m);
  assert.deepEqual([...bytes.slice(1, 4)], [0x50, 0x4e, 0x47]); // "PNG"
});

test("map names come from the file name", () => {
  assert.equal(uvttMapName("Goblin_Cave.dd2vtt"), "Goblin Cave");
  assert.equal(uvttMapName("crypt-level-2.uvtt"), "crypt level 2");
  assert.equal(uvttMapName(".dd2vtt"), "Imported map");
});

test("walls and doors become map walls: straight runs joined, doors kept first, the rest capped", async () => {
  const { uvttWalls } = await import("../shared/uvtt.ts");
  const walls = [
    { x1: 0, y1: 0, x2: 1, y2: 0 },
    { x1: 1, y1: 0, x2: 2, y2: 0 },
    { x1: 2, y1: 0, x2: 2, y2: 3 },
    { x1: 5, y1: 5, x2: 6, y2: 5 },
  ];
  const doors = [{ x1: 2, y1: 1, x2: 2, y2: 2, closed: true }, { x1: 3, y1: 3, x2: 4, y2: 3, closed: false }];
  const out = uvttWalls({ walls, doors }, 100);
  assert.deepEqual(out.walls, [
    { x1: 2, y1: 1, x2: 2, y2: 2, door: true },
    { x1: 3, y1: 3, x2: 4, y2: 3, door: true, open: true },
    { x1: 0, y1: 0, x2: 2, y2: 0 },
    { x1: 2, y1: 0, x2: 2, y2: 3 },
    { x1: 5, y1: 5, x2: 6, y2: 5 },
  ]);
  assert.equal(out.dropped, 0);
  const capped = uvttWalls({ walls, doors }, 3);
  assert.equal(capped.walls.length, 3);
  assert.equal(capped.dropped, 2);
  assert.ok(capped.walls[0].door && capped.walls[1].door);
});
