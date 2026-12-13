#!/usr/bin/env node
/**
 * The AGENTS.md rules that are checkable without the test suite:
 *
 *   ui-map    docs/ui-map.md cites only files that exist, and a commit that edits
 *             a file the map cites also touches the map.
 *   breaking  a `BREAKING` commit records the lost capability in the deferral register.
 *   prod      a production build refuses to start without AGENT_OS_PASSWORD.
 *
 * Usage: node scripts/policy-check.mjs [ui-map] [breaking] [prod]
 * Diff range: POLICY_BASE (CI passes the PR base SHA or the push before-SHA);
 * falls back to merge-base with origin/main, then HEAD~1.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { tmpdir } from "node:os";

const MAP = "docs/ui-map.md";
const REGISTER = "docs/notes-deferred-features.md";

const failures = [];
const ok = (message) => console.log(`ok   ${message}`);
const fail = (message) => {
  console.log(`FAIL ${message}`);
  failures.push(message);
};

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

function diffRange() {
  const head = git("rev-parse", "HEAD");
  let base = (process.env.POLICY_BASE ?? "").trim();
  if (!base || /^0+$/.test(base)) {
    // shortcut: an unknown base (first push of a branch) checks the tip commit
    // only; pull requests and later pushes diff against their real base.
    base = git("rev-parse", "HEAD~1");
  }
  return { base, head };
}

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

/** `App.tsx:946–963` and `` `src/styles.css` `` both count as a citation. */
function citedFiles() {
  const text = readFileSync(MAP, "utf8");
  const tokens = new Set();
  for (const match of text.matchAll(/`([A-Za-z0-9_./-]+\.(?:tsx?|css))(?::[0-9–-]+)?`/g)) {
    tokens.add(match[1]);
  }
  const sources = walk("src").map((path) => path.split("\\").join("/"));
  const resolved = new Map();
  for (const token of tokens) {
    // the map cites both repo-relative (`src/styles.css`) and component-relative
    // (`ui/workspace-menu.tsx`) paths, so match by suffix under src/
    const found = sources.some((path) => path === token || path.endsWith(`/${token}`));
    resolved.set(token, found);
  }
  return resolved;
}

function checkUiMap({ base, head }) {
  const cited = citedFiles();
  const missing = [...cited].filter(([, found]) => !found).map(([token]) => token);
  if (missing.length) {
    fail(`ui-map: the map cites files that no longer exist: ${missing.join(", ")}`);
  } else {
    ok(`ui-map: all ${cited.size} cited files exist`);
  }

  const changed = git("diff", "--name-only", `${base}..${head}`).split("\n").filter(Boolean);
  if (!changed.length) return ok("ui-map: empty diff range");
  if (changed.includes(MAP)) return ok("ui-map: the map changed in this range");

  const citedNames = new Set([...cited.keys()].map((token) => basename(token)));
  const drifted = changed.filter((path) => citedNames.has(basename(path)));
  if (!drifted.length) return ok("ui-map: no file the map cites changed");

  // shortcut: matches by filename, so an unrelated edit to a cited file also trips
  // this; the fix is to review the map, not to widen the check.
  fail(
    `ui-map: ${drifted.join(", ")} changed but ${MAP} did not. ` +
      "Update the affected surface table — or bump the map's Date line if nothing visible changed.",
  );
}

function checkBreaking({ base, head }) {
  const log = git("log", "--format=%H%x1f%s", `${base}..${head}`);
  const commits = log
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha, subject] = line.split("\x1f");
      return { sha, subject };
    });
  const breaking = commits.filter((commit) => /^BREAKING/.test(commit.subject));
  if (!breaking.length) return ok("breaking: no BREAKING commit in this range");

  const unrecorded = breaking.filter((commit) => {
    const files = git("show", "--name-only", "--format=", commit.sha).split("\n").filter(Boolean);
    return !files.includes(REGISTER);
  });
  if (unrecorded.length) {
    for (const commit of unrecorded) {
      fail(
        `breaking: "${commit.subject}" (${commit.sha.slice(0, 7)}) does not touch ${REGISTER}; ` +
          "record what capability leaves and its revisit point.",
      );
    }
  } else {
    ok(`breaking: ${breaking.length} BREAKING commit(s) recorded in the register`);
  }
}

function checkProd() {
  const entry = "dist-server/server/index.js";
  if (!existsSync(entry)) {
    return fail("prod: dist-server/server/index.js missing — run npm run build first");
  }
  const env = { ...process.env, NODE_ENV: "production", AGENT_OS_PORT: "0" };
  delete env.AGENT_OS_PASSWORD;
  env.AGENT_OS_DATA_DIR = mkdtempSync(join(tmpdir(), "policy-prod-"));

  return new Promise((resolve) => {
    const child = spawn(process.execPath, [entry], { env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      fail("prod: the server started without AGENT_OS_PASSWORD instead of refusing");
      resolve();
    }, 8000);
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        fail("prod: production start with no password exited 0");
      } else if (!/Refusing to serve a network app without authentication/.test(output)) {
        fail(`prod: refused without the auth message: ${output.trim().split("\n").pop()}`);
      } else {
        ok("prod: production start without AGENT_OS_PASSWORD refused");
      }
      resolve();
    });
  });
}

const requested = process.argv.slice(2);
const wanted = (name) => !requested.length || requested.includes(name);
const range = diffRange();

if (wanted("ui-map")) checkUiMap(range);
if (wanted("breaking")) checkBreaking(range);
if (wanted("prod")) await checkProd();

if (failures.length) {
  console.error(`\n${failures.length} policy gate(s) failed.`);
  process.exit(1);
}
console.log("\nAll policy gates passed.");
