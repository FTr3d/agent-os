#!/usr/bin/env node
/**
 * The AGENTS.md rules that are checkable without the test suite:
 *
 *   ui-map    docs/ui-map.md cites only files that exist, and a commit that edits
 *             a file the map cites also updates the map in that same commit.
 *   breaking  a commit declaring `BREAKING` (subject prefix or a body line)
 *             adds an entry to the deferral register in that same commit.
 *   prod      a production build refuses to start without AGENT_OS_PASSWORD.
 *
 * Usage: node scripts/policy-check.mjs [ui-map] [breaking] [prod]
 * Diff range: POLICY_BASE (CI passes the PR base SHA or the push before-SHA);
 * otherwise the tip commit. These are presence checks: they cannot tell whether
 * a map table or a register entry is accurate, only that one was written.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const MAP = "docs/ui-map.md";
const REGISTER = "docs/notes-deferred-features.md";
const GUARD = /Refusing to serve a network app without authentication/;
const PROD_TIMEOUT_MS = Number(process.env.POLICY_PROD_TIMEOUT_MS ?? 8000);

const failures = [];
const ok = (message) => console.log(`ok   ${message}`);
const fail = (message) => {
  console.log(`FAIL ${message}`);
  failures.push(message);
};

const git = (args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 26 }).trim();

const run = (command, args) => {
  try {
    execFileSync(command, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

const hasParent = (sha) =>
  run("git", ["rev-parse", "--verify", "-q", `${sha}^1`]);

/** Files a commit touches, diffed against its first parent so merges are explicit. */
function filesIn(sha) {
  return hasParent(sha)
    ? git(["diff", "--name-only", `${sha}^1`, sha])
        .split("\n")
        .filter(Boolean)
    : git(["show", "--name-only", "--format=", sha])
        .split("\n")
        .filter(Boolean);
}

/** Lines one commit adds to a path — tells a register entry from a touched file. */
function addedLines(sha, path) {
  const range = hasParent(sha) ? [`${sha}^1`, sha] : [sha];
  return git(["diff", "--unified=0", ...range, "--", path])
    .split("\n")
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .map((line) => line.slice(1).trim());
}

function commits(base, head) {
  return git(["log", "--format=%H%x1f%B%x1e", `${base}..${head}`])
    .split("\x1e")
    .map((record) => record.replace(/^\n/, ""))
    .filter(Boolean)
    .map((record) => {
      const [sha, message] = record.split("\x1f");
      return { sha: sha.trim(), message: (message ?? "").trim() };
    });
}

/** Tip commit when no usable base is supplied; an unreachable base is reported, not hidden. */
function diffRange() {
  const head = git(["rev-parse", "HEAD"]);
  const tip = () => {
    try {
      return git(["rev-parse", "HEAD~1"]);
    } catch {
      return head;
    }
  };
  const supplied = (process.env.POLICY_BASE ?? "").trim();
  if (supplied && !/^0+$/.test(supplied)) {
    if (!run("git", ["cat-file", "-e", `${supplied}^{commit}`])) {
      run("git", ["fetch", "--no-tags", "--quiet", "origin", supplied]);
    }
    if (run("git", ["cat-file", "-e", `${supplied}^{commit}`])) {
      return { base: supplied, head };
    }
    console.log(
      `note: base ${supplied.slice(0, 7)} is not in this clone (force-push?); tip commit only`,
    );
  }
  // shortcut: an unknown base (first push of a branch) checks the tip commit
  // only; pull requests and later pushes diff against their real base.
  return { base: tip(), head };
}

const SKIP = new Set([
  "node_modules",
  ".git",
  "dist",
  "dist-server",
  "coverage",
]);

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !SKIP.has(entry.name))
    .flatMap((entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory() ? walk(path) : [path];
    });

