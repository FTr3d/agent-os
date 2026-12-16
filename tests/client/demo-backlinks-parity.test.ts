import { expect, test } from "vitest";
import { buildBacklinkIndex } from "../../domain/workspace/links";
import { reviewedDemoApi as createDemoApi } from "../helpers/policy-fixture";
import type { WorkspaceLinkSettings } from "../../shared/types";

/**
 * Drift guard for the demo adapter's client-safe backlink port
 * (`src/client/demo.ts` re-implements `domain/workspace/links.ts`'s index semantics because
 * `domain/**` cannot ship in the browser bundle). The expected results are
 * computed by importing the server's own `buildBacklinkIndex` — never
 * duplicated as literals — so the committed probe fails whenever either copy
 * changes behavior relative to the other. The fixture exercises every
 * link-shape class the two copies must agree on.
 */

const settings: WorkspaceLinkSettings = {
  workspaceId: "x-canonical",
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
  source: "default",
  detail: "parity probe — values other than newLinkFormat are unused",
};

const alpha = [
  "# Alpha",
  "",
  "Wikilink: [[Archive/Beta]] resolves by suffix.",
  "",
  "Alias: [[Archive/Beta|the archived one]].",
  "",
  "Markdown: [x](Notes/Beta.md).",
  "",
  "Root-relative: [y](/Archive/Beta.md).",
  "",
  "Note form: [z](note:Notes/Beta.md).",
  "",
  "Reference: [r][dup] and [r2][dup].",
  "",
  "[dup]: Notes/Beta.md",
  "[dup]: Nope.md",
  "",
  "Plain Beta and beta and BETA mentions here.",
  "",
  "Fenced code:",
  "",
  "```",
  "Beta in a fence",
  "```",
  "",
  "Inline code with `Beta` inside.",
  "",
  "<div>Beta in raw html</div>",
  "",
  "Escaped \\[[Beta]] stays literal.",
  "",
  "Bare [[Beta]] is ambiguous.",
  "",
  "[[Nope]] unresolved stays inert.",
].join("\n");

const fixture: { path: string; content: string }[] = [
  // Duplicate basename pair: bare `[[Beta]]` stays ambiguous, unlinked
  // mentions of "Beta" fan out to both notes, self-mentions are excluded.
  {
    path: "Notes/Beta.md",
    content: "# Beta\n\nBack to [[Alpha]]. Beta mentions itself once.\n",
  },
  {
    path: "Archive/Beta.md",
    content: "# Archived Beta\n\nNothing links out from here.\n",
  },
  // Every link-shape and exclusion class in one source note.
  { path: "Notes/Alpha.md", content: alpha },
];

function demoStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  };
}

test("demo getBacklinks stays byte-equal to the server buildBacklinkIndex", async () => {
  const api = createDemoApi(demoStorage());
  for (const file of fixture) await api.create(file.path, file.content);

  // The adapter derives from every demo note (the seeded sample notes
  // included), so the expected index is built over the same full listing.
  const files: { path: string; content: string | null }[] = [];
  for (const entry of await api.entries()) {
    if (entry.kind !== "file") continue;
    files.push({
      path: entry.path,
      content: (await api.note(entry.path)).content,
    });
  }
  const expected = buildBacklinkIndex(files, settings);

  for (const file of files) {
    const fromDemo = await api.getBacklinks(file.path);
    const want = expected.get(file.path) ?? { linked: [], unlinked: [] };
    expect({ path: file.path, ...fromDemo }).toEqual({
      path: file.path,
      linked: want.linked,
      unlinked: want.unlinked,
    });
  }

  // The probe is worthless if the fixture produced no hits: both classes must
  // be exercised on the duplicate-basename pair.
  const beta = await api.getBacklinks("Notes/Beta.md");
  const archived = await api.getBacklinks("Archive/Beta.md");
  expect(beta.linked.length).toBeGreaterThan(0);
  expect(beta.unlinked.length).toBeGreaterThan(0);
  expect(archived.linked.length).toBeGreaterThan(0);
  expect(archived.unlinked.length).toBeGreaterThan(0);

  // Code, inline code and raw HTML never leak into hit contexts — proving the
  // exclusion classes are active, not merely agreed upon.
  const contexts = [
    ...beta.linked,
    ...beta.unlinked,
    ...archived.linked,
    ...archived.unlinked,
  ].map((hit) => hit.context);
  for (const hidden of [
    "Beta in a fence",
    "Beta in raw html",
    "`Beta` inside",
  ]) {
    expect(contexts.some((context) => context.includes(hidden))).toBe(false);
  }

  // Unknown valid path: an empty result, never an error.
  expect(await api.getBacklinks("Notes/Nope.md")).toEqual({
    linked: [],
    unlinked: [],
  });
});
