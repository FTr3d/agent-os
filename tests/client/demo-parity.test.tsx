// @vitest-environment jsdom
/**
 * Task 17 — demo-mode parity (schema v7).
 *
 * Pins the demo adapter to the landed notes contracts:
 *  - the chained migration (v1 → … → v6 → v7) succeeds and never changes a
 *    visitor's data; the v6 → v7 step is a `{ version: 7 }` stub because
 *    `backlinksIndex` is a derived view — computed on demand from demo notes,
 *    never stored (mirroring the server's on-request build);
 *  - demo `getBacklinks` equals the pure `buildBacklinkIndex` over the same
 *    notes (the demo adapter calls the same shared implementation that
 *    `domain/workspace/links.ts` re-exports — one code path, no duplicated port);
 *  - demo `rename` rewrites links with the exact `rewriteLinks` semantics
 *    (Task 10 + fix rounds) and bumps every rewritten note's revision so a
 *    stale write gets a clean 409 — while byte-identical rewrites churn
 *    nothing (server `store.rename` parity);
 *  - the demo adapter's content fetch serves the client-side embed pipeline
 *    (`NotePreview`'s lazy `api.note(resolvedPath)` for `![[...]]` cards).
 */
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import NotePreview, {
  resolveObsidianNotePath,
} from "../../src/components/notes/NotePreview";
import {
  buildBacklinkIndex,
  rewriteLinks,
  type LinkSettings,
} from "../../shared/notes/links";
import { DEMO_STORAGE_KEY, createDemoApi } from "../../src/client/demo";
import { reviewedDemoApi } from "../helpers/policy-fixture";
import type {
  Calendar,
  Event,
  Note,
  RenameResult,
  Task,
  WorkspaceLinkSettings,
} from "../../shared/types";

afterEach(cleanup);

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  };
}

type DemoApi = ReturnType<typeof createDemoApi>;

const settings: WorkspaceLinkSettings = {
  workspaceId: "x-canonical",
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
  source: "default",
  detail: "demo parity probe",
};
const linkRules: LinkSettings = {
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
};

/** Every demo note as it stands now, with its current revision. */
async function collect(api: DemoApi) {
  const files: { path: string; content: string; revision: string }[] = [];
  for (const entry of await api.entries()) {
    if (entry.kind !== "file") continue;
    const note = await api.note(entry.path);
    files.push({
      path: note.path,
      content: note.content,
      revision: note.revision,
    });
  }
  return files;
}

test("chained v1→v7 migration preserves the visitor's data; v6→v7 is a stub", async () => {
  const storage = memoryStorage();
  // Materialize the existing fixtures, then rebuild the stored state as the
  // v1 shape — the same chained-migration seed the earlier demo suites use.
  const seeded = createDemoApi(storage);
  await seeded.tasks();
  const raw = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
  const v1 = {
    version: 1,
    notes: raw.notes,
    folders: raw.folders,
    trash: raw.trash,
    tasks: raw.tasks,
  };
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(v1));

  // The whole chain (v1 → v2 → … → v6 → v7) runs on read.
  const api = createDemoApi(storage);
  await api.entries();
  const stored = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
  expect(stored.version).toBe(7);
  // No data change: every field the visitor had passes through untouched.
  expect(stored.notes).toEqual(v1.notes);
  expect(stored.folders).toEqual(v1.folders);
  expect(stored.trash).toEqual(v1.trash);
  expect(stored.tasks).toEqual(v1.tasks);
  // The chain only ADDS fields (files, review, history).
  expect(Array.isArray(stored.files)).toBe(true);
  expect(Array.isArray(stored.history)).toBe(true);

  // The chained output is the v6 fixture (the v6 → v7 stub adds only the
  // version): resetting its version to 6 and re-reading round-trips
  // byte-identically except the version bump.
  const v6 = { ...stored, version: 6 };
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(v6));
  await createDemoApi(storage).entries();
  const migrated = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
  expect(migrated).toEqual({ ...v6, version: 7 });
});

