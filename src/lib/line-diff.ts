/**
 * A bounded line diff for review surfaces. Small inputs get an exact LCS
 * diff; anything above the line cap is reported as truncated instead of
 * blocking the UI on a quadratic scan.
 */
export type DiffKind = "context" | "add" | "remove";
export type DiffLine = { kind: DiffKind; text: string };
export type LineDiff = {
  lines: DiffLine[];
  added: number;
  removed: number;
  truncated: boolean;
};

export function lineDiff(before: string, after: string): LineDiff {
  const a = before.replace(/\r\n/g, "\n").split("\n");
  const b = after.replace(/\r\n/g, "\n").split("\n");
  if (a.length > 1500 || b.length > 1500)
    return { lines: [], added: 0, removed: 0, truncated: true };

  const width = b.length + 1;
  const dp = new Int32Array((a.length + 1) * width);
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i * width + j] =
        a[i - 1] === b[j - 1]
          ? dp[(i - 1) * width + j - 1] + 1
          : Math.max(dp[(i - 1) * width + j], dp[i * width + j - 1]);

  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  let i = a.length;
  let j = b.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      lines.push({ kind: "context", text: a[i - 1] });
      i--;
      j--;
    } else if (
      j > 0 &&
      (i === 0 || dp[i * width + j - 1] >= dp[(i - 1) * width + j])
    ) {
      lines.push({ kind: "add", text: b[j - 1] });
      added++;
      j--;
    } else {
      lines.push({ kind: "remove", text: a[i - 1] });
      removed++;
      i--;
    }
  }
  lines.reverse();
  return { lines, added, removed, truncated: false };
}
