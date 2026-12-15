/**
 * Regression checks for scripts/policy-check.mjs: each gate is exercised in a
 * throwaway git repo, so a deleted call or a widened rule fails here instead of
 * passing silently in CI. Run with `npm run policy:test`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const SCRIPT = resolve(import.meta.dirname, "policy-check.mjs");

function fixture() {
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
  write("docs/ui-map.md", "# map\n\n`App.tsx:1` draws the shell.\n");
  write("src/App.tsx", "export const App = 1;\n");
  write("docs/notes-deferred-features.md", "# Deferred\n");
  const root = commit("fixture root");
  return { dir, write, commit, root };
}

function check(dir, args, env = {}) {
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

test("ui-map fails when a cited file changes without the map in that commit", () => {
  const { dir, write, commit, root } = fixture();
  write("src/App.tsx", "export const App = 2;\n");
  commit("edit the shell");
  const run = check(dir, ["ui-map"], { POLICY_BASE: root });
  assert.equal(run.code, 1);
  assert.match(run.out, /without docs\/ui-map\.md in that commit/);
});

test("ui-map passes when the same commit updates the map", () => {
  const { dir, write, commit, root } = fixture();
  write("src/App.tsx", "export const App = 2;\n");
  write("docs/ui-map.md", "# map\n\n`App.tsx:2` draws the shell.\n");
  commit("edit the shell and the map");
  const run = check(dir, ["ui-map"], { POLICY_BASE: root });
  assert.equal(run.code, 0, run.out);
});

test("ui-map resolves a citation outside src, such as a spec", () => {
  const { dir, write, commit, root } = fixture();
  write("e2e/shell.spec.ts", "export const spec = 1;\n");
  write(
    "docs/ui-map.md",
    "# map\n\n`App.tsx:1` draws the shell, pinned by `e2e/shell.spec.ts`.\n",
  );
  commit("cite a spec");
  const run = check(dir, ["ui-map"], { POLICY_BASE: root });
  assert.equal(run.code, 0, run.out);
});
test("ui-map fails when the map cites a file that no longer exists", () => {
  const { dir, write, commit, root } = fixture();
  write("docs/ui-map.md", "# map\n\n`Gone.tsx:1` draws the shell.\n");
  commit("cite a deleted file");
  const run = check(dir, ["ui-map"], { POLICY_BASE: root });
  assert.equal(run.code, 1);
  assert.match(run.out, /no longer exist: Gone\.tsx/);
});

test("breaking fails for a body declaration without a register change", () => {
  const { dir, write, commit, root } = fixture();
  write("src/App.tsx", "export const App = 2;\n");
  commit(
    "refactor(shell): delete the strip\n\nBREAKING: no icon strip until the rail lands.",
  );
  const run = check(dir, ["breaking"], { POLICY_BASE: root });
  assert.equal(run.code, 1);
  assert.match(run.out, /does not touch docs\/notes-deferred-features\.md/);
});

test("breaking fails when the register only gains whitespace", () => {
  const { dir, write, commit, root } = fixture();
  write("docs/notes-deferred-features.md", "# Deferred\n\n");
  commit("BREAKING: the strip is gone");
  const run = check(dir, ["breaking"], { POLICY_BASE: root });
  assert.equal(run.code, 1);
  assert.match(run.out, /without adding an entry/);
});

test("breaking passes when the same commit records the capability", () => {
  const { dir, write, commit, root } = fixture();
  write(
    "docs/notes-deferred-features.md",
    "# Deferred\n\n- Icon strip removed; revisit with the rail.\n",
  );
  commit("BREAKING: the strip is gone");
  const run = check(dir, ["breaking"], { POLICY_BASE: root });
  assert.equal(run.code, 0, run.out);
});

test("prod passes only for a refusal that names the missing password", () => {
  const { dir, write } = fixture();
  write(
    "dist-server/server/index.js",
    'console.error("Refusing to serve a network app without authentication: set AGENT_OS_PASSWORD.");\nprocess.exit(1);\n',
  );
  assert.equal(check(dir, ["prod"]).code, 0);
});

test("prod fails for a non-zero exit without the auth message", () => {
  const { dir, write } = fixture();
  write("dist-server/server/index.js", 'throw new Error("boom");\n');
  const run = check(dir, ["prod"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /without the auth message/);
});

test("prod fails for a process that stays up", () => {
  const { dir, write } = fixture();
  write("dist-server/server/index.js", "setInterval(() => {}, 1000);\n");
  const run = check(dir, ["prod"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /did not exit within 500ms/);
});

test("an unknown base falls back to the tip commit and says so", () => {
  const { dir, write, commit, root } = fixture();
  write("src/App.tsx", "export const App = 2;\n");
  commit("edit the shell");
  const run = check(dir, ["ui-map"], { POLICY_BASE: "0".repeat(40) });
  assert.equal(run.code, 1, run.out);
  assert.match(run.out, /without docs\/ui-map\.md in that commit/);
});
