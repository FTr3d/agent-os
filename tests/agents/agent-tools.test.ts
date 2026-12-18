import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_TOOLS, runTool } from "../../domain/agents/agent-tools.js";
import type {
  AgentToolContext,
  CalendarEventReads,
  Gate,
  ProposalSink,
  WriteGateLike,
} from "../../domain/agents/agent-tools.js";
import { Calendars, Events } from "../../domain/calendar/calendar.js";
import type { GateRequest, GateResult } from "../../domain/core/gate.js";
import { Policy } from "../../domain/core/policy.js";
import { ApiError, Store } from "../../domain/core/store.js";
import { MAX_OCCURRENCES_PER_QUERY } from "../../shared/calendar/recurrence.js";
import type { AgentToolId, Proposal } from "../../shared/types.js";

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const WORKSPACE_ID = "x-agent-tools";
/** Matches the `agent:<driver>:<profile>` principal shape. */
const ALLOWED = "agent:hermes-local:researcher";
const STRANGER = "agent:hermes-local:stranger";
/** Read grant on exactly one note, for the search-filtering test. */
const SCOPED = "agent:hermes-local:scoped";

let dataRoot: string;
let store: Store;
let policy: Policy;
let ctx: AgentToolContext;

/* Calendar fixture (calendar plan Task 11). The services are the exact
 * ones the HTTP routes run over, so tool parity below is identity with
 * `GET /api/events`, not a reimplementation:
 *  - Work: a timed meeting, a weekly series with an excluded Wednesday,
 *    and a cancelled appointment on the 15th;
 *  - Family: a three-day all-day event stored as date tokens.
 */
let calendars: Calendars;
let eventsService: Events;
let work: Awaited<ReturnType<Calendars["create"]>>;
let family: Awaited<ReturnType<Calendars["create"]>>;
let board: Awaited<ReturnType<Events["create"]>>;
let calendarReads: CalendarEventReads;

beforeEach(async () => {
  await fs.mkdir(SCRATCH, { recursive: true });
  dataRoot = await fs.mkdtemp(join(SCRATCH, "agent-os-agent-tools-"));
  store = new Store(dataRoot);
  await store.init();
  await fs.mkdir(join(store.workspaceRoot, "Projects"), { recursive: true });
  await fs.writeFile(
    join(store.workspaceRoot, "Projects", "alpha.md"),
    "# Alpha\n\nThe launch budget lives here.\n",
  );
  policy = new Policy(store, WORKSPACE_ID);
  await policy.create({
    principal: ALLOWED,
    scope: {
      workspaceId: WORKSPACE_ID,
      globs: ["**"],
      notePaths: [],
      sessionId: null,
      taskId: null,
    },
    verbs: ["read"],
    note: "fixture read grant",
  });
  ctx = {
    workspaceRoot: store.workspaceRoot,
    excludes: [],
    principal: ALLOWED,
    gate: policy,
  };
  calendars = new Calendars(store);
  eventsService = new Events(store, calendars);
  work = await calendars.create({ name: "Work", color: "#34d399" });
  family = await calendars.create({ name: "Family", color: "#f59e0b" });
  await eventsService.create({
    calendar_id: work.id,
    title: "Standup",
    starts_at: "2026-12-14T09:00:00Z",
    ends_at: "2026-12-14T09:30:00Z",
    location: "Zoom",
    type: "meeting",
  });
  board = await eventsService.create({
    calendar_id: work.id,
    title: "Board",
    status: "cancelled",
    starts_at: "2026-12-15T10:00:00Z",
    ends_at: "2026-12-15T11:00:00Z",
  });
  await eventsService.create({
    calendar_id: work.id,
    title: "Gym",
    type: "workout",
    starts_at: "2026-12-14T18:00:00Z",
    ends_at: "2026-12-14T19:00:00Z",
    rrule: "FREQ=WEEKLY;BYDAY=MO,WE",
    exdates: ["20261216T180000Z"],
  });
  await eventsService.create({
    calendar_id: family.id,
    title: "Trip",
    type: "personal",
    all_day: true,
    starts_at: "2026-12-20",
    ends_at: "2026-12-22",
  });
  // Expansion-budget fixture (Task 11 fix round 1, review finding 2): an
  // hourly series whose 2026 window holds more than 1,000 instances and a
  // later daily series the shared cap must skip entirely. Every December
  // window in this file stays clear of these rows.
  await eventsService.create({
    calendar_id: work.id,
    title: "Dense",
    type: "deep-work",
    starts_at: "2026-01-01T00:00:00Z",
    ends_at: "2026-01-01T01:00:00Z",
    rrule: "FREQ=HOURLY;COUNT=2000",
  });
  await eventsService.create({
    calendar_id: work.id,
    title: "Overflow",
    type: "review",
    starts_at: "2026-02-01T08:00:00Z",
    ends_at: "2026-02-01T09:00:00Z",
    rrule: "FREQ=DAILY",
  });
  calendarReads = eventsService;
});

