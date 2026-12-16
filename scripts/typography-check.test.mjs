/**
 * Regression checks for scripts/typography-check.mjs: each case is a throwaway
 * tree with one declaration in it, so a gate that stops reading CSS, or stops
 * reading the template literals that build CSS, fails here instead of passing
 * silently in CI. Run with `node --test scripts/typography-check.test.mjs`
 * (the npm script and CI wiring land with the pipeline change).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const SCRIPT = resolve(import.meta.dirname, "typography-check.mjs");

/** One fixture tree, one file (`src/<name>`) holding `body`. */
function fixture(name, body) {
  const root = mkdtempSync(join(tmpdir(), "typography-fixture-"));
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", name), body);
  return root;
}

function check(root) {
  const result = spawnSync(process.execPath, [SCRIPT, root], {
    encoding: "utf8",
    timeout: 30000,
  });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

const rule = (declaration) => `.x {\n  ${declaration}\n}\n`;

test("a 10px declaration fails", () => {
  const run = check(fixture("small.css", rule("font-size: 10px;")));
  assert.equal(run.code, 1);
  assert.match(
    run.out,
    /FAIL typography: .*src\/small\.css:2 10px is below the 11px floor/,
  );
});

test("a 10.5px declaration fails", () => {
  const run = check(fixture("half.css", rule("font-size: 10.5px;")));
  assert.equal(run.code, 1);
  assert.match(run.out, /10\.5px is below the 11px floor/);
});

test("an 11px declaration passes", () => {
  const run = check(fixture("floor.css", rule("font-size: 11px;")));
  assert.equal(run.code, 0, run.out);
  assert.match(
    run.out,
    /^ok {3}typography: 1 font-size declaration\(s\) in 1 file/,
  );
});

test("a 12px declaration passes", () => {
  const run = check(fixture("body.css", rule("font-size: 12px;")));
  assert.equal(run.code, 0, run.out);
});

test("rem and em are read against a 16px root", () => {
  const below = check(fixture("rem.css", rule("font-size: 0.6rem;")));
  assert.equal(below.code, 1);
  assert.match(below.out, /9\.6px \(0\.6rem\) is below the 11px floor/);

  const at = check(fixture("exact.css", rule("font-size: 0.6875rem;")));
  assert.equal(at.code, 0, at.out);
});

test("a font-size inside a comment is not a declaration", () => {
  const body = [
    "/* legacy:",
    "  font-size: 9px;",
    "*/",
    "// font-size: 8px;",
    rule("/* raised for the 11px floor */ font-size: 11px;"),
  ].join("\n");
  const run = check(fixture("commented.css", body));
  assert.equal(run.code, 0, run.out);
  // the parser still saw the live declaration — a gate that reads nothing
  // would also exit 0, so the count is part of the assertion
  assert.match(run.out, /1 font-size declaration\(s\)/);
});

test("a sub-11px declaration inside a .ts template literal fails", () => {
  const body = [
    "export const css = `",
    ".props-hint {",
    "  color: var(--muted); font-size: 9px;",
    "}",
    "`;",
    "",
  ].join("\n");
  const run = check(fixture("propsCss.ts", body));
  assert.equal(run.code, 1);
  assert.match(
    run.out,
    /FAIL typography: .*src\/propsCss\.ts:3 9px is below the 11px floor/,
  );
});

test("a React style object is outside the declarations this gate reads", () => {
  const body = [
    "export const Row = () => (",
    '  <div style={{ fontSize: "10px" }} />',
    ");",
    "",
  ].join("\n");
  const run = check(fixture("Row.tsx", body));
  // `fontSize: "10px"` is not a `font-size:` declaration, so the px gate does
  // not claim to cover React style objects — the boundary is recorded here
  // rather than assumed. `src/` holds one such object (the editor's 15px
  // `.cm-scroller`), and tests/browser/typography.spec.ts reads it rendered.
  assert.equal(run.code, 0, run.out);
});