test("demo getBacklinks equals the pure buildBacklinkIndex over the same notes", async () => {
  const api = reviewedDemoApi(memoryStorage());
  await api.create(
    "Notes/Beta.md",
    "# Beta\n\nBack to [[Alpha]]. Beta mentions itself once.\n",
  );
  await api.create("Archive/Beta.md", "# Archived Beta\n\nNothing here.\n");
  await api.create(
    "Notes/Alpha.md",
    [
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
      "Reference: [r][dup].",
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
    ].join("\n"),
  );

  // The adapter derives from every demo note (the seeded sample notes
  // included), so the expected index is built over the same full listing.
  const files = await collect(api);
  const expected = buildBacklinkIndex(files, settings);
  for (const file of files) {
    const fromDemo = await api.getBacklinks(file.path);
    expect({ path: file.path, ...fromDemo }).toEqual({
      path: file.path,
      linked: expected.get(file.path)?.linked ?? [],
      unlinked: expected.get(file.path)?.unlinked ?? [],
    });
  }

  // Both hit classes are exercised on the duplicate-basename pair, and the
  // exclusion classes never leak into contexts.
  const beta = await api.getBacklinks("Notes/Beta.md");
  const archived = await api.getBacklinks("Archive/Beta.md");
  expect(beta.linked.length).toBeGreaterThan(0);
  expect(beta.unlinked.length).toBeGreaterThan(0);
  expect(archived.linked.length).toBeGreaterThan(0);
  expect(archived.unlinked.length).toBeGreaterThan(0);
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
});

test("demo rename rewrites links with rewriteLinks semantics and bumps revisions", async () => {
  const api = reviewedDemoApi(memoryStorage());
  await api.create("B.md", "# Beta\n\nSelf [[B]] links follow the move.\n");
  await api.create("A.md", "# A\n\nSee [[B]] and [[/B]] and [x](B.md).\n");
  await api.create("C/Notes.md", "# Notes\n\nAlias [[B|the bee]] stays.\n");
  await api.create("Notes/Beta.md", "# Beta\n");
  await api.create("Beta.md", "# Root Beta\n");
  await api.create(
    "D.md",
    "# D\n\n[[Beta]] ambiguous and [[Nope]] unresolved.\n",
  );

  const before = new Map((await collect(api)).map((f) => [f.path, f]));
  const b = (await api.note("B.md")) as Note;
  const result = (await api.rename(b, "Archive/Journal.md")) as RenameResult;

  // Server parity: the same pure rewrite over the same pre-move listing.
  const rewrites = rewriteLinks(
    [...before.values()],
    "B.md",
    "Archive/Journal.md",
    linkRules,
  );
  const changed = rewrites
    .filter(
      (entry) =>
        entry.path !== "B.md" &&
        before.get(entry.path)!.content !== entry.content,
    )
    .map((entry) => entry.path)
    .sort();
  expect(result.rewritten).toEqual(changed);
  expect(result.rewritten).toEqual(["A.md", "C/Notes.md"]);

  // The moved note mirrors at the top level and is reported as `note`.
  expect(result.path).toBe("Archive/Journal.md");
  expect(result.note.path).toBe("Archive/Journal.md");
  expect(result.rewritten).not.toContain("B.md");
  const movedRewrite = rewrites.find((entry) => entry.path === "B.md");
  if (movedRewrite) expect(result.content).toBe(movedRewrite.content);
  expect(result.content).toContain("[[Journal]]");

  // Every rewritten note holds the pure rewrite's bytes and a NEW revision;
  // untouched notes keep theirs.
  for (const entry of rewrites) {
    if (entry.path === "B.md") continue;
    const after = await api.note(entry.path);
    const pre = before.get(entry.path)!;
    if (pre.content === entry.content) {
      expect(after.revision).toBe(pre.revision);
    } else {
      expect(after.content).toBe(entry.content);
      expect(after.revision).not.toBe(pre.revision);
    }
  }

  // Concretely: A.md re-points through the shortest-unique rules, C/Notes.md
  // keeps its alias, and D.md's ambiguous/unresolved links stay untouched.
  const a = await api.note("A.md");
  expect(a.content).toContain("[[Journal]]");
  expect(a.content).toContain("[[/Archive/Journal]]");
  expect(a.content).toContain("[x](Journal.md)");
  const c = await api.note("C/Notes.md");
  expect(c.content).toContain("[[Journal|the bee]]");
  const d = await api.note("D.md");
  expect(d.content).toBe(before.get("D.md")!.content);
  expect(d.revision).toBe(before.get("D.md")!.revision);

  // A stale write against a pre-rename revision gets a clean 409, and the
  // rewritten links still resolve to the moved note (no 0-backlinks gap).
  await expect(
    api.save(before.get("A.md")!, "stale write"),
  ).rejects.toMatchObject({ status: 409 });
  const backlinks = await api.getBacklinks("Archive/Journal.md");
  expect(backlinks.linked.map((hit) => hit.source)).toEqual(
    expect.arrayContaining(["A.md", "C/Notes.md"]),
  );
});

