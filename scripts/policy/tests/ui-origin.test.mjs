/** Regression checks for the `ui-origin` gate. */
import { test } from "node:test";
import assert from "node:assert/strict";

import { BADGE, WHY, audit, check, fixture, row } from "./helpers.mjs";

test("ui-origin passes for a documented native-element shadcn component", () => {
  const { dir, write, commit } = fixture();
  write(
    "src/components/ui/input.tsx",
    'import { cn } from "@/lib/utils";\nexport const Input = () => <input className={cn("x")} />;\n',
  );
  write(
    "docs/ui-component-audit.md",
    audit([
      row(
        "input.tsx",
        "shadcn",
        "native input styled with cn",
        "Registry input is a native element by design.",
      ),
    ]),
  );
  commit("add input");
  const run = check(dir, ["ui-origin"]);
  assert.equal(run.code, 0, run.out);
});

test("ui-origin fails a shadcn claim that composes foreign components", () => {
  const { dir, write, commit } = fixture();
  write(
    "src/components/ui/transition.tsx",
    'import { AnimatePresence } from "motion/react";\nexport const T = () => <AnimatePresence />;\n',
  );
  write(
    "docs/ui-component-audit.md",
    audit([row("transition.tsx", "shadcn", "motion", WHY)]),
  );
  commit("add transition");
  const run = check(dir, ["ui-origin"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /claims shadcn/);
});

test("ui-origin fails a component with no declared origin", () => {
  const { dir, write, commit } = fixture();
  write("src/components/ui/badge.tsx", BADGE);
  commit("add badge without a row");
  const run = check(dir, ["ui-origin"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /badge\.tsx declares no origin/);
});
