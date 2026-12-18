import { addedLines, commits, filesIn } from "../lib/git.mjs";
import { fail, ok } from "../lib/report.mjs";

const REGISTER = "docs/notes-deferred-features.md";

export function checkBreaking({ base, head }) {
  // A declaration is the word alone or followed by a colon/space, not any line
  // that merely begins with it: "BREAKING-register obligation." is prose.
  const declared = commits(base, head).filter((commit) =>
    /^\s*BREAKING(?:[:\s]|$)/m.test(commit.message),
  );
  if (!declared.length)
    return ok("breaking: no BREAKING declaration in this range");

  let failed = 0;
  for (const commit of declared) {
    const where = `"${commit.message.split("\n")[0]}" (${commit.sha.slice(0, 7)})`;
    if (!filesIn(commit.sha).includes(REGISTER)) {
      failed += 1;
      fail(
        `breaking: ${where} does not touch ${REGISTER}. A later documentation commit does ` +
          "not repair an earlier one — amend or rebase. Record what capability leaves and its revisit point.",
      );
    } else if (
      !addedLines(commit.sha, REGISTER).some((line) => line.length >= 20)
    ) {
      failed += 1;
      fail(
        `breaking: ${where} touches ${REGISTER} without adding an entry naming the lost ` +
          "capability and its revisit point.",
      );
    }
  }
  if (!failed)
    ok(
      `breaking: ${declared.length} BREAKING declaration(s) recorded in the register`,
    );
}
