/** Regression checks for the `ui-map` gate. */
import { test } from "node:test";
import assert from "node:assert/strict";

import { check, fixture } from "./helpers.mjs";

test("ui-map fails when a cited file changes without the map in that commit", () => {
  const { dir, write, commit, root } = fixture();
  write("src/App.tsx", "export const App = 2;\n");
  commit("edit the shell");
  const run = check(dir, ["ui-map"], { POLICY_BASE: root });
  assert.equal(run.code, 1);
  assert.match(run.out, /without a docs\/Screens\/ map update in that commit/);
});

test("ui-map passes when the same commit updates the map", () => {
  const { dir, write, commit, root } = fixture();
  write("src/App.tsx", "export const App = 2;\n");
  write(
    "docs/Screens/Screens Map.md",
    "# map\n\n`App.tsx:2` draws the shell.\n",
  );
  commit("edit the shell and the map");
  const run = check(dir, ["ui-map"], { POLICY_BASE: root });
  assert.equal(run.code, 0, run.out);
});

test("ui-map resolves a citation outside src, such as a spec", () => {
  const { dir, write, commit, root } = fixture();
  write("tests/browser/shell.spec.ts", "export const spec = 1;\n");
  write(
    "docs/Screens/Screens Map.md",
    "# map\n\n`App.tsx:1` draws the shell, pinned by `tests/browser/shell.spec.ts`.\n",
  );
  commit("cite a spec");
  const run = check(dir, ["ui-map"], { POLICY_BASE: root });
  assert.equal(run.code, 0, run.out);
});

test("ui-map fails when the map cites a file that no longer exists", () => {
  const { dir, write, commit, root } = fixture();
  write(
    "docs/Screens/Screens Map.md",
    "# map\n\n`Gone.tsx:1` draws the shell.\n",
  );
  commit("cite a deleted file");
  const run = check(dir, ["ui-map"], { POLICY_BASE: root });
  assert.equal(run.code, 1);
  assert.match(run.out, /no longer exist: Gone\.tsx/);
});

test("an unknown base falls back to the tip commit and says so", () => {
  const { dir, write, commit } = fixture();
  write("src/App.tsx", "export const App = 2;\n");
  commit("edit the shell");
  const run = check(dir, ["ui-map"], { POLICY_BASE: "0".repeat(40) });
  assert.equal(run.code, 1, run.out);
  assert.match(run.out, /without a docs\/Screens\/ map update in that commit/);
});
