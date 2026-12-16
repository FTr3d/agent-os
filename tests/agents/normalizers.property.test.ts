import { expect, test } from "vitest";
import fc from "fast-check";
import { validateWorkspacePath } from "../../domain/workspace/files.js";
import { resolveObsidianNote } from "../../src/components/notes/NotePreview";
import { sanitizeMarkdownUrl } from "../../src/components/notes/NotePreview";
import { isSafeNotePath } from "../../src/app/navigation";

const NOTE_PATHS = [
  "Plan.md",
  "Projects/Plan.md",
  "Daily/Today.md",
  "Notes/a.md",
  "Notes/b.md",
  "Archive/2026/Plan.md",
];

test("validateWorkspacePath never accepts an escaping, hidden or control path", () => {
  fc.assert(
    fc.property(fc.string(), (value) => {
      let path: string;
      try {
        path = validateWorkspacePath(value);
      } catch {
        return;
      }
      expect(path.startsWith("/")).toBe(false);
      expect(path.includes("\\")).toBe(false);
      expect(path.includes(":")).toBe(false);
      expect(path).not.toMatch(/[\u0000-\u001f\u007f]/);
      const segments = path.split("/");
      expect(segments).not.toContain("");
      expect(segments).not.toContain(".");
      expect(segments).not.toContain("..");
      for (const segment of segments) {
        expect(segment.length).toBeLessThanOrEqual(255);
        expect(segment.startsWith(".")).toBe(false);
        expect(["__proto__", "constructor", "prototype"]).not.toContain(
          segment,
        );
      }
    }),
    { numRuns: 300 },
  );
});

test("sanitizeMarkdownUrl never returns an active scheme or protocol-relative URL", () => {
  fc.assert(
    fc.property(fc.string(), (value) => {
      const url = sanitizeMarkdownUrl(value);
      if (!url) return;
      expect(url.startsWith("//")).toBe(false);
      expect(url).not.toMatch(/[\u0000-\u001f\u007f\\]/);
      const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/
        .exec(url)?.[1]
        ?.toLowerCase();
      if (scheme)
        expect(["http", "https", "mailto", "tel", "note"]).toContain(scheme);
    }),
    { numRuns: 300 },
  );
});

test("resolveObsidianNote only returns a path from the supplied note list", () => {
  fc.assert(
    fc.property(
      fc.array(fc.constantFrom(...NOTE_PATHS), { maxLength: 6 }),
      fc.string(),
      (notes, target) => {
        const result = resolveObsidianNote(
          target,
          notes,
          "Daily/Today.md",
          "shortest",
        );
        if (result.path !== null) {
          expect(notes).toContain(result.path);
          expect(isSafeNotePath(result.path)).toBe(true);
        }
        expect(["resolved", "missing", "ambiguous", "unsafe"]).toContain(
          result.reason,
        );
      },
    ),
    { numRuns: 300 },
  );
});
