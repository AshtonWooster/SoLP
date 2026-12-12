// Board VFX (shared/boardFx.ts and the Travel and Strike layers in shared/vfx.ts): shots that fly
// from the user to the target, and big slashes and impacts over a character. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { strikePaths, strikeRadius, tilesBetween, tokenCenter, travelPlays, travelPoints } from "../shared/boardFx.ts";
import { cleanScreen, cleanVfx, hasBoardLayers, newLayer, onceMs, strikeMs, travelMs, VFX_TEMPLATES, type VfxDef } from "../shared/vfx.ts";

test("Travel and Strike layers keep their settings when saved, and old VFX stay the same", () => {
  const def = cleanVfx({
    name: "Shots",
    play: "proc",
    statuses: [],
    layers: [
      { ...newLayer("travel"), path: "lob", impact: true, trail: 2, color2: "#ffffff", curves: { opacity: [{ t: 0, v: 1 }, { t: 1, v: 0 }] } },
      { ...newLayer("strike"), strike: "claw", angle: 400 },
      { ...newLayer("travel"), path: "nonsense", impact: "yes" },
    ],
  });
  assert.equal(def.layers[0].path, "lob");
  assert.equal(def.layers[0].impact, true);
  assert.equal(def.layers[0].trail, 2);
  assert.equal(def.layers[0].color2, "#ffffff");
  // Map layers have curves now too (the whole layer over one pass).
  assert.deepEqual(def.layers[0].curves, { opacity: [{ t: 0, v: 1 }, { t: 1, v: 0 }] });
  assert.equal(def.layers[1].strike, "claw");
  assert.equal(def.layers[1].angle, 180);
  assert.equal(def.layers[2].path, "bolt");
  assert.equal(def.layers[2].impact, undefined);
  assert.ok(hasBoardLayers(def));
  // A VFX saved before board layers existed comes back exactly as it was.
  const old = { name: "Flames", play: "loop", statuses: ["burn"], layers: [{ id: "a", type: "aura", color: "#ff8a3d", size: 1, speed: 1, opacity: 0.8, aura: "glow" }] };
  assert.deepEqual(cleanVfx(old), old);
  assert.equal(hasBoardLayers(cleanVfx(old)), false);
});

test("Dim the map is kept within limits", () => {
  assert.deepEqual(cleanScreen({ dim: 0.5 }), { dim: 0.5 });
  assert.deepEqual(cleanScreen({ dim: 3 }), { dim: 0.8 });
  assert.equal(cleanScreen({ dim: 0 }), undefined);
});

test("shots fly from the user to the target: straight, arcing, or zigzag", () => {
  const a = tokenCenter({ x: 0, y: 0 });
  const b = tokenCenter({ x: 4, y: 0 });
  assert.deepEqual(a, { x: 50, y: 50 });
  assert.equal(tilesBetween(a, b), 4);
  const straight = travelPoints("bolt", a, b, 8);
  assert.deepEqual(straight[0], a);
  assert.deepEqual(straight.at(-1), b);
  assert.ok(straight.every((p) => p.y === 50));
  const lob = travelPoints("lob", a, b, 8);
  assert.ok(lob[4].y < 0, "a lobbed shot arcs up");
  assert.deepEqual(lob.at(-1), b);
  const chain1 = travelPoints("chain", a, b, 8, "x");
  assert.deepEqual(chain1, travelPoints("chain", a, b, 8, "x"), "the same zigzag on every screen");
  assert.ok(chain1.some((p) => p.y !== 50));
  assert.deepEqual(chain1.at(-1), b);
  // Further is slower; a beam is there at once; faster is quicker.
  assert.ok(travelMs({ speed: 1, path: "bolt" }, 8) > travelMs({ speed: 1, path: "bolt" }, 2));
  assert.equal(travelMs({ speed: 1, path: "beam" }, 8), 0);
  assert.ok(travelMs({ speed: 2, path: "bolt" }, 8) < travelMs({ speed: 1, path: "bolt" }, 8));
});

test("strikes are bigger than a token and play long enough to be seen", () => {
  assert.equal(strikeRadius({ size: 1 }), 75);
  for (const style of ["slash", "cross", "claw", "impact", "shockwave", "pillar"] as const) assert.ok(strikePaths(style, 75).length >= 1, style);
  assert.equal(strikePaths("claw", 75).length, 3);
  const def: VfxDef = { name: "x", play: "proc", statuses: [], layers: [{ ...newLayer("strike"), speed: 0.4, delay: 1 }] };
  assert.ok(onceMs(def) >= 1000 + strikeMs(def.layers[0]));
});

test("Travel layers play for Pages and Dice effects that hit someone, not for ones that didn't", () => {
  const fire = VFX_TEMPLATES.find((t) => t.key === "fireBolt")!.make();
  const slash = VFX_TEMPLATES.find((t) => t.key === "bigSlash")!.make();
  const byStatus = new Map([
    ["map:fire", [{ id: "fire", def: fire }]],
    ["map:slash", [{ id: "slash", def: slash }]],
  ]);
  const procs = [
    { id: 1, tokenId: "a", defId: "map:fire", die: true as const, otherId: "b" },
    { id: 2, tokenId: "a", defId: "map:fire", die: true as const },
    { id: 3, tokenId: "a", defId: "map:slash", die: true as const, otherId: "b" },
    { id: 4, tokenId: "c", defId: "map:fire", die: true as const, otherId: "a" },
  ];
  const plays = travelPlays(procs, 0, byStatus);
  assert.deepEqual(plays.map((p) => [p.from, p.to]), [
    ["a", "b"],
    ["c", "a"],
  ]);
  assert.deepEqual(travelPlays(procs, 3, byStatus).map((p) => p.from), ["c"], "only new ones");
});

test("every board template cleans to itself", () => {
  for (const t of VFX_TEMPLATES) {
    const def = t.make();
    const clean = cleanVfx(def);
    assert.equal(clean.layers.length, def.layers.length, t.key);
    for (const [i, l] of clean.layers.entries()) assert.equal(l.type, def.layers[i].type, t.key);
  }
});