const asCalendarContext = (): AgentToolContext => ({
  ...ctx,
  calendar: calendarReads,
});

/** The model-visible envelope of a `calendar.list_events` answer under the caps. */
const completeEnvelope = (events: unknown[]) => ({
  events,
  total: events.length,
  shown: events.length,
  truncated: false,
  expansion: {
    budget: MAX_OCCURRENCES_PER_QUERY,
    accepted: events.length,
    skippedSeries: 0,
    complete: true,
  },
});

afterEach(async () => {
  await fs.rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => error,
  );

test("date returns today (injected clock) and never calls the gate", async () => {
  const gate: Gate = {
    effective: async () => {
      throw new Error("the date tool must not call the gate");
    },
  };
  const result = await runTool(
    "date",
    {},
    { ...ctx, gate },
    { now: () => new Date("2026-12-08T12:00:00.000Z") },
  );
  expect(result.summary).toContain("2026-12-08");
  expect(result.content).toContain("2026-12-08");
  expect(result.sources).toEqual([]);
});

test("note_read on a fixture vault file returns content and one source", async () => {
  const result = await runTool("note_read", { path: "Projects/alpha.md" }, ctx);
  expect(result.content).toBe("# Alpha\n\nThe launch budget lives here.\n");
  expect(result.sources).toEqual([
    { path: "Projects/alpha.md", label: "Projects/alpha.md" },
  ]);
  expect(result.summary).toContain("Projects/alpha.md");
});

test("note_search finds a fixture hit", async () => {
  const result = await runTool("note_search", { query: "launch budget" }, ctx);
  expect(result.sources).toEqual([
    { path: "Projects/alpha.md", label: "Projects/alpha.md" },
  ]);
  expect(result.content).toContain("Projects/alpha.md:3:");
  expect(result.content).toContain("launch budget");
});

test("note_search tells the model when the hit cap cut the result short", async () => {
  await fs.mkdir(join(store.workspaceRoot, "Bulk"), { recursive: true });
  for (let i = 0; i < 11; i += 1)
    await fs.writeFile(
      join(store.workspaceRoot, "Bulk", `note-${i}.md`),
      `# Note ${i}\n\nthe needle sits here\n`,
    );
  const result = await runTool("note_search", { query: "needle" }, ctx);
  expect(result.summary).toContain("truncated");
  // drivers.ts forwards only `content` to the model, so the caveat must be
  // there too, not just in the UI-facing summary.
  expect(result.content).toContain("Search truncated");
});

test("gate denial for a principal with no read grant throws", async () => {
  const error = await failure(
    runTool(
      "note_read",
      { path: "Projects/alpha.md" },
      { ...ctx, principal: STRANGER },
    ),
  );
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(403);
});

test("unknown tool id throws 400", async () => {
  const error = await failure(runTool("shell" as AgentToolId, {}, ctx));
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(400);
});

test("note_search filters gate-denied hits: one denied hit returns the allowed hits, not 403", async () => {
  await fs.mkdir(join(store.workspaceRoot, "Restricted"), { recursive: true });
  await fs.writeFile(
    join(store.workspaceRoot, "Restricted", "secret.md"),
    "# Secret\n\nThe launch budget also lives here.\n",
  );
  await policy.create({
    principal: SCOPED,
    scope: {
      workspaceId: WORKSPACE_ID,
      globs: [],
      notePaths: ["Projects/alpha.md"],
      sessionId: null,
      taskId: null,
    },
    verbs: ["read"],
    note: "fixture scoped grant",
  });
  const result = await runTool(
    "note_search",
    { query: "launch budget" },
    { ...ctx, principal: SCOPED },
  );
  expect(result.summary).toContain("1 note search hit");
  expect(result.content).toContain("Projects/alpha.md:3:");
  expect(result.content).not.toContain("secret.md");
  expect(result.sources).toEqual([
    { path: "Projects/alpha.md", label: "Projects/alpha.md" },
  ]);
});

test("note_read returns at most 8000 characters", async () => {
  await fs.writeFile(
    join(store.workspaceRoot, "Projects", "big.md"),
    "x".repeat(10_000),
  );
  const result = await runTool("note_read", { path: "Projects/big.md" }, ctx);
  expect(result.content).toHaveLength(8000);
  expect(result.summary).toContain(
    createHash("sha256").update("x".repeat(10_000)).digest("hex"),
  );
  expect(result.summary).toContain("truncated to 8000 characters");
  expect(result.sources).toEqual([
    { path: "Projects/big.md", label: "Projects/big.md" },
  ]);
});

test("note_search never opens candidate files the gate denies", async () => {
  // A denied candidate over the search file-size cap would mark the result
  // truncated ("too-large" warning) if the engine opened it before checking
  // authorization. With a pre-open gate the file is never read at all.
  await fs.mkdir(join(store.workspaceRoot, "Restricted"), { recursive: true });
  await fs.writeFile(
    join(store.workspaceRoot, "Restricted", "huge.md"),
    "budget\n".repeat(200_000),
  );
  const result = await runTool(
    "note_search",
    { query: "budget" },
    { ...ctx, principal: STRANGER },
  );
  expect(result.summary).toContain("0 note search hits");
  expect(result.summary).not.toContain("truncated");
  expect(result.content).toBe("");
  expect(result.sources).toEqual([]);
});

test("Store.searchResult authorizes every candidate before opening it", async () => {
  await fs.mkdir(join(store.workspaceRoot, "Restricted"), { recursive: true });
  await fs.writeFile(
    join(store.workspaceRoot, "Restricted", "huge.md"),
    "budget\n".repeat(200_000),
  );
  const seen: string[] = [];
  const result = await store.searchResult("budget", {
    authorize: async (path) => {
      seen.push(path);
      return path === "Projects/alpha.md";
    },
  });
  expect(seen).toContain("Projects/alpha.md");
  expect(seen).toContain("Restricted/huge.md");
  expect(result.hits.map((hit) => hit.path)).toEqual(["Projects/alpha.md"]);
  // A pre-read skip leaves no "too-large" warning and no truncation behind.
  expect(result.warnings).toEqual([]);
  expect(result.truncated).toBe(false);
});

test("note_search keeps excluded matching notes out of results", async () => {
  await fs.mkdir(join(store.workspaceRoot, "Archive"), { recursive: true });
  await fs.writeFile(
    join(store.workspaceRoot, "Archive", "old.md"),
    "# Old\n\nThe launch budget record.\n",
  );
  const excluded = await runTool(
    "note_search",
    { query: "launch budget" },
    { ...ctx, excludes: ["Archive/**"] },
  );
  expect(excluded.content).toContain("Projects/alpha.md:3:");
  expect(excluded.content).not.toContain("Archive/old.md");
  expect(excluded.sources).toEqual([
    { path: "Projects/alpha.md", label: "Projects/alpha.md" },
  ]);
  // Control: the fixture does match when the folder is not excluded.
  const control = await runTool(
    "note_search",
    { query: "launch budget" },
    { ...ctx, excludes: [] },
  );
  expect(control.content).toContain("Archive/old.md");
});

test("note_read on a very large note still returns its first 8000 characters", async () => {
  await fs.writeFile(
    join(store.workspaceRoot, "Projects", "huge.md"),
    "y".repeat(5 * 1024 * 1024),
  );
  const result = await runTool("note_read", { path: "Projects/huge.md" }, ctx);
  expect(result.content).toBe("y".repeat(8000));
  expect(result.summary).toContain("truncated to 8000 characters");
});

test("note_read preserves multibyte characters across the prefix cap", async () => {
  // "€" is 3 UTF-8 bytes per code unit, so a 16 KiB read chunk splits one.
  await fs.writeFile(
    join(store.workspaceRoot, "Projects", "euro.md"),
    "€".repeat(9_000),
  );
  const result = await runTool("note_read", { path: "Projects/euro.md" }, ctx);
  expect(result.content).toBe("€".repeat(8000));
  expect(result.content).not.toContain("\uFFFD");
});

test("AGENT_TOOLS declares the reads, the two tier-checked write tools and the three calendar reads", () => {
  expect(AGENT_TOOLS.map((tool) => tool.id)).toEqual([
    "note_search",
    "note_read",
    "date",
    "note_write",
    "note_propose",
    "calendar.list_events",
    "calendar.get_event",
    "calendar.free_busy",
  ]);
  for (const tool of AGENT_TOOLS) {
    expect(tool.description).toEqual(expect.any(String));
    for (const parameter of Object.values(tool.parameters)) {
      expect(parameter.type).toEqual(expect.any(String));
      expect(parameter.description).toEqual(expect.any(String));
    }
  }
  expect(
    AGENT_TOOLS.find((tool) => tool.id === "note_search")?.parameters,
  ).toHaveProperty("query");
  expect(
    AGENT_TOOLS.find((tool) => tool.id === "note_read")?.parameters,
  ).toHaveProperty("path");
  expect(
    AGENT_TOOLS.find((tool) => tool.id === "note_write")?.parameters,
  ).toHaveProperty("baseRevision");
  expect(
    AGENT_TOOLS.find((tool) => tool.id === "note_propose")?.parameters,
  ).toHaveProperty("content");
});

/* ------------------------------------------------------------------ *
 * Calendar read tools (calendar plan Task 11). The handlers run over
 * the same `Events` service the HTTP routes serve, so parity with
 * `GET /api/events` is identity, and the read tools can have no write
 * side effect: the context only carries the read half (`list`,
 * `listDetailed`, `get`).
 * ------------------------------------------------------------------ */

test("calendar.list_events returns exactly the rows the API lists, in the metadata envelope", async () => {
  const expected = await eventsService.list({
    from: "2026-12-13",
    to: "2026-12-27",
  });
  const result = await runTool(
    "calendar.list_events",
    { from: "2026-12-13", to: "2026-12-27" },
    asCalendarContext(),
  );
  expect(JSON.parse(result.content)).toEqual(completeEnvelope(expected));
  expect(result.summary).toContain(`Listed ${expected.length} calendar events`);
  // Events are app data, not note paths: no source chips, no gate call.
  expect(result.sources).toEqual([]);
});

test("calendar.list_events without a range matches the API's unexpanded listing", async () => {
  const expected = await eventsService.list();
  const result = await runTool("calendar.list_events", {}, asCalendarContext());
  expect(JSON.parse(result.content)).toEqual(completeEnvelope(expected));
});

test("calendar.list_events filters by calendar and type exactly like the API", async () => {
  for (const options of [
    { from: "2026-12-13", to: "2026-12-27", calendar: family.id },
    { from: "2026-12-13", to: "2026-12-27", type: "workout" },
    { calendar: family.id, type: "personal" },
  ]) {
    const expected = await eventsService.list(options);
    const result = await runTool(
      "calendar.list_events",
      options as Record<string, unknown>,
      asCalendarContext(),
    );
    expect(JSON.parse(result.content)).toEqual(completeEnvelope(expected));
  }
  // A garbled filter would silently match nothing through the store's ===
  // comparison; the tool refuses it by name instead.
  const error = await failureCode(
    runTool("calendar.list_events", { type: 7 }, asCalendarContext()),
  );
  expect(error.status).toBe(400);
  expect(error.code).toBe("calendar-filter-invalid");
});

test("calendar.get_event returns the stored record the editor reads, and 404s unknown ids", async () => {
  const apiRow = await eventsService.get(board.id);
  const result = await runTool(
    "calendar.get_event",
    { id: board.id },
    asCalendarContext(),
  );
  expect(JSON.parse(result.content)).toEqual(apiRow);
  expect(result.sources).toEqual([]);
  const missing = await failureCode(
    runTool(
      "calendar.get_event",
      { id: "does-not-exist" },
      asCalendarContext(),
    ),
  );
  expect(missing.status).toBe(404);
});

test("calendar.free_busy expands the series and never carries titles or ids", async () => {
  const result = await runTool(
    "calendar.free_busy",
    { from: "2026-12-14", to: "2026-12-22" },
    asCalendarContext(),
  );
  const parsed = JSON.parse(result.content) as {
    from: string;
    to: string;
    busy: { starts_at: string; ends_at: string }[];
  };
  expect(parsed.from).toBe("2026-12-14");
  expect(parsed.to).toBe("2026-12-22");
  // The interval shape is exactly the two bounds: no title, description,
  // id or any other field the contract does not require.
  for (const interval of parsed.busy)
    expect(Object.keys(interval).sort()).toEqual(["ends_at", "starts_at"]);
  const starts = parsed.busy.map((interval) => interval.starts_at);
  // Recurring expansion: the Monday Gym instances of the 14th and 21st are
  // busy with their 60-minute span.
  expect(parsed.busy).toContainEqual({
    starts_at: "2026-12-14T18:00:00Z",
    ends_at: "2026-12-14T19:00:00Z",
  });
  expect(starts.some((value) => value.startsWith("2026-12-21T18"))).toBe(true);
  // All-day rows count their whole dates, in the stored token shape.
  expect(parsed.busy).toContainEqual({
    starts_at: "2026-12-20",
    ends_at: "2026-12-22",
  });
  // The excluded Wednesday instance is not busy, although the series
  // continues around it.
  expect(starts.some((value) => value.startsWith("2026-12-16T18"))).toBe(false);
  // Cancelled events are not busy — the cancelled Board block is dropped
  // even though the same range lists it.
  expect(
    parsed.busy.some((interval) => interval.starts_at === board.starts_at),
  ).toBe(false);
  const ranged = await eventsService.list({
    from: "2026-12-14",
    to: "2026-12-22",
  });
  expect(ranged.some((row) => row.id === board.id)).toBe(true);
  // Summary states the range and the interval count; no vault paths.
  expect(result.summary).toContain("2026-12-14");
  expect(result.summary).toContain("busy interval");
  expect(result.sources).toEqual([]);
});

test("calendar.free_busy refuses missing, invalid and too-large ranges by name", async () => {
  const required = await failureCode(
    runTool("calendar.free_busy", { from: "2026-12-14" }, asCalendarContext()),
  );
  expect(required.status).toBe(400);
  expect(required.code).toBe("calendar-range-required");
  const invalid = await failureCode(
    runTool(
      "calendar.free_busy",
      { from: "not-a-date", to: "2026-12-15" },
      asCalendarContext(),
    ),
  );
  expect(invalid.code).toBe("calendar-range-invalid");
  // 400 days is beyond the tools' honest bound, although the API itself
  // would still answer the read.
  const large = await failureCode(
    runTool(
      "calendar.free_busy",
      { from: "2026-01-01", to: "2027-01-26" },
      asCalendarContext(),
    ),
  );
  expect(large.code).toBe("calendar-range-too-large");
  // The same named refusal guards list_events' optional pair.
  const listed = await failureCode(
    runTool(
      "calendar.list_events",
      { from: "2026-01-01", to: "2027-01-26" },
      asCalendarContext(),
    ),
  );
  expect(listed.code).toBe("calendar-range-too-large");
});

test("a reversed range admits nothing, even for an event spanning both bounds (review finding 4)", async () => {
  // A spanning event is the case the old overlap arithmetic got wrong:
  // `end >= from` and `start <= to` both held for a reversed window, so
  // the event rode through. The shared boundaries now refuse it first.
  await eventsService.create({
    calendar_id: work.id,
    title: "Spanning",
    starts_at: "2026-12-01T00:00:00Z",
    ends_at: "2026-12-31T00:00:00Z",
  });
  const reversed = { from: "2026-12-20", to: "2026-12-14" };
  expect(await eventsService.list(reversed)).toEqual([]);
  const listed = await runTool(
    "calendar.list_events",
    reversed,
    asCalendarContext(),
  );
  expect(JSON.parse(listed.content).events).toEqual([]);
  const busy = await runTool(
    "calendar.free_busy",
    reversed,
    asCalendarContext(),
  );
  expect(JSON.parse(busy.content)).toEqual({
    from: reversed.from,
    to: reversed.to,
    busy: [],
  });
});

test("a reversed range beyond the span cap keeps the too-large refusal (documented precedence)", async () => {
  const error = await failureCode(
    runTool(
      "calendar.free_busy",
      { from: "2027-01-26", to: "2026-01-01" },
      asCalendarContext(),
    ),
  );
  expect(error.code).toBe("calendar-range-too-large");
});

test("free_busy refuses a sub-cap window whose expansion is incomplete (review finding 2)", async () => {
  // Well below the 366-day tool bound, yet the hourly series alone holds
  // ~1,400 occurrences in this window: the API's shared cap (inherited,
  // unchanged) accepts only the first 1,000 and skips the second series.
  const ranged = await eventsService.list({
    from: "2026-01-01",
    to: "2026-03-01",
  });
  expect(ranged.length).toBe(1000);
  expect(ranged.some((row) => row.title === "Overflow")).toBe(false);
  // The availability read therefore cannot be served: named refusal, never
  // a partial busy set presented as complete.
  const result = await failureCode(
    runTool(
      "calendar.free_busy",
      { from: "2026-01-01", to: "2026-03-01" },
      asCalendarContext(),
    ),
  );
  expect(result.status).toBe(400);
  expect(result.code).toBe("calendar-range-too-large");
  expect(result.message).toContain("expansion cap");
  expect(result.message).toContain("series skipped");
  // A free/busy read inside the cap stays complete and answers.
  const inside = await runTool(
    "calendar.free_busy",
    { from: "2026-01-01", to: "2026-01-10" },
    asCalendarContext(),
  );
  const parsed = JSON.parse(inside.content) as { busy: unknown[] };
  expect(parsed.busy.length).toBeGreaterThan(0);
});

test("list_events reports the occurrence cap in its model-visible payload instead of refusing (review findings 2 and 6)", async () => {
  const result = await runTool(
    "calendar.list_events",
    { from: "2026-01-01", to: "2026-03-01" },
    asCalendarContext(),
  );
  const parsed = JSON.parse(result.content) as {
    events: unknown[];
    total: number;
    shown: number;
    truncated: boolean;
    expansion: {
      budget: number;
      accepted: number;
      skippedSeries: number;
      complete: boolean;
    };
  };
  expect(parsed.total).toBe(1000);
  expect(parsed.truncated).toBe(true);
  expect(parsed.shown).toBe(100);
  expect(parsed.events).toHaveLength(100);
  expect(parsed.expansion).toEqual({
    budget: MAX_OCCURRENCES_PER_QUERY,
    accepted: 1000,
    skippedSeries: 1,
    complete: false,
  });
  expect(result.summary).toContain("showing the first 100");
});

test("the calendar read tools leave the event and calendar stores untouched", async () => {
  const eventsBefore = JSON.stringify(await store.json("events", []));
  const calendarsBefore = JSON.stringify(await store.json("calendars", []));
  await runTool(
    "calendar.list_events",
    { from: "2026-12-13", to: "2026-12-27" },
    asCalendarContext(),
  );
  await runTool("calendar.get_event", { id: board.id }, asCalendarContext());
  await runTool(
    "calendar.free_busy",
    { from: "2026-12-14", to: "2026-12-20" },
    asCalendarContext(),
  );
  expect(JSON.stringify(await store.json("events", []))).toBe(eventsBefore);
  expect(JSON.stringify(await store.json("calendars", []))).toBe(
    calendarsBefore,
  );
});

test("calendar tools fail closed with a named 503 when no calendar reads are wired", async () => {
  for (const [id, input] of [
    ["calendar.list_events", { from: "2026-12-14", to: "2026-12-20" }],
    ["calendar.get_event", { id: board.id }],
    ["calendar.free_busy", { from: "2026-12-14", to: "2026-12-20" }],
  ] as [AgentToolId, Record<string, unknown>][]) {
    const error = await failureCode(runTool(id, input, ctx));
    expect(error.status, id).toBe(503);
    expect(error.code, id).toBe("calendar-tools-unconfigured");
  }
});

/* ------------------------------------------------------------------ *
 * The write tools and their tier gate. The tier lookup is a real Policy;
 * the writer and the queue are recording doubles so these tests prove the
 * routing (refuse / propose / write) rather than re-test the gate, which
 * tests/agents/agent-writes.test.ts exercises end to end.
 * ------------------------------------------------------------------ */

function recordingWriter() {
  const calls: GateRequest[] = [];
  const writer: WriteGateLike & { calls: GateRequest[] } = {
    calls,
    write: async (request: GateRequest): Promise<GateResult> => {
      calls.push(request);
      return {
        ok: true,
        note: {
          path: request.path,
          content: request.content,
          revision: "revision-after-write",
        },
        created: request.baseRevision === null,
        revisionBefore: request.baseRevision ?? null,
      };
    },
  };
  return writer;
}

function recordingQueue() {
  const calls: {
    principal: string;
    sessionId: string;
    targetPath: string;
    content: string;
    baseRevision?: string | null;
    source: string;
  }[] = [];
  const queue: ProposalSink & { calls: typeof calls } = {
    calls,
    file: async (input) => {
      calls.push(input);
      const proposal: Proposal = {
        id: "proposal-1",
        key: `tool:${input.principal}:${input.targetPath}`,
        source: input.source,
        sessionId: input.sessionId,
        externalSessionId: "",
        principal: input.principal,
        title: `Edit ${input.targetPath}`,
        targetPath: input.targetPath,
        baseRevision: input.baseRevision ?? null,
        content: input.content,
        operation: "replace",
        digest: {
          summary: "",
          decisions: [],
          actions: [],
          toolCalls: 0,
          tools: [],
          files: [],
          noteRefs: [],
          outcome: "completed",
        },
        createdAt: "2026-12-13T00:00:00.000Z",
        status: "pending",
        decidedAt: null,
        appliedRevision: null,
        denial: null,
      };
      return { proposal, created: true };
    },
  };
  return queue;
}

const failureCode = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
};