/** `App.tsx:946–963` and `` `src/styles.css` `` both count as a citation. */
function citedFiles() {
  const tokens = new Set();
  for (const match of readFileSync(MAP, "utf8").matchAll(
    /`([A-Za-z0-9_./-]+\.(?:tsx?|css))(?::[0-9–-]+)?`/g,
  )) {
    tokens.add(match[1]);
  }
  // the map cites both repo-relative (`src/styles.css`) and component-relative
  // (`ui/workspace-menu.tsx`) paths, and may cite a spec or a doc; resolve any
  // citation by suffix anywhere in the repo
  const sources = walk(".").map((path) =>
    path.replace(/^\.\//, "").split("\\").join("/"),
  );
  const matches = (token, path) => path === token || path.endsWith(`/${token}`);
  const missing = [...tokens].filter(
    (token) => !sources.some((path) => matches(token, path)),
  );
  return {
    count: tokens.size,
    missing,
    cites: (path) =>
      sources.some((source) => source === path) &&
      [...tokens].some((token) => matches(token, path)),
  };
}

function checkUiMap({ base, head }) {
  const { count, missing, cites } = citedFiles();
  if (missing.length) {
    fail(
      `ui-map: the map cites files that no longer exist: ${missing.join(", ")}`,
    );
  } else {
    ok(`ui-map: all ${count} cited files exist`);
  }

  const reviewed = [];
  for (const commit of commits(base, head)) {
    const files = filesIn(commit.sha);
    const drifted = files.filter(
      (path) => path.startsWith("src/") && cites(path),
    );
    if (!drifted.length) continue;
    if (files.includes(MAP)) continue;
    reviewed.push(commit.sha);
    // shortcut: matches by filename, so an unrelated edit to a cited file also trips
    // this; the fix is to review the map, not to widen the check.
    fail(
      `ui-map: ${drifted.join(", ")} changed in ${commit.sha.slice(0, 7)} without ${MAP} ` +
        "in that commit. Update the affected surface table in the same commit — or bump the " +
        "map's Date line there if nothing visible changed.",
    );
  }
  if (!reviewed.length)
    ok("ui-map: every cited-file edit in the range updated the map");
}

function checkBreaking({ base, head }) {
  const declared = commits(base, head).filter((commit) =>
    /^\s*BREAKING\b/m.test(commit.message),
  );
  if (!declared.length)
    return ok("breaking: no BREAKING declaration in this range");

  let failed = 0;
  for (const commit of declared) {
    const where = `"${commit.message.split("\n")[0]}" (${commit.sha.slice(0, 7)})`;
    if (!filesIn(commit.sha).includes(REGISTER)) {
      failed += 1;
      fail(
        `breaking: ${where} does not touch ${REGISTER}. A later documentation commit does ` +
          "not repair an earlier one — amend or rebase. Record what capability leaves and its revisit point.",
      );
    } else if (
      !addedLines(commit.sha, REGISTER).some((line) => line.length >= 20)
    ) {
      failed += 1;
      fail(
        `breaking: ${where} touches ${REGISTER} without adding an entry naming the lost ` +
          "capability and its revisit point.",
      );
    }
  }
  if (!failed)
    ok(
      `breaking: ${declared.length} BREAKING declaration(s) recorded in the register`,
    );
}

function checkProd() {
  const entry = "dist-server/server/index.js";
  if (!existsSync(entry)) {
    return fail(
      "prod: dist-server/server/index.js missing — run npm run build first",
    );
  }
  const env = { ...process.env, NODE_ENV: "production", AGENT_OS_PORT: "0" };
  delete env.AGENT_OS_PASSWORD;
  env.AGENT_OS_DATA_DIR = mkdtempSync(join(tmpdir(), "policy-prod-"));

  return new Promise((resolve) => {
    const child = spawn(process.execPath, [entry], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const tail = () =>
      output.trim().split("\n").slice(-3).join(" | ") || "(no output)";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      fail(
        `prod: the process did not exit within ${PROD_TIMEOUT_MS}ms instead of refusing: ${tail()}`,
      );
      resolve();
    }, PROD_TIMEOUT_MS);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (signal) {
        fail(`prod: died on ${signal} instead of refusing: ${tail()}`);
      } else if (code === 0) {
        fail("prod: production start with no password exited 0");
      } else if (!GUARD.test(output)) {
        fail(`prod: exited ${code} without the auth message: ${tail()}`);
      } else {
        ok("prod: production start without AGENT_OS_PASSWORD refused");
      }
      resolve();
    });
  });
}

const requested = process.argv.slice(2);
const wanted = (name) => !requested.length || requested.includes(name);

if (wanted("ui-map") || wanted("breaking")) {
  const range = diffRange();
  if (wanted("ui-map")) checkUiMap(range);
  if (wanted("breaking")) checkBreaking(range);
}
if (wanted("prod")) await checkProd();

if (failures.length) {
  console.error(`\n${failures.length} policy gate(s) failed.`);
  process.exit(1);
}
console.log("\nAll policy gates passed.");
