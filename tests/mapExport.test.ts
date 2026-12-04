// Exporting a map as .uvtt, and tracing walls from a picture. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { exportUvtt, parseUvtt } from "../shared/uvtt.ts";
import { splitPoint, traceWalls } from "../src/components/maps/traceWalls.ts";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

test("an exported map reads back with its size, walls and doors; windows are left out", () => {
  const map = {
    width: 12,
    height: 8,
    walls: [
      { x1: 0, y1: 0, x2: 4, y2: 0 },
      { x1: 4, y1: 0, x2: 4, y2: 3, door: true },
      { x1: 5, y1: 0, x2: 6, y2: 0, door: true, open: true },
      { x1: 1, y1: 5, x2: 3, y2: 5, seeThrough: true },
    ],
  };
  const back = parseUvtt(exportUvtt(map, { base64: PNG, pixelsPerGrid: 100 }));
  assert.equal(back.width, 12);
  assert.equal(back.height, 8);
  assert.equal(back.pixelsPerGrid, 100);
  assert.deepEqual(back.walls, [{ x1: 0, y1: 0, x2: 4, y2: 0 }]);
  assert.deepEqual(back.doors, [
    { x1: 4, y1: 0, x2: 4, y2: 3, closed: true },
    { x1: 5, y1: 0, x2: 6, y2: 0, closed: false },
  ]);
});

test("a map exported without its picture still carries its walls", () => {
  const out = JSON.parse(exportUvtt({ width: 5, height: 5 }));
  assert.equal(out.image, undefined);
  assert.equal(out.resolution.pixels_per_grid, 70);
  assert.deepEqual(out.line_of_sight, []);
});

test("tracing finds the split between dark rock and light floor, and walls the floor in", () => {
  assert.ok(Math.abs(splitPoint([10, 12, 15, 200, 210, 220]) - 15.5) < 1);
  // A 4×4 picture: a light 2×2 room in the middle of dark rock.
  const b = [
    [20, 20, 20, 20],
    [20, 220, 220, 20],
    [20, 220, 220, 20],
    [20, 20, 20, 20],
  ].flat();
  const walls = traceWalls(b, 4, 4);
  const len = walls.reduce((s, w) => s + Math.hypot(w.x2 - w.x1, w.y2 - w.y1), 0);
  assert.equal(len, 8, "the room's four sides");
  // The same picture with the floor dark traces the outside of the rock instead.
  assert.ok(traceWalls(b.map((v) => 240 - v), 4, 4, true).length > 0);
});