test("a read-only workspace refuses note_write by name and writes nothing", async () => {
  await policy.setDefaultTier({ defaultTier: "read-only" });
  const writer = recordingWriter();
  const queue = recordingQueue();
  const error = await failureCode(
    runTool(
      "note_write",
      {
        path: "Projects/alpha.md",
        content: "# replaced\n",
        baseRevision: "r1",
      },
      { ...ctx, tiers: policy, writer, proposals: queue },
    ),
  );
  expect(error.status).toBe(403);
  expect(error.code).toBe("tool-tier-read-only");
  expect(error.message).toContain("read-only");
  expect(writer.calls).toEqual([]);
  expect(queue.calls).toEqual([]);
  expect(
    await fs.readFile(
      join(store.workspaceRoot, "Projects", "alpha.md"),
      "utf8",
    ),
  ).toBe("# Alpha\n\nThe launch budget lives here.\n");
});

test("a read-only workspace refuses note_propose too: no change may enter the queue", async () => {
  await policy.setDefaultTier({ defaultTier: "read-only" });
  const queue = recordingQueue();
  const error = await failureCode(
    runTool(
      "note_propose",
      { path: "Projects/alpha.md", content: "# sneaky\n" },
      { ...ctx, tiers: policy, writer: recordingWriter(), proposals: queue },
    ),
  );
  expect(error.code).toBe("tool-tier-read-only");
  expect(queue.calls).toEqual([]);
});

