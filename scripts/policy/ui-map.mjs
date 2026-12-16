import { MAP, citedFiles, commits, fail, filesIn, ok } from "./lib.mjs";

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
