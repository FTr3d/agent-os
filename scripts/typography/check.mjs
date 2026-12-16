#!/usr/bin/env node
/**
 * The AGENTS.md type floor, checkable from the source:
 *
 *   "Type floor: 11px labels, 12px body; body prose 15–16px at 1.6–1.7 line
 *    height."
 *
 * Only the floor is a static fact. Prose size and line height depend on the
 * cascade (`.cm-scroller` inherits into `.cm-content`, a preview paragraph is
 * `1em` of 16px), so `tests/browser/typography.spec.ts` measures those in Chromium and
 * this gate keeps every literal declaration at or above 11px.
 *
 * Where declarations are read from — both places the app writes CSS:
 *
 *   src/**\/*.css                    plain stylesheets
 *   src/**\/*.{ts,tsx}               CSS built in template literals, e.g.
 *                                    `src/components/notes/propsCss.ts` and
 *                                    `src/components/notes/PageIdentity.tsx`
 *
 * A `font-size:` inside a comment is not a declaration, so block comments and
 * whole-line `//` comments are blanked first. Line comments are recognised only
 * at the start of a line (ignoring indentation): `https://…` in a string stays
 * intact, and a trailing `// 10px` after code is scanned — which can only ever
 * report a declaration, never hide one.
 *
 * `rem` and `em` are converted against a 16px root, per the floor's own unit
 * (`0.6875rem` = 11px). `em` is relative to the parent in CSS, but nothing in
 * `src/` sets one below 1em, so the root conversion is the strict reading.
 *
 * Not covered: React `style={{ fontSize: … }}` objects (one in `src/`, the
 * editor's 15px) and `var(--text-*)` indirection — a `font-size: var(--text-xs)`
 * passes this gate because the token itself is not a `font-size` declaration.
 * The token table is four lines (`src/styles/tokens.css`: `--text-xs: 11px`), and
 * `tests/browser/typography.spec.ts` reads what the cascade produced.
 *
 * Usage: node scripts/typography/check.mjs [root]   (root defaults to ".")
 * Exit: 0 with an `ok` line, or 1 with one FAIL line per violation.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";

const FLOOR_PX = 11;
const ROOT_PX = 16;
const DECLARATION = /font-size\s*:\s*([0-9]*\.?[0-9]+)(px|rem|em)\b/g;
const SOURCE = /\.(?:css|ts|tsx)$/;
const SKIP = new Set([
  "node_modules",
  ".git",
  "dist",
  "dist-server",
  "coverage",
]);

const root = (process.argv[2] ?? ".").replace(/\/+$/, "") || ".";
const source = join(root, "src");

if (!existsSync(source)) {
  console.log(`FAIL typography: no ${source}/ directory to scan`);
  process.exit(1);
}

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !SKIP.has(entry.name))
    .flatMap((entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory() ? walk(path) : [path];
    });

/** Comment bodies become spaces so every match keeps its original line. */
function withoutComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "))
    .replace(/^[ \t]*\/\/[^\n]*/gm, (comment) =>
      comment.replace(/[^\n]/g, " "),
    );
}

const lineOf = (text, index) => {
  let line = 1;
  for (let at = text.indexOf("\n"); at !== -1 && at < index;) {
    line += 1;
    at = text.indexOf("\n", at + 1);
  }
  return line;
};

let scannedFiles = 0;
let declarations = 0;
const violations = [];

for (const file of walk(source)) {
  if (!SOURCE.test(file)) continue;
  scannedFiles += 1;
  const text = withoutComments(readFileSync(file, "utf8"));
  const shown = file.split(sep).join("/");
  for (const match of text.matchAll(DECLARATION)) {
    const value = Number.parseFloat(match[1]);
    const unit = match[2];
    const px = unit === "px" ? value : value * ROOT_PX;
    declarations += 1;
    if (px >= FLOOR_PX) continue;
    const amount = unit === "px" ? `${value}px` : `${px}px (${value}${unit})`;
    violations.push(
      `FAIL typography: ${shown}:${lineOf(text, match.index)} ${amount} is below the ${FLOOR_PX}px floor`,
    );
  }
}

if (scannedFiles === 0) {
  console.log(`FAIL typography: no .css/.ts/.tsx file under ${source}/`);
  process.exit(1);
}

if (violations.length) {
  for (const failure of violations) console.log(failure);
  console.error(`\n${violations.length} typography violation(s).`);
  process.exit(1);
}

console.log(
  `ok   typography: ${declarations} font-size declaration(s) in ${scannedFiles} file(s), all at or above ${FLOOR_PX}px`,
);
