import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { commits, filesIn } from "../lib/git.mjs";
import { fail, ok } from "../lib/report.mjs";
import { walk } from "../lib/source.mjs";

/** The screens map is split by screen; every doc under this folder is the map. */
const MAP_DIR = "docs/Screens";
const MAP = "docs/Screens/Screens Map.md";

function mapFiles(dir = MAP_DIR) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name).split("\\").join("/");
    if (entry.isDirectory()) out.push(...mapFiles(path));
    else if (entry.isFile() && path.endsWith(".md")) out.push(path);
  }
  return out;
}

/** `App.tsx:946–963` and `` `src/styles/styles.css` `` both count as a citation. */
function citedFiles() {
  const tokens = new Set();
  const files = mapFiles();
  if (!files.length) fail(`ui-map: ${MAP} is missing`);
  for (const file of files) {
    for (const match of readFileSync(file, "utf8").matchAll(
      /`([A-Za-z0-9_./-]+\.(?:tsx?|css))(?::[0-9–-]+)?`/g,
    )) {
      tokens.add(match[1]);
    }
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

const isMapDoc = (path) =>
  path.startsWith(`${MAP_DIR}/`) && path.endsWith(".md");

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
    if (files.some(isMapDoc)) continue;
    reviewed.push(commit.sha);
    // shortcut: matches by filename, so an unrelated edit to a cited file also trips
    // this; the fix is to review the map, not to widen the check.
    fail(
      `ui-map: ${drifted.join(", ")} changed in ${commit.sha.slice(0, 7)} without a ${MAP_DIR}/ map update in that commit. ` +
        "Update the affected screen table in the same commit — or bump the " +
        "map's Date line there if nothing visible changed.",
    );
  }
  if (!reviewed.length)
    ok("ui-map: every cited-file edit in the range updated the map");
}
