/** Git helpers for the commit-range policy gates. */
import { execFileSync } from "node:child_process";

export const git = (args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 26 }).trim();

export const run = (command, args) => {
  try {
    execFileSync(command, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

export const hasParent = (sha) =>
  run("git", ["rev-parse", "--verify", "-q", `${sha}^1`]);

/** Files a commit touches, diffed against its first parent so merges are explicit. */
export function filesIn(sha) {
  return hasParent(sha)
    ? git(["diff", "--name-only", `${sha}^1`, sha])
        .split("\n")
        .filter(Boolean)
    : git(["show", "--name-only", "--format=", sha])
        .split("\n")
        .filter(Boolean);
}

/** Lines one commit adds to a path — tells a register entry from a touched file. */
export function addedLines(sha, path) {
  const range = hasParent(sha) ? [`${sha}^1`, sha] : [sha];
  return git(["diff", "--unified=0", ...range, "--", path])
    .split("\n")
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .map((line) => line.slice(1).trim());
}

/** Lines one commit removes from a path — deleting a row is an inventory update too. */
export function removedLines(sha, path) {
  const range = hasParent(sha) ? [`${sha}^1`, sha] : [sha];
  return git(["diff", "--unified=0", ...range, "--", path])
    .split("\n")
    .filter((line) => line.startsWith("-") && !line.startsWith("---"))
    .map((line) => line.slice(1).trim());
}

/**
 * Paths a commit adds, deletes, renames or copies, with both sides of a rename.
 * A plain edit is not a change to the set of files, so it does not appear here.
 */
export function fileSetChanges(sha) {
  const raw = hasParent(sha)
    ? git(["diff", "--name-status", `${sha}^1`, sha])
    : git(["show", "--name-status", "--format=", sha]);
  return raw
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      const [status, ...paths] = line.split("\t");
      return /^[ADRC]/.test(status) ? paths : [];
    });
}

export function commits(base, head) {
  return git(["log", "--format=%H%x1f%B%x1e", `${base}..${head}`])
    .split("\x1e")
    .map((record) => record.replace(/^\n/, ""))
    .filter(Boolean)
    .map((record) => {
      const [sha, message] = record.split("\x1f");
      return { sha: sha.trim(), message: (message ?? "").trim() };
    });
}

/** Tip commit when no usable base is supplied; an unreachable base is reported, not hidden. */
export function diffRange() {
  const head = git(["rev-parse", "HEAD"]);
  const tip = () => {
    try {
      return git(["rev-parse", "HEAD~1"]);
    } catch {
      return head;
    }
  };
  const supplied = (process.env.POLICY_BASE ?? "").trim();
  if (supplied && !/^0+$/.test(supplied)) {
    if (!run("git", ["cat-file", "-e", `${supplied}^{commit}`])) {
      run("git", ["fetch", "--no-tags", "--quiet", "origin", supplied]);
    }
    if (run("git", ["cat-file", "-e", `${supplied}^{commit}`])) {
      return { base: supplied, head };
    }
    console.log(
      `note: base ${supplied.slice(0, 7)} is not in this clone (force-push?); tip commit only`,
    );
  }
  // shortcut: an unknown base (first push of a branch) checks the tip commit
  // only; pull requests and later pushes diff against their real base.
  return { base: tip(), head };
}
