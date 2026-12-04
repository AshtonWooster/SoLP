// Which test files run where, found by name so a new file never gets left out:
// - tests/rules.test.ts and every tests/*Fn.test.ts need the Firebase emulators (`npm run test:rules`);
// - every other tests/*.test.ts is plain TypeScript (`npm run test:engine`).
import { readdirSync } from "node:fs";

const all = readdirSync(new URL("../tests/", import.meta.url))
  .filter((f) => f.endsWith(".test.ts"))
  .sort()
  .map((f) => `tests/${f}`);
export const needsEmulators = (f) => f === "tests/rules.test.ts" || f.endsWith("Fn.test.ts");
export const EMULATOR_TESTS = all.filter(needsEmulators);
export const ENGINE_TESTS = all.filter((f) => !needsEmulators(f));
