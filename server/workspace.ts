import { promises as fs } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import type { Workspace } from "../shared/types.js";

export const DEFAULT_WORKSPACE: Omit<Workspace, "root"> = {
  id: "x-canonical",
  name: "X",
  excludes: [".obsidian/**", ".trash/**", ".stversions/**", "node_modules/**"],
  dailyPattern: "Daily/YYYY-MM-DD.md",
};

/** Index policy mirrors the historical note-tree exclusions. */
export const INDEX_EXCLUDES: string[] = DEFAULT_WORKSPACE.excludes;

const CACHE_SEGMENTS = new Set([
  "node_modules",
  ".venv",
  "venv",
  "dist",
  "build",
  ".cache",
  "target",
  "coverage",
  ".next",
  ".nuxt",
  ".turbo",
  ".parcel-cache",
]);
const APP_STATE_SEGMENTS = new Set([".agent-os", ".agent-os-history"]);
const SECRET_FILENAMES = new Set([
  ".env",
  ".git-credentials",
  ".npmrc",
  ".netrc",
  ".pgpass",
]);
const PRIVATE_KEY = /^(id_(rsa|dsa|ecdsa|ed25519)|.*\.(pem|key))$/i;

/** Policy descriptions shown before recovery capture, not a secret detector. */
export const RECOVERY_POLICY_EXCLUSIONS: string[] = [
  "Git metadata (`.git` directories and pointer files)",
  "Dependency and build caches at any depth",
  "Agent OS application state and history directories",
  "Environment files (`.env`, `.env.*`) except `.env.example`",
  "Private-key filenames and cloud credential files",
];

export const RECOVERY_OBSERVATION_LIMITATIONS: string[] = [
  "A checkpoint covers the stable file bytes observed during its scan; it is not one atomic filesystem instant across external writers.",
  "Changes made while the app is stopped are observed only by the next startup or periodic scan.",
  "Filename and cache exclusions cannot detect every secret; `.git` metadata is never captured.",
  "Unreadable files or files that keep changing during the read fail the checkpoint explicitly rather than being omitted silently.",
];

/** Exclusions that a deliberate include can never override. */
export const RECOVERY_IMMUTABLE_EXCLUSIONS: string[] = [
  "Git metadata (`.git` directories and pointer files)",
  "Agent OS application state and history directories",
  "Temporary clone staging directories",
  "Symlinks and their external targets are never followed",
];

/** Exclusions an operator may deliberately override for ordinary files. */
export const RECOVERY_DEFAULT_EXCLUSIONS: string[] = [
  "Dependency and build caches at any depth",
  "Environment files (`.env`, `.env.*`) except `.env.example`",
  "Private-key filenames and cloud credential files",
];

/** Default private Git object store; callers may configure a different root. */
export function defaultHistoryRoot(dataRoot: string): string {
  return join(resolve(dataRoot), "history");
}

/** Canonicalize existing ancestors so missing paths compare predictably. */
export async function canonicalForCompare(path: string): Promise<string> {
  const absolute = resolve(path);
  try {
    return await fs.realpath(absolute);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    const parent = dirname(absolute);
    if (parent === absolute) return absolute;
    return join(await canonicalForCompare(parent), basename(absolute));
  }
}

/** True when either root contains the other (equality included). */
export function pathOverlaps(a: string, b: string): boolean {
  return a === b || a.startsWith(b + sep) || b.startsWith(a + sep);
}

/**
 * Recovery is intentionally separate from search/index exclusions. `.git` and
 * app state are hard blocks; cache/secret names are defaults that a validated,
 * deliberate include may override for ordinary files.
 */
export function immutableRecoveryExclusionReason(path: string): string | null {
  const segments = path.split("/");
  for (const segment of segments) {
    if (segment.toLowerCase() === ".git") return "Git metadata";
    if (segment.startsWith(".agent-os-clone-"))
      return "Temporary clone staging";
    if (APP_STATE_SEGMENTS.has(segment)) return "Agent OS application state";
  }
  return null;
}

