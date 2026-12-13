/**
 * Workspace path globs, shared so the client can reason about a tier rule's
 * reach with exactly the matcher the server resolves it with.
 *
 * `**` spans path separators; `*` stays inside one segment; everything else is
 * literal. A pattern is anchored at both ends.
 */
export function matchesGlob(path: string, glob: string): boolean {
  const escaped = glob
    .split("/")
    .map((part) =>
      part === "**"
        ? ".*"
        : part
            .split("*")
            .map((piece) => piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
            .join("[^/]*"),
    )
    .join("/");
  return new RegExp("^" + escaped + "$").test(path);
}
