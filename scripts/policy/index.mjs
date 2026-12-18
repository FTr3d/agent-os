#!/usr/bin/env node
/**
 * The AGENTS.md rules that are checkable without the test suite. Each gate lives
 * in its own module under scripts/policy/gates/; this file selects and runs them.
 *
 *   ui-map     docs/Screens/ map docs cite only files that exist, and a commit
 *              that edits a file the map cites also updates the map in that same commit.
 *   breaking   a commit declaring `BREAKING` (subject prefix or a body line)
 *              adds an entry to the deferral register in that same commit.
 *   ui-imports no src file imports `cn` from the npm package "cn", and
 *              package.json does not declare one.
 *   ui-origin  every file under src/components/ui/ declares a known origin in
 *              the inventory table in docs/Design/Components.md.
 *   ui-audit   that inventory has exactly one row per file, each with a real
 *              reason, and a commit adding, removing or renaming a component
 *              updates the table in that same commit.
 *   prod       a production build refuses to start without AGENT_OS_PASSWORD.
 *
 * Usage: node scripts/policy/index.mjs [ui-map] [breaking] [ui-imports]
 *        [ui-origin] [ui-audit] [prod]
 * Diff range: POLICY_BASE (CI passes the PR base SHA or the push before-SHA);
 * otherwise the tip commit. These are presence checks: they cannot tell whether
 * a map table or a register entry is accurate, only that one was written.
 */
import { diffRange } from "./lib/git.mjs";
import { failures } from "./lib/report.mjs";
import { checkUiMap } from "./gates/ui-map.mjs";
import { checkBreaking } from "./gates/breaking.mjs";
import { checkUiImports } from "./gates/ui-imports.mjs";
import { checkUiOrigin } from "./gates/ui-origin.mjs";
import { checkUiAudit } from "./gates/ui-audit.mjs";
import { checkProd } from "./gates/prod.mjs";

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
