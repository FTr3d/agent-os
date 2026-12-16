/**
 * Shared git, file and reporting helpers for the policy gates.
 *
 * The gates themselves live beside this file; `scripts/policy-check.mjs` is the
 * single entry point that selects and runs them.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const MAP = "docs/ui-map.md";
export const REGISTER = "docs/notes-deferred-features.md";
export const AUDIT = "docs/ui-component-audit.md";
export const UI_DIR = "src/components/ui";
/** The inventory heading separates the machine-read table from the prose. */
export const INVENTORY = "## Component inventory";
/** The closed origin vocabulary from AGENTS.md: two registries, a composition of
 * them, and hand-written code that must state an exemption reason. */
export const ORIGINS = ["animate-ui", "shadcn", "composition", "custom"];

export const failures = [];
export const ok = (message) => console.log(`ok   ${message}`);
export const fail = (message) => {
  console.log(`FAIL ${message}`);
  failures.push(message);
};

export const git = (args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 26 }).trim();

export const run = (command, args) => {
  try {
    execFileSync(command, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

export const hasParent = (sha) =>
  run("git", ["rev-parse", "--verify", "-q", `${sha}^1`]);

/** Files a commit touches, diffed against its first parent so merges are explicit. */
export function filesIn(sha) {
  return hasParent(sha)
    ? git(["diff", "--name-only", `${sha}^1`, sha])
        .split("\n")
        .filter(Boolean)
    : git(["show", "--name-only", "--format=", sha])
        .split("\n")
        .filter(Boolean);
}

/** Lines one commit adds to a path — tells a register entry from a touched file. */
export function addedLines(sha, path) {
  const range = hasParent(sha) ? [`${sha}^1`, sha] : [sha];
  return git(["diff", "--unified=0", ...range, "--", path])
    .split("\n")
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .map((line) => line.slice(1).trim());
}

/** Lines one commit removes from a path — deleting a row is an inventory update too. */
export function removedLines(sha, path) {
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
export function fileSetChanges(sha) {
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

export function commits(base, head) {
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
export function moduleSpecifiers(source) {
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
export function cells(line) {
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
export function inventory() {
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
export function uiComponentFiles() {
  if (!existsSync(UI_DIR)) return [];
  return readdirSync(UI_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
}

export const registryImport =
  /^(?:radix-ui(?:\/.*)?|@radix-ui\/.*|@animate-ui\/react(?:\/.*)?|@\/components\/ui(\/.*)?)$/;

/** Tip commit when no usable base is supplied; an unreachable base is reported, not hidden. */
export function diffRange() {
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

export const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !SKIP.has(entry.name))
    .flatMap((entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory() ? walk(path) : [path];
    });

/** `App.tsx:946–963` and `` `src/styles.css` `` both count as a citation. */
export function citedFiles() {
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
