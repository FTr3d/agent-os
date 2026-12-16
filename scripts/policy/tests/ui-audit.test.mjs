/** Regression checks for the `ui-audit` gate. */
import { test } from "node:test";
import assert from "node:assert/strict";

import { BADGE, GHOST, WHY, audit, check, fixture, row } from "./helpers.mjs";

test("ui-audit fails an undocumented component", () => {
  const { dir, write, commit } = fixture();
  write("src/components/ui/badge.tsx", BADGE);
  write("src/components/ui/ghost.tsx", GHOST);
  write("docs/ui-component-audit.md", audit([row("badge.tsx", "shadcn")]));
  commit("add two components, document one");
  const run = check(dir, ["ui-audit"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /ghost\.tsx has no row/);
});

test("ui-audit fails a stale row for a file that is gone", () => {
  const { dir, write, commit } = fixture();
  write("src/components/ui/badge.tsx", BADGE);
  write(
    "docs/ui-component-audit.md",
    audit([row("badge.tsx", "shadcn"), row("gone.tsx", "shadcn")]),
  );
  commit("document a component that is not there");
  const run = check(dir, ["ui-audit"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /gone\.tsx, which is not under/);
});

test("ui-audit fails a duplicate row", () => {
  const { dir, write, commit } = fixture();
  write("src/components/ui/badge.tsx", BADGE);
  write(
    "docs/ui-component-audit.md",
    audit([row("badge.tsx", "shadcn"), row("badge.tsx", "shadcn")]),
  );
  commit("document one component twice");
  const run = check(dir, ["ui-audit"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /two rows for badge\.tsx/);
});

test("ui-audit fails a row with no usable reason", () => {
  const { dir, write, commit } = fixture();
  write("src/components/ui/badge.tsx", BADGE);
  write(
    "docs/ui-component-audit.md",
    audit([row("badge.tsx", "shadcn", "imports", "")]),
  );
  commit("document a component without a reason");
  const run = check(dir, ["ui-audit"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /no usable reason/);
});

test("ui-audit fails a custom row without an exemption reason", () => {
  const { dir, write, commit } = fixture();
  write("src/components/ui/transition.tsx", GHOST);
  write(
    "docs/ui-component-audit.md",
    audit([row("transition.tsx", "custom", "motion", "")]),
  );
  commit("declare custom with no reason");
  const run = check(dir, ["ui-audit"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /custom without an exemption reason/);
});

test("ui-audit fails an origin outside the vocabulary", () => {
  const { dir, write, commit } = fixture();
  write("src/components/ui/badge.tsx", BADGE);
  write(
    "docs/ui-component-audit.md",
    audit([row("badge.tsx", "registry", "imports", WHY)]),
  );
  commit("declare an invented origin");
  const run = check(dir, ["ui-audit"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /declares origin "registry"/);
});

test("ui-audit passes when the same commit adds the row", () => {
  const { dir, write, commit, root } = fixture();
  write("src/components/ui/badge.tsx", BADGE);
  write("docs/ui-component-audit.md", audit([row("badge.tsx", "shadcn")]));
  commit("add badge and document it");
  const run = check(dir, ["ui-audit"], { POLICY_BASE: root });
  assert.equal(run.code, 0, run.out);
});

test("ui-audit is not repaired by a later documentation commit", () => {
  const { dir, write, commit, root } = fixture();
  write("src/components/ui/badge.tsx", BADGE);
  commit("add badge with no row");
  write("docs/ui-component-audit.md", audit([row("badge.tsx", "shadcn")]));
  commit("document badge afterwards");
  const run = check(dir, ["ui-audit"], { POLICY_BASE: root });
  assert.equal(run.code, 1);
  assert.match(run.out, /does not repair an earlier one/);
});