test("propose files a proposal and writes nothing", async () => {
  const writer = recordingWriter();
  const queue = recordingQueue();
  const result = await runTool(
    "note_write",
    { path: "Projects/alpha.md", content: "# proposed\n", baseRevision: "r1" },
    { ...ctx, tiers: policy, writer, proposals: queue, sessionId: "chat-9" },
  );
  expect(writer.calls).toEqual([]);
  expect(queue.calls).toHaveLength(1);
  expect(queue.calls[0]).toEqual(
    expect.objectContaining({
      principal: ALLOWED,
      sessionId: "chat-9",
      targetPath: "Projects/alpha.md",
      content: "# proposed\n",
      baseRevision: "r1",
    }),
  );
  expect(result.summary).toContain("Filed proposal");
  expect(result.summary).toContain("nothing was written");
  expect(
    await fs.readFile(
      join(store.workspaceRoot, "Projects", "alpha.md"),
      "utf8",
    ),
  ).toBe("# Alpha\n\nThe launch budget lives here.\n");
});

test("auto writes through the gate with exactly the revision the read returned", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const writer = recordingWriter();
  const queue = recordingQueue();
  const result = await runTool(
    "note_write",
    {
      path: "Projects/alpha.md",
      content: "# rewritten\n",
      baseRevision: "rev-from-read",
    },
    { ...ctx, tiers: policy, writer, proposals: queue },
  );
  expect(queue.calls).toEqual([]);
  expect(writer.calls).toHaveLength(1);
  expect(writer.calls[0]).toEqual(
    expect.objectContaining({
      principal: ALLOWED,
      verb: "write",
      path: "Projects/alpha.md",
      baseRevision: "rev-from-read",
      content: "# rewritten\n",
    }),
  );
  expect(result.summary).toContain("Wrote Projects/alpha.md");
});

