/**
 * Pure fuzzy scorer for palette-style matching.
 *
 * `fuzzyScore(query, text)` returns null unless `query` is a case-insensitive
 * subsequence of `text`. Matches score higher when they are contiguous, sit at
 * word boundaries, and start early; longer texts lose a little ground so a
 * short exact hit outranks a sprawling one. An empty query matches everything
 * equally (score 0), which keeps unfiltered listings in caller-defined order.
 */

const WORD_BOUNDARIES = new Set([
  " ",
  "\t",
  "/",
  "\\",
  "-",
  "_",
  ".",
  "(",
  ")",
  "[",
  "]",
  "{",
  "}",
  ",",
  ":",
  ";",
  "'",
  '"',
  "`",
  "#",
  "@",
  "&",
  "+",
  "=",
]);

const MATCH_BASE = 10;
const WORD_START = 12;
const TEXT_START = 4;
const CONTIGUOUS = 8;
const GAP = 2;
const LEAD = 1;
const LEAD_CAP = 20;
const LENGTH = 0.01;

export function fuzzyScore(query: string, text: string): number | null {
  if (query.length === 0) return 0;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (q.length > t.length) return null;
  // prev[j] = best score for matching q[0..i] with q[i] placed on t[j].
  let prev: (number | null)[] = new Array(t.length).fill(null);
  let cur: (number | null)[] = new Array(t.length).fill(null);
  for (let i = 0; i < q.length; i++) {
    cur.fill(null);
    for (let j = 0; j < t.length; j++) {
      if (t[j] !== q[i]) continue;
      let bonus = MATCH_BASE;
      if (j === 0) bonus += TEXT_START;
      else if (WORD_BOUNDARIES.has(t[j - 1])) bonus += WORD_START;
      if (i === 0) {
        cur[j] = bonus - Math.min(j, LEAD_CAP) * LEAD;
        continue;
      }
      let best: number | null = null;
      for (let k = 0; k < j; k++) {
        const before = prev[k];
        if (before === null) continue;
        const gap = j - k - 1;
        const candidate = before + (gap === 0 ? CONTIGUOUS : -gap * GAP);
        if (best === null || candidate > best) best = candidate;
      }
      if (best !== null) cur[j] = best + bonus;
    }
    [prev, cur] = [cur, prev];
  }
  let best: number | null = null;
  for (const score of prev) {
    if (score !== null && (best === null || score > best)) best = score;
  }
  if (best === null) return null;
  return best - t.length * LENGTH;
}
