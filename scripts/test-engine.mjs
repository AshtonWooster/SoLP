// Runs every plain test file (`npm run test:engine`): all of tests/*.test.ts except the ones that
// need the emulators (scripts/test-files.mjs). Extra arguments go to node --test.
import { spawnSync } from "node:child_process";
import { ENGINE_TESTS } from "./test-files.mjs";

const r = spawnSync(process.execPath, ["--test", ...process.argv.slice(2), ...ENGINE_TESTS], { stdio: "inherit" });
process.exit(r.status ?? 1);
