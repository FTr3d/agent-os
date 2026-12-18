import {
  AUDIT,
  INVENTORY,
  ORIGINS,
  UI_DIR,
  inventory,
  uiComponentFiles,
} from "../lib/inventory.mjs";
import {
  addedLines,
  commits,
  fileSetChanges,
  filesIn,
  removedLines,
} from "../lib/git.mjs";
import { fail, ok } from "../lib/report.mjs";

const ROW = /^\|\s*[A-Za-z0-9_.-]+\.(?:tsx|ts)\s*\|/;

export function checkUiAudit({ base, head }) {
  const rows = inventory();
  if (!rows) {
    return fail(
      `ui-audit: ${AUDIT} is missing or has no "${INVENTORY}" table. One row per ` +
        "file under src/components/ui/ — | Component | Origin | Detail | Reason |.",
    );
  }
  const files = uiComponentFiles();
  const seen = new Map();
  let failed = 0;
  for (const row of rows) {
    if (!row.component) {
      failed += 1;
      fail(`ui-audit: ${AUDIT}:${row.line} has an empty Component cell`);
      continue;
    }
    if (seen.has(row.component)) {
      failed += 1;
      fail(
        `ui-audit: ${AUDIT} has two rows for ${row.component} (lines ` +
          `${seen.get(row.component).line} and ${row.line}); keep exactly one.`,
      );
      continue;
    }
    seen.set(row.component, row);
    if (!files.includes(row.component)) {
      failed += 1;
      fail(
        `ui-audit: ${AUDIT}:${row.line} documents ${row.component}, which is not under ` +
          `${UI_DIR}/. Remove the stale row.`,
      );
    }
    if (!ORIGINS.includes(row.origin)) {
      failed += 1;
      fail(
        `ui-audit: ${row.component} declares origin "${row.origin}"; expected one of ` +
          `${ORIGINS.join(", ")}.`,
      );
    }
    if (row.origin === "custom" && !row.reason) {
      failed += 1;
      fail(
        `ui-audit: ${row.component} is custom without an exemption reason. Say what ` +
          "neither registry supplies and where to revisit it.",
      );
    } else if (row.reason.length < 20) {
      failed += 1;
      fail(
        `ui-audit: ${row.component} has no usable reason (${row.reason.length} chars, ` +
          "20 minimum). Record why this component exists.",
      );
    }
  }
  for (const file of files) {
    if (seen.has(file)) continue;
    failed += 1;
    fail(
      `ui-audit: ${UI_DIR}/${file} has no row in the "${INVENTORY}" table in ${AUDIT}.`,
    );
  }
  if (!failed)
    ok(
      `ui-audit: ${files.length} component files, one row and one reason each`,
    );

  let recorded = 0;
  for (const commit of commits(base, head)) {
    const changed = fileSetChanges(commit.sha);
    const touched = changed.filter((path) => path.startsWith(`${UI_DIR}/`));
    if (!touched.length) continue;
    recorded += 1;
    const records =
      addedLines(commit.sha, AUDIT).some((line) => ROW.test(line)) ||
      removedLines(commit.sha, AUDIT).some((line) => ROW.test(line));
    if (filesIn(commit.sha).includes(AUDIT) && records) continue;
    fail(
      `ui-audit: ${commit.sha.slice(0, 7)} adds, removes or renames ${touched.join(", ")} ` +
        `without changing the "${INVENTORY}" table in that same commit. A later ` +
        "documentation commit does not repair an earlier one — amend or rebase.",
    );
  }
  if (recorded) {
    ok(
      `ui-audit: ${recorded} commit(s) changing ${UI_DIR}/ updated the inventory`,
    );
  }
}
