#!/usr/bin/env node
/**
 * Observe the app through a real browser: one named flow, screenshots out.
 *
 *   npm run drive -- notes
 *   npm run drive -- shell --phone
 *
 * Evidence, not a verdict. It writes PNGs and one JSON line so a person or an
 * agent can look at what the app actually rendered; it never decides whether
 * work may land, and CI is still the only gate. The flows live in `tests/flows`
 * and are excluded from `npm run test:e2e` for exactly that reason.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const flow = args.find((arg) => !arg.startsWith("--"));
const phone = args.includes("--phone");

if (!flow || !/^[a-z-]+$/.test(flow)) {
  console.error(
    "usage: npm run drive -- <flow> [--phone]   flows: notes, shell",
  );
  process.exit(2);
}

const project = phone ? "mobile" : "desktop";
const out = resolve("artifacts", "drive", flow, project);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const started = Date.now();
const result = spawnSync(
  "npx",
  [
    "playwright",
    "test",
    `tests/flows/${flow}.spec.ts`,
    "--config=config/playwright.drive.config.ts",
    `--project=${project}`,
    "--reporter=line",
    `--output=${join(out, "traces")}`,
  ],
  { stdio: "inherit", env: { ...process.env, DRIVE_OUT: out } },
);

const screenshots = readdirSync(out)
  .filter((name) => name.endsWith(".png"))
  .sort()
  .map((name) => join(out, name));

console.log(
  JSON.stringify({
    flow,
    project,
    ok: result.status === 0,
    ms: Date.now() - started,
    screenshots,
  }),
);
process.exit(result.status ?? 1);
