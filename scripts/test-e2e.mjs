// Runs the end-to-end smoke test (tests/e2e/smoke.mjs), or another script given after `--`: builds the functions, starts the Firebase
// emulators and the site, then drives a real browser. `npm run test:e2e`. Needs Java 21+ and a
// Playwright Chromium (`npx playwright install chromium` once, if you don't have one).
// As in scripts/test-rules.mjs, the emulators run without any HTTPS proxy.
import { spawn, spawnSync } from "node:child_process";

const PROXY_VARS = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"];
const sh = (cmd, env = process.env) => {
  const r = spawnSync(cmd, { stdio: "inherit", shell: true, env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

sh("npm run build:functions");
const env = { ...process.env };
if (PROXY_VARS.some((v) => env[v])) {
  sh("npx firebase setup:emulators:firestore", env);
  sh("npx firebase setup:emulators:storage", env);
  for (const v of PROXY_VARS) delete env[v];
}
// The site, served by Vite against the emulators.
const site = spawn("npx", ["vite", "--port", "5173", "--strictPort"], { stdio: "inherit", shell: true, env, detached: true });
const stop = () => {
  try {
    process.kill(-site.pid);
  } catch {
    // Already gone.
  }
};
process.on("exit", stop);
const r = spawnSync(
  "npx",
  ["firebase", "emulators:exec", "--project", "demo-solp", "--only", "auth,firestore,functions,storage", `"node ${process.argv[2] ?? "tests/e2e/smoke.mjs"}"`],
  { stdio: "inherit", shell: true, env },
);
stop();
process.exit(r.status ?? 1);
