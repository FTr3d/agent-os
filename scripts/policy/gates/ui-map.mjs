import { readFileSync } from "node:fs";

import { commits, filesIn } from "../lib/git.mjs";
import { fail, ok } from "../lib/report.mjs";
import { walk } from "../lib/source.mjs";

const MAP = "docs/ui-map.md";

/** `App.tsx:946–963` and `` `src/styles/styles.css` `` both count as a citation. */
function citedFiles() {
  const tokens = new Set();
  for (const match of readFileSync(MAP, "utf8").matchAll(
    /`([A-Za-z0-9_./-]+\.(?:tsx?|css))(?::[0-9–-]+)?`/g,
  )) {
    tokens.add(match[1]);
  }
  // the map cites both repo-relative (`src/styles/styles.css`) and component-relative
  // (`ui/workspace-menu.tsx`) paths, and may cite a spec or a doc; resolve any
  // citation by suffix anywhere in the repo
  const sources = walk(".").map((path) =>
    path.replace(/^\.\//, "").split("\\").join("/"),
  );
  const matches = (token, path) => path === token || path.endsWith(`/${token}`);
  const missing = [...tokens].filter(
    (token) => !sources.some((path) => matches(token, path)),
  );
  return {
    count: tokens.size,
    missing,
    cites: (path) =>
      sources.some((source) => source === path) &&
      [...tokens].some((token) => matches(token, path)),
  };
}

export function checkUiMap({ base, head }) {
  const { count, missing, cites } = citedFiles();
  if (missing.length) {
    fail(
      `ui-map: the map cites files that no longer exist: ${missing.join(", ")}`,
    );
  } else {
    ok(`ui-map: all ${count} cited files exist`);
  }

  const reviewed = [];
  for (const commit of commits(base, head)) {
    const files = filesIn(commit.sha);
    const drifted = files.filter(
      (path) => path.startsWith("src/") && cites(path),
    );
    if (!drifted.length) continue;
    if (files.includes(MAP)) continue;
    reviewed.push(commit.sha);
    // shortcut: matches by filename, so an unrelated edit to a cited file also trips
    // this; the fix is to review the map, not to widen the check.
    fail(
      `ui-map: ${drifted.join(", ")} changed in ${commit.sha.slice(0, 7)} without ${MAP} ` +
        "in that commit. Update the affected surface table in the same commit — or bump the " +
        "map's Date line there if nothing visible changed.",
    );
  }
  if (!reviewed.length)
    ok("ui-map: every cited-file edit in the range updated the map");
}
