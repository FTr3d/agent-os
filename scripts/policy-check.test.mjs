/**
 * Regression checks for the gates behind scripts/policy-check.mjs: each gate is
 * exercised in a throwaway git repo, so a deleted call or a widened rule fails
 * here instead of passing silently in CI. Run with `npm run policy:test`.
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
  write("docs/ui-component-audit.md", audit());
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

const INVENTORY_HEAD = [
  "# UI component audit",
  "",
  "## Component inventory",
  "",
  "| Component | Origin | Detail | Reason |",
  "| --- | --- | --- | --- |",
];

function audit(rows = []) {
  return `${[...INVENTORY_HEAD, ...rows, "", "## Decision table", ""].join("\n")}\n`;
}

const WHY = "Registry primitive the app composes, kept where it is used.";

const row = (component, origin, detail = "imports a primitive", reason = WHY) =>
  `| ${component} | ${origin} | ${detail} | ${reason} |`;

const BADGE =
  'import { cn } from "@/lib/utils";\nexport const Badge = () => <span className={cn("b")} />;\n';
const GHOST = "export const Ghost = () => <div />;\n";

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
  write("tests/browser/shell.spec.ts", "export const spec = 1;\n");
  write(
    "docs/ui-map.md",
    "# map\n\n`App.tsx:1` draws the shell, pinned by `tests/browser/shell.spec.ts`.\n",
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