test("demo rename leaves byte-identical rewrites untouched (no revision churn)", async () => {
  const api = reviewedDemoApi(memoryStorage());
  await api.create("Sub/B.md", "# B\n");
  await api.create("A.md", "See [[B]].\n");
  const beforeA = await api.note("A.md");
  const b = (await api.note("Sub/B.md")) as Note;
  const result = (await api.rename(b, "B.md")) as RenameResult;

  // `[[B]]` reads back as "B" both before and after the move: the rewrite is
  // byte-identical, so the file is left untouched — no write, no churn.
  expect(result.rewritten).toEqual([]);
  const afterA = await api.note("A.md");
  expect(afterA.content).toBe(beforeA.content);
  expect(afterA.revision).toBe(beforeA.revision);
  expect(result.path).toBe("B.md");
  expect(result.note.path).toBe("B.md");
});

const noteMock = vi.hoisted(() => vi.fn());
vi.mock("../../src/client/api", () => ({
  api: { note: noteMock },
  isDemo: true,
}));

test("demo adapter's content fetch serves the client-side embed pipeline", async () => {
  const api = reviewedDemoApi(memoryStorage());
  await api.create("Target.md", "# Target\n\nEmbedded body.\n");
  await api.create("Page.md", "Intro\n\n![[Target]]\n");
  // Route the embed card's lazy read through the REAL demo adapter: this is
  // the demo-mode fetch path (`api.note(resolvedPath)` in NotePreview).
  noteMock.mockImplementation(async (path: string) => api.note(path));

  const notes = ["Target.md", "Page.md"];
  render(
    <NotePreview
      content={"Intro\n\n![[Target]]\n"}
      currentPath="Page.md"
      resolveNotePath={(target, context) =>
        resolveObsidianNotePath(target, notes, context.currentPath, settings)
      }
      embed={{ depth: 0, maxDepth: 2, onOpenNote: () => {} }}
    />,
  );
  await waitFor(() => {
    const card = document.querySelector('[data-testid="note-embed"]');
    expect(card).toBeTruthy();
    expect(card!.textContent).toContain("Embedded body.");
  });
});

test("demo rename keeps the moved note's outgoing links on their notes (CRLF, headings, aliases)", async () => {
  const api = reviewedDemoApi(memoryStorage());
  const content = [
    "Markdown: [Zb](./Zb.md)",
    "Embed: ![[./Zb]]",
    "Heading: [[./Zb#Sec]]",
    "Alias: [[./Zb|the zb]]",
    "Unresolved: [[Nope]] stays.",
    "",
  ].join("\r\n");
  await api.create("Zqx/A.md", content);
  await api.create("Zqx/Zb.md", "# Zb\n");

  const before = new Map((await collect(api)).map((f) => [f.path, f]));
  const a = (await api.note("Zqx/A.md")) as Note;
  const result = (await api.rename(a, "Archive/A.md")) as RenameResult;

  // Server parity: the demo applies the pure rewrite verbatim.
  const rewrites = rewriteLinks(
    [...before.values()],
    "Zqx/A.md",
    "Archive/A.md",
    linkRules,
  );
  const movedRewrite = rewrites.find((entry) => entry.path === "Zqx/A.md");
  expect(result.note.content).toBe(movedRewrite?.content);
  expect(result.rewritten).toEqual([]);
  expect(result.note.content).toBe(
    [
      "Markdown: [Zb](Zb.md)",
      "Embed: ![[Zb]]",
      "Heading: [[Zb#Sec]]",
      "Alias: [[Zb|the zb]]",
      "Unresolved: [[Nope]] stays.",
      "",
    ].join("\r\n"),
  );

  // Every re-pointed shape still names Zqx/Zb.md from the new location —
  // the demo's own backlink derivation sees all four (lines 1-4).
  const backlinks = await api.getBacklinks("Zqx/Zb.md");
  expect(backlinks.linked.map((hit) => hit.line)).toEqual([1, 2, 3, 4]);
  expect(backlinks.linked.map((hit) => hit.source)).toEqual([
    "Archive/A.md",
    "Archive/A.md",
    "Archive/A.md",
    "Archive/A.md",
  ]);
});