test("note_propose files even where note_write would write immediately", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const writer = recordingWriter();
  const queue = recordingQueue();
  const result = await runTool(
    "note_propose",
    { path: "Projects/alpha.md", content: "# ask first\n" },
    { ...ctx, tiers: policy, writer, proposals: queue },
  );
  expect(writer.calls).toEqual([]);
  expect(queue.calls).toHaveLength(1);
  expect(result.summary).toContain("Filed proposal");
});

test("an auto write refuses to overwrite a note without its revision", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const writer = recordingWriter();
  const error = await failureCode(
    runTool(
      "note_write",
      { path: "Projects/alpha.md", content: "# unchecked\n" },
      { ...ctx, tiers: policy, writer, proposals: recordingQueue() },
    ),
  );
  expect(error.status).toBe(409);
  expect(error.code).toBe("note-revision-required");
  expect(writer.calls).toEqual([]);
});

test("a brand-new note may be created without a base revision", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const writer = recordingWriter();
  await runTool(
    "note_write",
    { path: "Projects/new.md", content: "# new\n" },
    { ...ctx, tiers: policy, writer, proposals: recordingQueue() },
  );
  expect(writer.calls[0].baseRevision).toBeNull();
});

test("a denied auto write surfaces the policy reason as a named 403", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const writer: WriteGateLike = {
    write: async () => ({
      ok: false,
      reason: "denied",
      detail: "No grant covers Projects/alpha.md for this agent.",
    }),
  };
  const error = await failureCode(
    runTool(
      "note_write",
      { path: "Projects/alpha.md", content: "# no\n", baseRevision: "r1" },
      { ...ctx, tiers: policy, writer, proposals: recordingQueue() },
    ),
  );
  expect(error.status).toBe(403);
  expect(error.code).toBe("tool-write-denied");
  expect(error.message).toContain("No grant");
});

