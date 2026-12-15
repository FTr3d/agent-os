#!/usr/bin/env node
/**
 * The AGENTS.md rules that are checkable without the test suite:
 *
 *   ui-map     docs/ui-map.md cites only files that exist, and a commit that edits
 *              a file the map cites also updates the map in that same commit.
 *   breaking   a commit declaring `BREAKING` (subject prefix or a body line)
 *              adds an entry to the deferral register in that same commit.
 *   ui-imports no src file imports `cn` from the npm package "cn", and
 *              package.json does not declare one.
 *   ui-origin  every file under src/components/ui/ declares a known origin in
 *              the inventory table in docs/ui-component-audit.md.
 *   ui-audit   that inventory has exactly one row per file, each with a real
 *              reason, and a commit adding, removing or renaming a component
 *              updates the table in that same commit.
 *   prod       a production build refuses to start without AGENT_OS_PASSWORD.
 *
 * Usage: node scripts/policy-check.mjs [ui-map] [breaking] [ui-imports]
 *        [ui-origin] [ui-audit] [prod]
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
const AUDIT = "docs/ui-component-audit.md";
const UI_DIR = "src/components/ui";
/** The inventory heading separates the machine-read table from the prose. */
const INVENTORY = "## Component inventory";
/** The closed origin vocabulary from AGENTS.md: two registries, a composition of
 * them, and hand-written code that must state an exemption reason. */
const ORIGINS = ["animate-ui", "shadcn", "composition", "custom"];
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

/** Lines one commit removes from a path — deleting a row is an inventory update too. */
function removedLines(sha, path) {
  const range = hasParent(sha) ? [`${sha}^1`, sha] : [sha];
  return git(["diff", "--unified=0", ...range, "--", path])
    .split("\n")
    .filter((line) => line.startsWith("-") && !line.startsWith("---"))
    .map((line) => line.slice(1).trim());
}

/**
 * Paths a commit adds, deletes, renames or copies, with both sides of a rename.
 * A plain edit is not a change to the set of files, so it does not appear here.
 */
function fileSetChanges(sha) {
  const raw = hasParent(sha)
    ? git(["diff", "--name-status", `${sha}^1`, sha])
    : git(["show", "--name-status", "--format=", sha]);
  return raw
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      const [status, ...paths] = line.split("\t");
      return /^[ADRC]/.test(status) ? paths : [];
    });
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

/**
 * Every module specifier a file imports, re-exports or dynamically imports.
 * Statement bodies stop at a quote or a semicolon, so one match cannot reach
 * past the end of its import into the next statement.
 */
function moduleSpecifiers(source) {
  const specifiers = [];
  const patterns = [
    /\bimport\s+(?:type\s+)?(?:[^;"']*?\sfrom\s*)?["']([^"']+)["']/g,
    /\bexport\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) specifiers.push(match[1]);
  }
  return specifiers;
}

/** A row's cells; a cell must not contain a literal `|` — the table is the format. */
function cells(line) {
  return line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());
}

/**
 * The inventory table under INVENTORY: one row per registry component.
 * Returns null when the heading is absent, so the gate can say what is missing.
 */
function inventory() {
  if (!existsSync(AUDIT)) return null;
  const lines = readFileSync(AUDIT, "utf8").split("\n");
  const start = lines.findIndex((line) => line.trim() === INVENTORY);
  if (start < 0) return null;
  const rows = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^##\s/.test(line)) break;
    if (!line.trim().startsWith("|")) continue;
    const parts = cells(line);
    if (parts.every((part) => /^:?-+:?$/.test(part))) continue;
    if (parts[0] === "Component") continue;
    rows.push({
      component: parts[0],
      origin: parts[1] ?? "",
      detail: parts[2] ?? "",
      reason: parts[3] ?? "",
      line: index + 1,
    });
  }
  return rows;
}