test("demo calendar/event parity: CRUD gates, range filter, read-only and stale-revision rules", async () => {
  const storage = memoryStorage();
  const api = reviewedDemoApi(storage);
  const calendar = await api.createCalendar({ name: "Work", color: "#34d399" });
  expect(calendar).toMatchObject({
    name: "Work",
    color: "#34d399",
    kind: "local",
    read_only: false,
    settings: { deadlinePosition: "end", deadlineMinutes: 30 },
  });
  const event = await api.createEvent({
    calendar_id: calendar.id,
    title: "Weekly review",
    description: "Plan the week",
    starts_at: "2026-12-14T09:00:00+01:00",
    ends_at: "2026-12-14T10:00:00+01:00",
  });
  expect(event).toMatchObject({
    calendar_id: calendar.id,
    revision: 1,
    status: "confirmed",
    type: "meeting",
    timezone: "UTC",
    all_day: false,
    rrule: null,
    task_id: null,
    note_path: null,
  });
  expect(typeof event.id).toBe("string");
  expect(typeof event.uid).toBe("string");

  // Range filtering keeps overlappers; instants compare numerically.
  const inRange = await api.listEvents({
    from: "2026-12-13T00:00:00Z",
    to: "2026-12-16T00:00:00Z",
  });
  expect(inRange.map((e: Event) => e.id)).toEqual([event.id]);
  expect(
    await api.listEvents({
      from: "2026-12-01T00:00:00Z",
      to: "2026-12-02T00:00:00Z",
    }),
  ).toEqual([]);

  const moved = await api.updateEvent(event, {
    title: "Weekly review (moved)",
    starts_at: "2026-12-15T09:00:00+01:00",
    ends_at: "2026-12-15T10:00:00+01:00",
  });
  expect(moved.revision).toBe(2);
  // The double's stale conflict carries the same code as HTTP (fix 5).
  await expect(
    api.updateEvent(event, { title: "stale" }),
  ).rejects.toMatchObject({ status: 409, data: { code: "event-changed" } });

  // The deadline kind is system-only, exactly like the server.
  await expect(
    api.createCalendar({ name: "Deadlines", kind: "deadline" }),
  ).rejects.toMatchObject({ status: 400 });

  // Imported calendars are read-only: creating inside is a feed write-back.
  const imported = await api.createCalendar({ name: "Feed", kind: "imported" });
  expect(imported.read_only).toBe(true);
  await expect(
    api.createEvent({
      calendar_id: imported.id,
      title: "x",
      starts_at: "2026-12-14T09:00:00Z",
      ends_at: "2026-12-14T10:00:00Z",
    }),
  ).rejects.toMatchObject({ status: 409, data: { code: "calendar-readonly" } });

  // An imported event's remote fields stay read-only while its local links
  // move. The import route arrives later in the plan, so the row is flipped
  // into the imported calendar the way a feed refresh would carry it.
  const linked = await api.createEvent({
    calendar_id: calendar.id,
    title: "Feed event",
    starts_at: "2026-12-14T09:00:00Z",
    ends_at: "2026-12-14T10:00:00Z",
  });
  const raw = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
  raw.calendars.push({
    id: "cal-imported",
    name: "Feed",
    color: "#6b7280",
    kind: "imported",
    revision: 1,
    read_only: true,
    settings: { deadlinePosition: "end", deadlineMinutes: 30 },
  });
  raw.events = raw.events.map((e: Event) =>
    e.id === linked.id
      ? {
          ...e,
          calendar_id: "cal-imported",
          source: "https://example.invalid/feed.ics",
          etag: '"abc"',
          revision: 3,
        }
      : e,
  );
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(raw));
  // The remote-field gate answers before the revision gate, so the old
  // snapshot still reports the read-only rule, never a bare conflict.
  await expect(
    api.updateEvent(linked, { title: "Renamed locally" }),
  ).rejects.toMatchObject({ status: 409, data: { code: "imported-readonly" } });
  const row = await api.getEvent(linked.id);
  const relinked = await api.updateEvent(row, {
    title: row.title, // same remote value: not a feed write
    note_path: "Meetings/2026-12-14 Feed event.md",
  });
  expect(relinked.note_path).toBe("Meetings/2026-12-14 Feed event.md");
  expect(relinked.revision).toBe(4);
  // An imported row is read-only, deletion included (fix 4): refused with the
  // HTTP code, and the row survives verbatim.
  await expect(api.deleteEvent(relinked)).rejects.toMatchObject({
    status: 409,
    data: { code: "imported-readonly" },
  });
  const survivor = await api.getEvent(linked.id);
  expect(survivor.note_path).toBe("Meetings/2026-12-14 Feed event.md");
  expect(survivor.revision).toBe(4);
  expect((await api.listEvents({ calendar: "cal-imported" })).length).toBe(1);
});

