import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const bytes = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url));

test("brand: index.html links every favicon, and each file exists", () => {
  const html = read("index.html");
  for (const href of [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)].map((m) => m[1])) {
    assert.ok(existsSync(new URL(`../public${href}`, import.meta.url)), href);
  }
  assert.match(html, /href="\/favicon\.svg"/, "an SVG favicon for sharp tabs");
});

test("brand: favicon.ico holds 16, 32 and 48 px images", () => {
  const ico = bytes("public/favicon.ico");
  assert.equal(ico.readUInt16LE(2), 1, "an icon file");
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico.readUInt8(6 + 16 * i) || 256);
  assert.deepEqual(sizes.sort((a, b) => a - b), [16, 32, 48]);
});

test("brand: PNG icons are the sizes their names say", () => {
  const png = (p: string) => { const b = bytes(p); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  for (const [file, n] of [["favicon-16.png", 16], ["favicon-32.png", 32], ["apple-touch-icon.png", 180], ["icon-192.png", 192], ["icon-512.png", 512], ["icon-maskable-512.png", 512]] as const) {
    assert.deepEqual(png(`public/${file}`), [n, n], file);
  }
});

test("brand: the manifest offers a maskable icon for Android home screens", () => {
  const m = JSON.parse(read("public/manifest.webmanifest"));
  assert.ok(m.icons.some((i: { purpose?: string }) => i.purpose === "maskable"));
});

test("brand: the mark sits beside the name in the top bar and on the sign-in pages", () => {
  assert.match(read("src/components/TopBar.tsx"), /className="brand"[^>]*><Logo small \/>SoLP/);
  assert.equal(read("src/screens/Auth.tsx").match(/<Logo small \/>SoLP/g)?.length, 2);
  assert.match(read("src/screens/Home.tsx"), /<Logo className="brand-mark-hero" \/>/);
});