/** Files under src/components/ui/, the set the inventory has to account for. */
function uiComponentFiles() {
  if (!existsSync(UI_DIR)) return [];
  return readdirSync(UI_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
}

const registryImport =
  /^(?:radix-ui(?:\/.*)?|@radix-ui\/.*|@animate-ui\/react(?:\/.*)?|@\/components\/ui(\/.*)?)$/;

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
  // A declaration is the word alone or followed by a colon/space, not any line
  // that merely begins with it: "BREAKING-register obligation." is prose.
  const declared = commits(base, head).filter((commit) =>
    /^\s*BREAKING(?:[:\s]|$)/m.test(commit.message),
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

/**
 * The npm package "cn" is a class-name helper that shadowed the local one once
 * already; importing it silently changes every className join. The rule is
 * stated by what the import resolves to, not by the local binding name.
 */
function checkUiImports() {
  const files = walk("src").filter((path) => /\.tsx?$/.test(path));
  const offenders = [];
  for (const file of files) {
    for (const specifier of moduleSpecifiers(readFileSync(file, "utf8"))) {
      if (specifier === "cn" || specifier.startsWith("cn/")) {
        offenders.push(`${file} imports from "${specifier}"`);
      }
    }
  }
  if (offenders.length) {
    fail(
      `ui-imports: import cn from "@/lib/utils", not the npm package: ${offenders.join("; ")}`,
    );
  } else {
    ok(`ui-imports: ${files.length} src files import no module named "cn"`);
  }

  if (!existsSync("package.json")) return;
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const sections = ["dependencies", "devDependencies", "optionalDependencies"];
  const declared = sections.filter((section) => pkg?.[section]?.cn);
  if (declared.length) {
    fail(
      `ui-imports: package.json declares "cn" in ${declared.join(", ")}. ` +
        "cn comes from src/lib/utils.ts — delete the dependency.",
    );
  } else {
    ok("ui-imports: package.json declares no dependency named cn");
  }
}

function checkUiOrigin() {
  const files = uiComponentFiles();
  const rows = inventory();
  if (!rows) {
    return fail(
      `ui-origin: ${AUDIT} has no "${INVENTORY}" table, so no component declares an origin.`,
    );
  }
  const origins = new Map();
  for (const row of rows) {
    if (!origins.has(row.component)) origins.set(row.component, row);
  }
  let failed = 0;
  let checked = 0;
  for (const file of files) {
    const path = `${UI_DIR}/${file}`;
    const row = origins.get(file);
    if (!row) {
      failed += 1;
      fail(
        `ui-origin: ${path} declares no origin. Add a row to the "${INVENTORY}" table in ` +
          `${AUDIT} naming animate-ui, shadcn, composition or custom.`,
      );
      continue;
    }
    const origin = row.origin;
    if (!ORIGINS.includes(origin)) {
      failed += 1;
      fail(
        `ui-origin: ${path} declares origin "${origin}"; expected one of ${ORIGINS.join(", ")}.`,
      );
      continue;
    }
    checked += 1;
    // Shortcut, deliberately narrow: only a registry claim is cross-checked, and
    // only for a file that composes components from outside the approved set.
    // A registry component can legitimately be native markup (input, textarea,
    // card), so rendering no capitalised element is not a contradiction.
    if (origin === "shadcn" || origin === "animate-ui") {
      const source = readFileSync(path, "utf8");
      const fromRegistry = moduleSpecifiers(source).some((specifier) =>
        registryImport.test(specifier),
      );
      const composes = /<\s*[A-Z]/.test(source);
      if (!fromRegistry && composes) {
        failed += 1;
        fail(
          `ui-origin: ${path} claims ${origin} but imports no radix-ui, @radix-ui/*, ` +
            "@animate-ui/react or @/components/ui module and composes foreign components. " +
            "Declare composition (approved parts) or custom with a reason.",
        );
      }
    }
  }
  if (!failed)
    ok(`ui-origin: all ${checked} component files declare a known origin`);
}

const ROW = /^\|\s*[A-Za-z0-9_.-]+\.(?:tsx|ts)\s*\|/;

function checkUiAudit({ base, head }) {
  const rows = inventory();
  if (!rows) {
    return fail(
      `ui-audit: ${AUDIT} is missing or has no "${INVENTORY}" table. One row per ` +
        "file under src/components/ui/ — | Component | Origin | Detail | Reason |.",
    );
  }
  const files = uiComponentFiles();
  const seen = new Map();
  let failed = 0;
  for (const row of rows) {
    if (!row.component) {
      failed += 1;
      fail(`ui-audit: ${AUDIT}:${row.line} has an empty Component cell`);
      continue;
    }
    if (seen.has(row.component)) {
      failed += 1;
      fail(
        `ui-audit: ${AUDIT} has two rows for ${row.component} (lines ` +
          `${seen.get(row.component).line} and ${row.line}); keep exactly one.`,
      );
      continue;
    }
    seen.set(row.component, row);
    if (!files.includes(row.component)) {
      failed += 1;
      fail(
        `ui-audit: ${AUDIT}:${row.line} documents ${row.component}, which is not under ` +
          `${UI_DIR}/. Remove the stale row.`,
      );
    }
    if (!ORIGINS.includes(row.origin)) {
      failed += 1;
      fail(
        `ui-audit: ${row.component} declares origin "${row.origin}"; expected one of ` +
          `${ORIGINS.join(", ")}.`,
      );
    }
    if (row.origin === "custom" && !row.reason) {
      failed += 1;
      fail(
        `ui-audit: ${row.component} is custom without an exemption reason. Say what ` +
          "neither registry supplies and where to revisit it.",
      );
    } else if (row.reason.length < 20) {
      failed += 1;
      fail(
        `ui-audit: ${row.component} has no usable reason (${row.reason.length} chars, ` +
          "20 minimum). Record why this component exists.",
      );
    }
  }
  for (const file of files) {
    if (seen.has(file)) continue;
    failed += 1;
    fail(
      `ui-audit: ${UI_DIR}/${file} has no row in the "${INVENTORY}" table in ${AUDIT}.`,
    );
  }
  if (!failed)
    ok(
      `ui-audit: ${files.length} component files, one row and one reason each`,
    );

  let recorded = 0;
  for (const commit of commits(base, head)) {
    const changed = fileSetChanges(commit.sha);
    const touched = changed.filter((path) => path.startsWith(`${UI_DIR}/`));
    if (!touched.length) continue;
    recorded += 1;
    const records =
      addedLines(commit.sha, AUDIT).some((line) => ROW.test(line)) ||
      removedLines(commit.sha, AUDIT).some((line) => ROW.test(line));
    if (filesIn(commit.sha).includes(AUDIT) && records) continue;
    fail(
      `ui-audit: ${commit.sha.slice(0, 7)} adds, removes or renames ${touched.join(", ")} ` +
        `without changing the "${INVENTORY}" table in that same commit. A later ` +
        "documentation commit does not repair an earlier one — amend or rebase.",
    );
  }
  if (recorded) {
    ok(
      `ui-audit: ${recorded} commit(s) changing ${UI_DIR}/ updated the inventory`,
    );
  }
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

if (wanted("ui-map") || wanted("breaking") || wanted("ui-audit")) {
  const range = diffRange();
  if (wanted("ui-map")) checkUiMap(range);
  if (wanted("breaking")) checkBreaking(range);
  if (wanted("ui-audit")) checkUiAudit(range);
}
if (wanted("ui-imports")) checkUiImports();
if (wanted("ui-origin")) checkUiOrigin();
if (wanted("prod")) await checkProd();

if (failures.length) {
  console.error(`\n${failures.length} policy gate(s) failed.`);
  process.exit(1);
}
console.log("\nAll policy gates passed.");