test("demo legacy task rows gain the required fields on read; update round-trips losslessly", async () => {
  const storage = memoryStorage();
  const api = reviewedDemoApi(storage);
  await api.tasks(); // materialize the fixture, then strip the new fields
  const raw = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
  const legacy = raw.tasks.map(
    ({
      dueAt: _dueAt,
      dueAllDay: _dueAllDay,
      ...task
    }: Record<string, unknown>) => task,
  );
  expect(legacy.length).toBeGreaterThan(0);
  raw.tasks = legacy;
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(raw));

  const reloaded = reviewedDemoApi(storage);
  const listed = await reloaded.tasks();
  expect(
    listed.map((t: Task) => ({
      id: t.id,
      dueAt: t.dueAt,
      dueAllDay: t.dueAllDay,
    })),
  ).toEqual(
    legacy.map((t: Record<string, unknown>) => ({
      id: t.id,
      dueAt: null,
      dueAllDay: false,
    })),
  );

  const first = listed[0];
  const updated = await reloaded.updateTask(first, { title: "Renamed legacy" });
  expect(updated).toMatchObject({
    id: first.id,
    title: "Renamed legacy",
    brief: first.brief,
    status: first.status,
    outcome: first.outcome,
    revision: first.revision + 1,
    dueAt: null,
    dueAllDay: false,
  });
  // The persisted row is normalized too, so a reload keeps the full shape.
  const persisted = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!).tasks.find(
    (t: { id: string }) => t.id === first.id,
  );
  expect(persisted.dueAt).toBe(null);
  expect(persisted.dueAllDay).toBe(false);
});

test("demo legacy calendar rows migrate to revision 1; unversioned writes are refused and events survive", async () => {
  const storage = memoryStorage();
  const api = reviewedDemoApi(storage);
  await api.tasks(); // materialize the fixture, then seed the legacy shape
  const seedCalendar = await api.createCalendar({ name: "Seed" });
  const template = await api.createEvent({
    calendar_id: seedCalendar.id,
    title: "Template",
    starts_at: "2026-12-14T09:00:00Z",
    ends_at: "2026-12-14T10:00:00Z",
  });
  // The reviewed-base Calendar shape has no revision field at all; a browser
  // upgraded from the base build carries exactly this row, with the event
  // linked to it so survival is observable.
  const raw = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
  raw.calendars = raw.calendars.map((c: Calendar) => {
    const { revision: _revision, ...legacyRow } = c;
    return c.id === seedCalendar.id ? legacyRow : c;
  });
  raw.events = raw.events.map((e: Event) =>
    e.id === template.id ? { ...e, title: "Legacy event" } : e,
  );
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(raw));

  // The migration fills the stable initial revision; read stays complete.
  const reloaded = reviewedDemoApi(storage);
  const rows = await reloaded.listCalendars();
  const legacyRow = rows.find(
    (c: Calendar) => c.id === seedCalendar.id,
  ) as Calendar;
  expect(legacyRow.revision).toBe(1);
  expect(legacyRow).toMatchObject({
    name: "Seed",
    color: seedCalendar.color,
    kind: "local",
    read_only: false,
    settings: { deadlinePosition: "end", deadlineMinutes: 30 },
  });
  expect(
    (await reloaded.listEvents({ calendar: seedCalendar.id })).length,
  ).toBe(1);

  // The N1 regression: missing-on-both-sides must never authorize a write.
  const { revision: _absent, ...withoutRevision } = legacyRow;
  await expect(
    reloaded.updateCalendar(withoutRevision as Calendar, {
      name: "Unversioned",
    }),
  ).rejects.toMatchObject({ status: 409, data: { code: "calendar-changed" } });
  await expect(
    reloaded.deleteCalendar(withoutRevision as Calendar),
  ).rejects.toMatchObject({
    status: 409,
    data: { code: "calendar-changed" },
  });
  expect(await reloaded.getEvent(template.id)).toMatchObject({
    id: template.id,
    revision: 1,
  });

  // A versioned mutation lands and persists through the normal write path.
  const versioned = await reloaded.updateCalendar(
    { ...legacyRow, revision: 1 },
    { name: "Legacy renamed" },
  );
  expect(versioned.revision).toBe(2);
  const persisted = JSON.parse(
    storage.getItem(DEMO_STORAGE_KEY)!,
  ).calendars.find((c: { id: string }) => c.id === seedCalendar.id);
  expect(persisted).toMatchObject({
    id: seedCalendar.id,
    name: "Legacy renamed",
    revision: 2,
  });

  // Stale revisions are refused; the rejected deletion keeps the event alive.
  await expect(
    reloaded.updateCalendar({ ...legacyRow, revision: 1 }, { name: "Stale" }),
  ).rejects.toMatchObject({ status: 409, data: { code: "calendar-changed" } });
  await expect(
    reloaded.deleteCalendar({ ...legacyRow, revision: 1 }),
  ).rejects.toMatchObject({
    status: 409,
    data: { code: "calendar-changed" },
  });
  expect(
    (await reloaded.listEvents({ calendar: seedCalendar.id })).length,
  ).toBe(1);
});

