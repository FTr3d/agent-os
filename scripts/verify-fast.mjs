#!/usr/bin/env node
/**
 * The pre-push rung: the rules a script can settle, cheapest first.
 *
 *   npm run verify:fast              policy, then tsc --noEmit
 *   npm run verify:fast -- --no-types policy only (seconds)
 *
 * This is not a gate and it does not run tests. `AGENTS.md` bans the Vitest
 * suite and Playwright locally because they are slow on this box and CI is the
 * only gate; this script runs neither, so do not "improve" it by adding them.
 * Green here means worth pushing, nothing more.
 */
import { spawnSync } from "node:child_process";

const skipTypes = process.argv.includes("--no-types");
const run = (command) => {
  console.log(`\n$ ${command}`);
  return (spawnSync(command, { shell: true, stdio: "inherit" }).status ?? 1);
};

let status = run("node scripts/policy-check.mjs");
if (status === 0 && !skipTypes) status = run("npx tsc --noEmit");

console.log(
  status === 0
    ? "\nverify:fast ok — worth pushing. CI is still the gate."
    : "\nverify:fast failed — fix before pushing.",
);
process.exit(status);
