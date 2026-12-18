/**
 * Shared throwaway-repository fixtures for the policy gate tests. Each gate test
 * runs the real CLI in a temp repo, so a deleted call or widened rule fails here
 * instead of passing silently in CI.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const SCRIPT = resolve(import.meta.dirname, "../index.mjs");

export function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "policy-fixture-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.email", "fixture@example.com");
  git("config", "user.name", "fixture");
  const write = (path, body) => {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), body);
  };
  const commit = (message) => {
    git("add", "-A");
    git("commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  write(
    "docs/Screens/Screens Map.md",
    "# map\n\n`App.tsx:1` draws the shell.\n",
  );
  write("src/App.tsx", "export const App = 1;\n");
  write("docs/Deferrals.md", "# Deferred\n");
  write("docs/Design/Components.md", audit());
  const root = commit("fixture root");
  return { dir, write, commit, root };
}

export function check(dir, args, env = {}) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: dir,
    encoding: "utf8",
    timeout: 30000,
    env: {
      ...process.env,
      POLICY_BASE: "",
      POLICY_PROD_TIMEOUT_MS: "500",
      ...env,
    },
  });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

const INVENTORY_HEAD = [
  "# UI component audit",
  "",
  "## Component inventory",
  "",
  "| Component | Origin | Detail | Reason |",
  "| --- | --- | --- | --- |",
];

export function audit(rows = []) {
  return `${[...INVENTORY_HEAD, ...rows, "", "## Decision table", ""].join("\n")}\n`;
}

export const WHY =
  "Registry primitive the app composes, kept where it is used.";

export const row = (
  component,
  origin,
  detail = "imports a primitive",
  reason = WHY,
) => `| ${component} | ${origin} | ${detail} | ${reason} |`;

export const BADGE =
  'import { cn } from "@/lib/utils";\nexport const Badge = () => <span className={cn("b")} />;\n';
export const GHOST = "export const Ghost = () => <div />;\n";
