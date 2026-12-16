/** Regression checks for the `ui-imports` gate. */
import { test } from "node:test";
import assert from "node:assert/strict";

import { check, fixture } from "./helpers.mjs";

test("ui-imports fails for a direct import of the npm cn package", () => {
  const { dir, write } = fixture();
  write("src/thing.ts", 'import { cn } from "cn";\nexport const x = cn;\n');
  const run = check(dir, ["ui-imports"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /imports from "cn"/);
});

test("ui-imports fails for an aliased or namespace import of cn", () => {
  const { dir, write } = fixture();
  write(
    "src/alias.ts",
    'import { cn as join } from "cn";\nexport const x = join;\n',
  );
  write("src/star.ts", 'import * as cn from "cn";\nexport const x = cn;\n');
  const run = check(dir, ["ui-imports"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /src\/alias\.ts/);
  assert.match(run.out, /src\/star\.ts/);
});

test("ui-imports fails for a re-export of the npm cn package", () => {
  const { dir, write } = fixture();
  write("src/re.ts", 'export { cn } from "cn";\n');
  const run = check(dir, ["ui-imports"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /src\/re\.ts/);
});

test("ui-imports fails when package.json declares cn", () => {
  const { dir, write } = fixture();
  write("package.json", JSON.stringify({ devDependencies: { cn: "^1.0.0" } }));
  const run = check(dir, ["ui-imports"]);
  assert.equal(run.code, 1);
  assert.match(run.out, /declares "cn" in devDependencies/);
});

test("ui-imports passes for the local cn util", () => {
  const { dir, write } = fixture();
  write(
    "src/thing.tsx",
    'import { cn } from "@/lib/utils";\nexport const x = cn("a");\n',
  );
  const run = check(dir, ["ui-imports"]);
  assert.equal(run.code, 0, run.out);
});