export function defaultRecoveryExclusionReason(path: string): string | null {
  const segments = path.split("/");
  const name = segments[segments.length - 1] ?? "";
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (CACHE_SEGMENTS.has(segment)) return "Dependency or build cache";
    if (segment === ".aws" && segments[i + 1] === "credentials")
      return "Cloud credential file";
  }
  if (SECRET_FILENAMES.has(name)) return "Environment or tool secret";
  if (name.startsWith(".env.") && name !== ".env.example")
    return "Environment secret";
  if (PRIVATE_KEY.test(name)) return "Private key";
  return null;
}

/** True when a validated include glob deliberately covers a path. */
export function includeMatches(path: string, glob: string): boolean {
  return (
    matchesGlob(path, glob) ||
    matchesGlob(path, glob.replace(/\/\*\*$/, "")) ||
    path === glob ||
    path.startsWith(glob.replace(/\/+$/, "") + "/")
  );
}

export function recoveryExclusionReason(
  path: string,
  includes: string[] = [],
): string | null {
  const immutable = immutableRecoveryExclusionReason(path);
  if (immutable) return immutable;
  const fallback = defaultRecoveryExclusionReason(path);
  if (!fallback) return null;
  return includes.some((glob) => includeMatches(path, glob)) ? null : fallback;
}

/** True when a validated include could select a descendant of this directory. */
export function includeMayMatchDescendant(
  path: string,
  includes: string[],
): boolean {
  if (immutableRecoveryExclusionReason(path)) return false;
  const parts = path.split("/");
  return includes.some((glob) => {
    const segments = glob.split("/");
    for (let index = 0; index < parts.length; index++) {
      if (index >= segments.length) return false;
      if (segments[index] === "**") return true;
      if (!matchesGlob(parts[index], segments[index])) return false;
    }
    return parts.length < segments.length || segments.includes("**");
  });
}

/** Index and recovery exclusions have deliberately separate intent. */
export function policyExclusion(
  path: string,
  policy: "index" | "recovery",
  workspaceExcludes?: string[],
): string | null {
  if (policy === "index") {
    if (path.split("/").some((part) => part.startsWith(".")))
      return "Hidden index path";
    return isExcluded(path, workspaceExcludes ?? INDEX_EXCLUDES)
      ? "Index exclusion"
      : null;
  }
  return recoveryExclusionReason(path);
}

/**
 * Path globs used by the index and the note tree. Deliberately small: `**`
 * spans segments, `*` spans one segment. Anything else is literal.
 */
export function matchesGlob(path: string, glob: string): boolean {
  const escaped = glob
    .split("/")
    .map((part) =>
      part === "**"
        ? ".*"
        : part
            .split("*")
            .map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
            .join("[^/]*"),
    )
    .join("/");
  return new RegExp("^" + escaped + "$").test(path);
}

export function isExcluded(path: string, excludes: string[]): boolean {
  return excludes.some(
    (glob) =>
      matchesGlob(path, glob) ||
      matchesGlob(path, glob.replace(/\/\*\*$/, "")) ||
      matchesGlob(path + "/", glob),
  );
}

/** Local calendar date, because a daily note follows the user's day. */
export function dailyPath(pattern: string, now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const path = pattern
    .replace(/YYYY/g, String(now.getFullYear()))
    .replace(/MM/g, pad(now.getMonth() + 1))
    .replace(/DD/g, pad(now.getDate()));
  const withDate = path.includes(date)
    ? path
    : path.replace(/\.md$/, `-${date}.md`);
  return withDate.replace(/\/{2,}/g, "/");
}

export async function loadWorkspace(
  dataRoot: string,
  override?: Partial<Workspace>,
): Promise<Workspace> {
  const file = join(dataRoot, "state", "workspace.json");
  let stored: Partial<Workspace> = {};
  try {
    stored = JSON.parse(await fs.readFile(file, "utf8")) as Partial<Workspace>;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const merged = { ...DEFAULT_WORKSPACE, ...stored, ...override };
  return {
    ...merged,
    root: resolve(merged.root ?? join(dataRoot, "workspace")),
    excludes: Array.isArray(merged.excludes)
      ? merged.excludes
      : DEFAULT_WORKSPACE.excludes,
  };
}

export async function saveWorkspace(
  dataRoot: string,
  workspace: Workspace,
): Promise<Workspace> {
  const file = join(dataRoot, "state", "workspace.json");
  await fs.mkdir(join(dataRoot, "state"), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, JSON.stringify(workspace, null, 2) + "\n");
  await fs.rename(temp, file);
  return workspace;
}
