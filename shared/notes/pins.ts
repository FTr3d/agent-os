/**
 * Pinned-property limits (spec §5.5).
 *
 * Up to four frontmatter keys can be pinned per note. Pinning is UI state —
 * Q2 puts it in the sidecar, never in the note — so this module holds only the
 * shape rule shared by the sidecar writer (server) and the stack's controls
 * (client).
 */
export const MAX_PINNED_KEYS = 4;

/**
 * Structural normalization for a pinned-key list: strings only, first
 * occurrence wins, capped at MAX_PINNED_KEYS. It never throws — the sidecar is
 * throwaway by contract (Q2), so a corrupt entry is dropped rather than
 * failing the read of a note.
 */
export function normalizePinnedKeys(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== "string") continue;
    if (raw.trim() === "" || /[\r\n]/.test(raw)) continue;
    if (out.includes(raw)) continue;
    out.push(raw);
    if (out.length === MAX_PINNED_KEYS) break;
  }
  return out;
}