test("demo stored calendar rows with a malformed revision are rejected, not guessed", async () => {
  const storage = memoryStorage();
  const api = reviewedDemoApi(storage);
  await api.tasks();
  const seedCalendar = await api.createCalendar({ name: "Seed" });
  const raw = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
  raw.calendars = raw.calendars.map((c: Calendar) =>
    c.id === seedCalendar.id ? { ...c, revision: "1" } : c,
  );
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(raw));
  // A stored revision that exists but is unusable fails validation on read;
  // the migration must not invent a number for it.
  await expect(reviewedDemoApi(storage).tasks()).rejects.toMatchObject({
    status: 422,
  });
});

test("demo setTaskDue mirrors the server shape rules, revision gate and reload persistence", async () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
  const api = reviewedDemoApi(storage);
  const task = await api.createTask("File report", "Bring receipts");
  expect(task.dueAt).toBe(null);
  expect(task.dueAllDay).toBe(false);

  const allDay = await api.setTaskDue(task, "2026-12-24", true);
  expect(allDay).toMatchObject({
    dueAt: "2026-12-24",
    dueAllDay: true,
    revision: 2,
  });
  await expect(api.setTaskDue(task, "2026-12-25", true)).rejects.toMatchObject({
    status: 409,
  });

  // The shape must match dueAllDay and be a real calendar date.
  await expect(
    api.setTaskDue(allDay, "2026-12-25", false),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    api.setTaskDue(allDay, "2026-12-25T09:00:00", false),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    api.setTaskDue(allDay, "2026-02-30", true),
  ).rejects.toMatchObject({ status: 400 });
  // An impossible offset token is refused here exactly as over HTTP.
  await expect(
    api.setTaskDue(allDay, "2026-12-25T09:00:00+99:99", false),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    api.setTaskDue(allDay, "2026-12-25T09:00:00+01:99", false),
  ).rejects.toMatchObject({ status: 400 });

  // A valid unusual offset lands with its token preserved, like the server.
  const nepal = await api.setTaskDue(
    allDay,
    "2026-12-25T09:00:00+05:45",
    false,
  );
  expect(nepal).toMatchObject({
    dueAt: "2026-12-25T09:00:00+05:45",
    dueAllDay: false,
    revision: 3,
  });

  // Now a plain +01:00 offset on the refreshed snapshot.
  const timed = await api.setTaskDue(
    { ...allDay, revision: 3 },
    "2026-12-25T09:00:00+01:00",
    false,
  );
  expect(timed).toMatchObject({
    dueAt: "2026-12-25T09:00:00+01:00",
    dueAllDay: false,
    revision: 4,
  });
  const cleared = await api.setTaskDue(timed, null, false);
  expect(cleared).toMatchObject({ dueAt: null, dueAllDay: false, revision: 5 });

  // Due dates ride the persisted task store like every other task field.
  const reloaded = createDemoApi(storage);
  const tasks = await reloaded.tasks();
  expect(tasks.find((t) => t.id === task.id)?.dueAt).toBe(null);
  expect(tasks.find((t) => t.id === task.id)?.dueAllDay).toBe(false);
});
