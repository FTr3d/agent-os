/** Regression checks for the `breaking` gate. */
import { test } from "node:test";
import assert from "node:assert/strict";

import { check, fixture } from "./helpers.mjs";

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

test("breaking ignores a body line that merely begins with the word", () => {
  const { dir, write, commit, root } = fixture();
  write("src/App.tsx", "export const App = 2;\n");
  commit(
    "docs: describe the breaking-register obligation\n\nBREAKING-register obligation.",
  );
  const run = check(dir, ["breaking"], { POLICY_BASE: root });
  assert.equal(run.code, 0);
  assert.match(run.out, /no BREAKING declaration/);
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