test("a conflict from the gate is a 409, never a silent overwrite", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const writer: WriteGateLike = {
    write: async () => ({
      ok: false,
      reason: "conflict",
      detail:
        "The note changed since this proposal was created. Nothing was written.",
    }),
  };
  const error = await failureCode(
    runTool(
      "note_write",
      {
        path: "Projects/alpha.md",
        content: "# stale\n",
        baseRevision: "r-old",
      },
      { ...ctx, tiers: policy, writer, proposals: recordingQueue() },
    ),
  );
  expect(error.status).toBe(409);
  expect(error.code).toBe("tool-write-conflict");
});

test("a write tool with no configured writer or queue fails closed by name", async () => {
  await policy.setDefaultTier({ defaultTier: "auto" });
  const error = await failureCode(
    runTool("note_write", { path: "Projects/new.md", content: "# x\n" }, ctx),
  );
  expect(error.code).toBe("agent-writes-unconfigured");
  await policy.setDefaultTier({ defaultTier: "propose" });
  const proposed = await failureCode(
    runTool("note_propose", { path: "Projects/new.md", content: "# x\n" }, ctx),
  );
  expect(proposed.code).toBe("agent-writes-unconfigured");
});

test("free_busy includes the full final date of direct and recurring all-day events", async () => {
  for (const [title, rrule] of [
    ["Single", null],
    ["Series", "FREQ=WEEKLY;COUNT=2"],
  ] as const) {
    await eventsService.create({
      calendar_id: family.id,
      title,
      all_day: true,
      rrule,
      starts_at: rrule ? "2026-12-15" : "2026-12-22",
      ends_at: rrule ? "2026-12-15" : "2026-12-22",
    });
  }
  const busyAt = async (instant: string) => {
    const result = await runTool(
      "calendar.free_busy",
      { from: instant, to: instant, calendar: family.id },
      asCalendarContext(),
    );
    return JSON.parse(result.content).busy;
  };
  const day = { starts_at: "2026-12-22", ends_at: "2026-12-22" };
  const expected = [
    { starts_at: "2026-12-20", ends_at: "2026-12-22" },
    day,
    day,
  ];
  expect(await busyAt("2026-12-22T12:00:00Z")).toEqual(expected);
  expect(await busyAt("2026-12-22T23:59:59.999Z")).toEqual(expected);
  expect(await busyAt("2026-12-23T00:00:00Z")).toEqual([]);
});

test("unreadable feed series leave listings usable but prevent a false free result", async () => {
  const feed = await calendars.create({ name: "Imported", kind: "imported" });
  await eventsService.create(
    {
      calendar_id: feed.id,
      title: "Unsupported",
      all_day: true,
      starts_at: "2026-12-22",
      ends_at: "2026-12-22",
      rrule: "FREQ=MINUTELY",
    },
    { allowRemote: true },
  );
  const window = { from: "2026-12-22", to: "2026-12-23", calendar: feed.id };
  const result = await runTool(
    "calendar.list_events",
    window,
    asCalendarContext(),
  );
  expect(JSON.parse(result.content)).toMatchObject({
    events: [],
    expansion: { complete: false, unreadableSeries: 1 },
  });
  const failure = await failureCode(
    runTool("calendar.free_busy", window, asCalendarContext()),
  );
  expect(failure.code).toBe("calendar-unreadable-series");
});
