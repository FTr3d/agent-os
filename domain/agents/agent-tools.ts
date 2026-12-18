import type {
  AgentToolId,
  Proposal,
  SourceId,
  SourceRef,
  TierResolution,
} from "../../shared/types.js";
import type { EventListing, Events } from "../calendar/calendar.js";
import type { GateRequest, GateResult } from "../core/gate.js";
import type { Policy } from "../core/policy.js";
import type { Proposals } from "./proposals.js";
import { ApiError, required, Store } from "../core/store.js";

/**
 * The read side of the existing policy gate (`domain/core/policy.ts`); a full
 * `Policy` satisfies it. Tools never grant themselves access: every vault
 * path a tool surfaces is checked through `effective` with the caller's
 * principal. `note_read` is fail-closed — a missing `read` verb raises the
 * gate's 403 — while `note_search` drops denied hits and returns the rest.
 */
export type Gate = Pick<Policy, "effective">;

/** The tier lookup a write tool consults before it does anything. */
export type TierGate = Pick<Policy, "tierFor">;

/** The single write chokepoint; an auto write never bypasses it. */
export type WriteGateLike = {
  write(request: GateRequest): Promise<GateResult>;
};

/** The proposal queue; a propose writes nothing and files here instead. */
export type ProposalSink = Pick<Proposals, "file">;

/**
 * The read half of the calendar services (calendar-surface plan, Task 11):
 * `Events.list`/`Events.listDetailed` and `Events.get` — the exact methods
 * behind `GET /api/events` and `GET /api/events/:id`. `listDetailed` rides
 * beside `list` so the `free_busy` read can refuse a window whose
 * expansion the per-query cap could not complete. The write methods stay
 * unreachable by construction — a calendar tool can no more mutate the
 * event store than it can read a secret, so there is no write-side effect
 * to gate.
 */
export type CalendarEventReads = Pick<Events, "list" | "listDetailed" | "get">;

export type AgentTool = {
  id: AgentToolId;
  description: string;
  /**
   * `required` is the advertised truth, not prose: the driver turns it
   * into the provider schema's `required` array (review finding 5), so a
   * parameter the handler tolerates omitting must not carry the flag.
   */
  parameters: Record<
    string,
    { type: string; description: string; required?: boolean }
  >;
};

export type AgentToolContext = {
  workspaceRoot: string;
  /**
   * The workspace's authoritative excludes (`Workspace.excludes`), carried
   * here so agent search sees exactly what the configured app search sees;
   * without them excluded folders would leak into agent search results.
   */
  excludes: string[];
  /** `agent:<driver>:<profile>` for agent callers; never widened here. */
  principal: string;
  /**
   * The chat session whose turn runs this tool. Supplied to every
   * `gate.effective` binding so session-scoped grants and session-restrictive
   * overrides apply exactly as they do for direct requests.
   */
  sessionId?: string | null;
  gate: Gate;
  /**
   * Where the write tools resolve their approval tier. Absent means the write
   * tools are not configured (a read-only harness); invoking one is a named
   * 503 rather than a silent write.
   */
  tiers?: TierGate;
  writer?: WriteGateLike;
  proposals?: ProposalSink;
  /** Recorded on a filed proposal so the queue can name its origin. */
  source?: SourceId;
  /**
   * The calendar reads this turn may make (`Events.list`/`Events.get`).
   * Absent means the harness runs without calendar wiring; every calendar
   * tool then answers a named 503 rather than improvising its own store.
   * The half-interface keeps every write method unreachable here.
   */
  calendar?: CalendarEventReads;
};

export type AgentToolResult = {
  summary: string;
  sources: SourceRef[];
  content: string;
};

/** Injected clock so `date` is testable; defaults to the wall clock. */
export type AgentToolClock = { now?: () => Date };

/** Honest bounds: search returns at most 10 hits; reads at most 8000 chars. */
const NOTE_SEARCH_TOOL_HITS = 10;
const NOTE_READ_TOOL_CHARS = 8000;

/**
 * Honest bounds for the calendar read tools (calendar plan Task 11): a
 * listing answers at most 100 events (the summary names the cap, the count
 * and the truncation), and a named range may span at most 366 days — an
 * agent asking for "everything" is refused by name, never answered with a
 * partial set it would present as complete.
 */
const CALENDAR_LIST_TOOL_EVENTS = 100;
const CALENDAR_TOOL_MAX_RANGE_DAYS = 366;
/** The recurrence engine throws a named error past its walk guard. */
const WALK_BUDGET_ERROR_PREFIX =
  "recurrence expansion exceeded its iteration budget";

/**
 * The suite runs once with this set: the catalogue is empty, `runTool` refuses,
 * and every user flow must still pass. If disabling the agent breaks a flow,
 * that flow was never built (spec §7.1, Q16).
 */
const AGENT_TOOLS_DISABLED = process.env.AGENT_OS_DISABLE_AGENT_TOOLS === "1";

const CATALOGUE: AgentTool[] = [
  {
    id: "note_search",
    description:
      "Search note contents in the vault and return up to 10 matching hits with snippets.",
    parameters: {
      query: {
        type: "string",
        description: "Case-insensitive text to find in note contents.",
        required: true,
      },
    },
  },
  {
    id: "note_read",
    description: `Read a Markdown note from the vault (first ${NOTE_READ_TOOL_CHARS} characters) and report the revision a write needs.`,
    parameters: {
      path: {
        type: "string",
        description: 'Vault-relative .md path, e.g. "Projects/alpha.md".',
        required: true,
      },
    },
  },
  {
    id: "date",
    description: "Return the current date in ISO format and the user's locale.",
    parameters: {},
  },
  {
    id: "note_write",
    description:
      "Replace a whole Markdown note, or create one. Routed through the workspace's approval tier: read-only refuses, propose files a proposal for review, auto writes through the same revision-checked path a human save uses.",
    parameters: {
      path: {
        type: "string",
        description: 'Vault-relative .md path, e.g. "Projects/alpha.md".',
        required: true,
      },
      content: {
        type: "string",
        description:
          "The complete note text (frontmatter included); it replaces the note.",
        required: true,
      },
      baseRevision: {
        type: "string",
        description:
          "The revision note_read returned. Required to edit an existing note; omit only to create a new one.",
      },
    },
  },
  {
    id: "note_propose",
    description:
      "File a proposed whole-note edit for human review without writing. Always files a proposal, even where note_write would write immediately.",
    parameters: {
      path: {
        type: "string",
        description: 'Vault-relative .md path, e.g. "Projects/alpha.md".',
        required: true,
      },
      content: {
        type: "string",
        description: "The complete proposed note text (frontmatter included).",
        required: true,
      },
      baseRevision: {
        type: "string",
        description:
          "The revision note_read returned. Optional: omitted binds the proposal to the note's current revision.",
      },
    },
  },
  {
    id: "calendar.list_events",
    description:
      "List calendar events overlapping a date range — the same records GET /api/events serves, with recurring series expanded into their occurrences. Optional calendar and event-type filters.",
    parameters: {
      from: {
        type: "string",
        description:
          "Range start (inclusive), a parseable date or datetime. Optional: omit for an unbounded listing of stored rows (then series are NOT expanded).",
      },
      to: {
        type: "string",
        description:
          "Range end (inclusive), a parseable date or datetime. Optional; at most 366 days after from.",
      },
      calendar: {
        type: "string",
        description: "Optional calendar id to keep (only its events list).",
      },
      type: {
        type: "string",
        description: "Optional event type id to keep (only those events list).",
      },
    },
  },
  {
    id: "calendar.get_event",
    description:
      "Read one stored calendar event's full record — the same row the event editor shows through GET /api/events/:id. A recurring series' instances are not stored rows; a series id returns the series itself.",
    parameters: {
      id: {
        type: "string",
        description: "The event id (a previous calendar.list_events entry).",
        required: true,
      },
    },
  },
  {
    id: "calendar.free_busy",
    description:
      "Return busy time intervals for a date range, drawn from the expanded calendar events (all-day events span their dates; excluded instances are dropped; cancelled events are not busy). No titles or descriptions are included. from and to are required; at most 366 days apart; a window whose expansion exceeds the shared occurrence cap is refused by name rather than answered partially.",
    parameters: {
      from: {
        type: "string",
        description:
          "Range start (inclusive), a parseable date or datetime. Required.",
        required: true,
      },
      to: {
        type: "string",
        description:
          "Range end (inclusive), a parseable date or datetime. Required.",
        required: true,
      },
      calendar: {
        type: "string",
        description: "Optional calendar id to keep (only its events count).",
      },
    },
  },
];

/** The advertised catalogue: empty when agent tools are disabled for this run. */
export const AGENT_TOOLS: AgentTool[] = AGENT_TOOLS_DISABLED ? [] : CATALOGUE;

/** Every id the product knows, independent of this run's enablement. */
export const AGENT_TOOL_IDS: readonly AgentToolId[] = CATALOGUE.map(
  (tool) => tool.id,
);

/* ------------------------------------------------------------------ *
 * Provider wire names (Task 11 fix round 1, review finding 3). OpenAI
 * function names admit letters, digits, underscores and dashes — a "."
 * is invalid upstream, so the dotted calendar ids must never ride a
 * request verbatim. The mapping is "." → "_" over the fixed catalogue;
 * `wireToolId` maps calls back to internal ids exactly, never by casting.
 * A future id that would collide on a wire name is caught at module load.
 * ------------------------------------------------------------------ */
/** The provider-visible function name for a tool id (internal ids stay exact). */
export const toolWireName = (id: AgentToolId): string => id.replace(/\./g, "_");

/** Internal tool id for a provider wire name; null when none was advertised. */
export const wireToolId = (name: string): AgentToolId | null =>
  WIRE_TO_INTERNAL.get(name) ?? null;

const WIRE_TO_INTERNAL: ReadonlyMap<string, AgentToolId> = (() => {
  const map = new Map<string, AgentToolId>();
  for (const tool of CATALOGUE) {
    const wire = toolWireName(tool.id);
    if (map.has(wire))
      throw new Error(`tool wire name collision: ${wire} (for ${tool.id})`);
    map.set(wire, tool.id);
  }
  return map;
})();

/** The same Store internals the /note/meta and /search/notes handlers use. */
const noteStore = (ctx: AgentToolContext) =>
  new Store(ctx.workspaceRoot, {
    workspaceRoot: ctx.workspaceRoot,
    excludes: ctx.excludes,
  });

/** Every vault access goes through the gate with the caller's principal. */
async function readAllowed(ctx: AgentToolContext, path: string): Promise<void> {
  const permission = await ctx.gate.effective(ctx.principal, path, "read", {
    sessionId: ctx.sessionId,
  });
  if (!permission.allowed) throw new ApiError(403, permission.reason);
}

/** The reason a tier refused or allowed this call, ready for a tool summary. */
function tierReason(resolution: TierResolution): string {
  return resolution.ruleId
    ? `${resolution.reason} (rule ${resolution.ruleId})`
    : resolution.reason;
}

/* ------------------------------------------------------------------ *
 * Calendar read tools (calendar-surface plan, Task 11). The three
 * handlers run over `Events.list`/`Events.get` only — the write methods
 * are not on the context type, so no calendar tool can mutate the store.
 * They read app data, not vault files: the note gate does not apply and
 * `sources` stays empty (events are not note paths).
 * ------------------------------------------------------------------ */

/**
 * The calendar reads this turn can use. Missing wiring is a named refusal,
 * never an improvized default: a tool the harness cannot serve does not
 * half-work (same fail-closed shape as the write tools' 503).
 */
function calendarService(ctx: AgentToolContext): CalendarEventReads {
  if (!ctx.calendar)
    throw new ApiError(
      503,
      "Calendar tools are not configured for this turn; nothing was read.",
      "calendar-tools-unconfigured",
    );
  return ctx.calendar;
}

/**
 * One range token. It must parse (the API shares that rule); absent or
 * empty is `null` and the caller decides what absence means. A parseable
 * but nonsensical token (reversed range) is not refused: the read simply
 * admits nothing, exactly as `GET /api/events` answers it.
 */
function rangeToken(
  args: Record<string, unknown>,
  name: string,
): string | null {
  const value = args[name];
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
    throw new ApiError(
      400,
      `${name} must be a parseable date or datetime`,
      "calendar-range-invalid",
    );
  return value;
}

/** The named refusal for a window wider than the tools' honest bound. */
function assertToolRange(from: string, to: string): void {
  const spanDays = Math.abs(Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (spanDays > CALENDAR_TOOL_MAX_RANGE_DAYS)
    throw new ApiError(
      400,
      `The range spans more than ${CALENDAR_TOOL_MAX_RANGE_DAYS} days; query a narrower window.`,
      "calendar-range-too-large",
    );
}

/**
 * A calendar/type filter token, when present, must be an id string: a
 * numeric or garbled value would silently match nothing through the store's
 * `===` comparison, so the tool refuses it by name instead of answering an
 * opaque empty list.
 */
function calendarFilterToken(
  args: Record<string, unknown>,
  name: string,
): string | undefined {
  const value = args[name];
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !value.trim())
    throw new ApiError(
      400,
      `${name} must be an id string`,
      "calendar-filter-invalid",
    );
  return value;
}

/**
 * `Events.listDetailed` shared by the ranged calendar tools. The recurrence
 * engine's walk guard (a rule too dense for its window) rethrows a named
 * message; the tool answers it as the same named refusal a too-wide range
 * gets, instead of leaking a library error to the turn.
 */
async function listedEventsDetailed(
  calendar: CalendarEventReads,
  options: Record<string, unknown>,
): Promise<EventListing> {
  try {
    return await calendar.listDetailed(options);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith(WALK_BUDGET_ERROR_PREFIX)
    )
      throw new ApiError(
        400,
        "The range expands to more occurrences than one read may spend; query a narrower window.",
        "calendar-range-too-large",
      );
    throw error;
  }
}

export async function runTool(
  id: AgentToolId,
  input: unknown,
  ctx: AgentToolContext,
  deps: AgentToolClock = {},
): Promise<AgentToolResult> {
  if (AGENT_TOOLS_DISABLED)
    throw new ApiError(
      403,
      "Agent tools are disabled in this run; nothing the agent asked for was executed.",
      "agent-tools-disabled",
    );
  const args = (input ?? {}) as Record<string, unknown>;
  switch (id) {
    case "date": {
      const now = deps.now ? deps.now() : new Date();
      const isoDate = now.toISOString().slice(0, 10);
      const localDate = new Intl.DateTimeFormat(undefined, {
        dateStyle: "full",
      }).format(now);
      return {
        summary: `Current date: ${isoDate}`,
        sources: [],
        content: `ISO date: ${isoDate}\nLocal date: ${localDate}`,
      };
    }
    case "note_search": {
      const query = required(args.query, "query");
      const store = noteStore(ctx);
      // Same bounded search implementation the /search/notes handler serves.
      // The authorize hook runs per candidate BEFORE the file is opened:
      // denied notes are never read and are silently filtered out, mirroring
      // per-note access without failing the whole search.
      const result = await store.searchResult(query, {
        limit: NOTE_SEARCH_TOOL_HITS,
        authorize: async (path) =>
          (
            await ctx.gate.effective(ctx.principal, path, "read", {
              sessionId: ctx.sessionId,
            })
          ).allowed,
      });
      const hits = result.hits;
      const sources: SourceRef[] = [];
      for (const hit of hits) {
        if (!sources.some((source) => source.path === hit.path))
          sources.push({ path: hit.path, label: hit.path });
      }
      const noun = hits.length === 1 ? "hit" : "hits";
      // Drivers forward only `content` for this tool, so completeness has to
      // ride in it: a truncated or partly-unreadable search must never reach
      // the model looking like an exhaustive enumeration.
      const caveats: string[] = [];
      if (result.truncated)
        caveats.push(
          `Search truncated: ${hits.length} ${noun} returned, more may exist.`,
        );
      if (result.warnings.length > 0) {
        const reasons = [...new Set(result.warnings.map((w) => w.reason))];
        caveats.push(
          `Search incomplete: ${result.warnings.length} note(s) could not be read (${reasons.join(", ")}).`,
        );
      }
      return {
        summary: `Found ${hits.length} note search ${noun} for "${query}"${
          result.truncated ? " (truncated; not proven complete)" : ""
        }.`,
        sources,
        content: [
          ...caveats,
          ...hits.map((hit) => `${hit.path}:${hit.line}: ${hit.snippet}`),
        ].join("\n"),
      };
    }
    case "note_read": {
      const store = noteStore(ctx);
      const path = store.validate(args.path);
      await readAllowed(ctx, path);
      // Bounded prefix read: never buffers more than the returned window, so
      // a huge note cannot exhaust memory before the small result returns.
      const note = await store.readPrefix(path, NOTE_READ_TOOL_CHARS);
      return {
        summary: `Read ${note.path}${
          note.truncated
            ? ` (truncated to ${NOTE_READ_TOOL_CHARS} characters)`
            : ""
        } · ${
          note.revision
            ? `revision ${note.revision}`
            : "revision not reported (above the metadata hash cap)"
        }`,
        sources: [{ path: note.path, label: note.path }],
        content: note.content,
      };
    }
    case "note_write":
    case "note_propose": {
      const store = noteStore(ctx);
      const path = store.validate(args.path);
      const content = required(args.content, "content");
      const tiers = ctx.tiers;
      if (!tiers)
        throw new ApiError(
          503,
          "Agent write tools are not configured for this turn; nothing was written.",
          "agent-writes-unconfigured",
        );
      const resolution = await tiers.tierFor(ctx.principal, path, {
        sessionId: ctx.sessionId,
      });
      if (resolution.tier === "read-only")
        throw new ApiError(
          403,
          `${path} is read-only for ${ctx.principal}: ${tierReason(
            resolution,
          )} Nothing was written. Raise the tier to propose or auto in Approvals to let the agent try.`,
          "tool-tier-read-only",
        );

      // `auto` writes now; `propose` (and every `note_propose`, even under
      // auto) files a proposal and writes nothing.
      if (id === "note_write" && resolution.tier === "auto") {
        const writer = ctx.writer;
        if (!writer)
          throw new ApiError(
            503,
            "Agent write tools are not configured for this turn; nothing was written.",
            "agent-writes-unconfigured",
          );
        const baseRevision = await revisionToWrite(
          store,
          path,
          args.baseRevision,
        );
        const result = await writer.write({
          principal: ctx.principal,
          sessionId: ctx.sessionId ?? null,
          verb: "write",
          path,
          baseRevision,
          content,
        });
        if (!result.ok)
          throw new ApiError(
            result.reason === "denied" ? 403 : 409,
            result.detail,
            result.reason === "denied"
              ? "tool-write-denied"
              : "tool-write-conflict",
          );
        return {
          summary: `${result.created ? "Created" : "Wrote"} ${path} at revision ${result.note.revision}${
            resolution.ruleId
              ? ` (tier auto by rule ${resolution.ruleId})`
              : " (tier auto)"
          }.`,
          sources: [{ path, label: path }],
          content: "",
        };
      }

      const sink = ctx.proposals;
      if (!sink)
        throw new ApiError(
          503,
          "The proposal queue is not configured for this turn; nothing was written.",
          "agent-writes-unconfigured",
        );
      const filed = await sink.file({
        principal: ctx.principal,
        sessionId: ctx.sessionId ?? "agent-tool",
        targetPath: path,
        content,
        ...(typeof args.baseRevision === "string" && args.baseRevision
          ? { baseRevision: args.baseRevision }
          : {}),
        source: ctx.source ?? "hermes-local",
        title: `${id === "note_propose" ? "Proposed edit" : "Write"} ${path}`,
      });
      return {
        summary: filed.created
          ? `Filed proposal ${filed.proposal.id} for ${path}; it waits for review and nothing was written (tier ${resolution.tier}).`
          : `An identical proposal for ${path} already exists (${filed.proposal.status}); nothing new was filed and nothing was written.`,
        sources: [{ path, label: path }],
        content: "",
      };
    }
    case "calendar.list_events": {
      const calendar = calendarService(ctx);
      const from = rangeToken(args, "from");
      const to = rangeToken(args, "to");
      if (from !== null && to !== null) assertToolRange(from, to);
      const calendarId = calendarFilterToken(args, "calendar");
      const typeId = calendarFilterToken(args, "type");
      // The raw tokens ride to Events.list: it bounds the range itself
      // (instants compare numerically, so date-only and datetime tokens
      // measure the same timeline) and filters exactly as the API does.
      const listing = await listedEventsDetailed(calendar, {
        ...(from !== null ? { from } : {}),
        ...(to !== null ? { to } : {}),
        ...(calendarId !== undefined ? { calendar: calendarId } : {}),
        ...(typeId !== undefined ? { type: typeId } : {}),
      });
      // Honest bounds in the MODEL-VISIBLE payload (review finding 6): the
      // driver forwards content to the model, not the UI-only summary, so
      // total, shown and truncated ride the envelope, and the expansion
      // metadata names rows the engine's own 1,000-occurrence cap could
      // not even accept (review finding 2).
      const truncated = listing.events.length > CALENDAR_LIST_TOOL_EVENTS;
      const shown = truncated
        ? listing.events.slice(0, CALENDAR_LIST_TOOL_EVENTS)
        : listing.events;
      const scope = [
        calendarId ? ` in calendar ${calendarId}` : "",
        typeId ? ` of type ${typeId}` : "",
      ].join("");
      const window =
        from !== null || to !== null
          ? ` overlapping ${from ?? "(start)"} … ${to ?? "(end)"}`
          : "";
      return {
        summary: `Listed ${listing.events.length} calendar ${listing.events.length === 1 ? "event" : "events"}${scope}${window}${
          truncated
            ? ` (showing the first ${CALENDAR_LIST_TOOL_EVENTS}; query a narrower range for the rest)`
            : ""
        }.`,
        sources: [],
        content: JSON.stringify({
          events: shown,
          total: listing.events.length,
          shown: shown.length,
          truncated,
          expansion: listing.expansion,
        }),
      };
    }
    case "calendar.get_event": {
      const calendar = calendarService(ctx);
      const event = await calendar.get(required(args.id, "id"));
      return {
        summary: `Read the ${event.title} event (${event.starts_at}${
          event.status !== "confirmed" ? `, ${event.status}` : ""
        }).`,
        sources: [],
        content: JSON.stringify(event),
      };
    }
    case "calendar.free_busy": {
      const calendar = calendarService(ctx);
      const from = rangeToken(args, "from");
      const to = rangeToken(args, "to");
      if (from === null || to === null)
        throw new ApiError(
          400,
          "from and to are required: name the range the free/busy read covers",
          "calendar-range-required",
        );
      assertToolRange(from, to);
      const calendarId = calendarFilterToken(args, "calendar");
      const listing = await listedEventsDetailed(calendar, {
        from,
        to,
        ...(calendarId !== undefined ? { calendar: calendarId } : {}),
      });
      // Free/busy is an availability contract (review finding 2): a partial
      // expansion would understate busy time — a series the shared cap
      // skipped holds real appointments — so an incomplete read refuses by
      // name instead of returning apparently-complete intervals. Reversed
      // bounds answer empty without tripping this refusal: an empty window
      // is complete by construction.
      if (listing.expansion.unreadableSeries)
        throw new ApiError(
          422,
          "Free/busy is unavailable because a recurring event could not be expanded. Check the calendar’s recurrence rules.",
          "calendar-unreadable-series",
        );
      if (!listing.expansion.complete)
        throw new ApiError(
          400,
          `This range expands past the ${listing.expansion.budget}-occurrence expansion cap${
            listing.expansion.skippedSeries > 0
              ? ` (${listing.expansion.skippedSeries} series skipped)`
              : ""
          }; query a narrower window. Free/busy requires a complete read.`,
          "calendar-range-too-large",
        );
      // Busy = every ranged row except a cancelled one (a cancelled event
      // is by definition no appointment). Intervals are the expanded rows'
      // own bounds in the wire shape the calendar renders — all-day rows
      // stay date tokens, the window does not clip them — with no titles,
      // descriptions or ids.
      const busy = listing.events
        .filter((row) => row.status !== "cancelled")
        .map((row) => ({ starts_at: row.starts_at, ends_at: row.ends_at }))
        .sort(
          (a, b) =>
            Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
            Date.parse(a.ends_at) - Date.parse(b.ends_at),
        );
      return {
        summary: `Free/busy ${from} … ${to}${
          calendarId ? ` (calendar ${calendarId})` : ""
        }: ${busy.length} busy ${busy.length === 1 ? "interval" : "intervals"}.`,
        sources: [],
        content: JSON.stringify({ from, to, busy }),
      };
    }
    default:
      throw new ApiError(400, `Unknown tool: ${String(id)}`);
  }
}

/**
 * The revision a `note_write` is checked against. An edit must name the
 * revision the read returned — a whole-note replace can never be "last writer
 * wins". Omission is a create, and only when the path is genuinely new.
 */
async function revisionToWrite(
  store: Store,
  path: string,
  input: unknown,
): Promise<string | null> {
  let exists = true;
  try {
    await store.read(path);
  } catch (error) {
    if (
      (error as NodeJS.ErrnoException).code === "ENOENT" ||
      (error as ApiError).status === 404
    )
      exists = false;
    else throw error;
  }
  if (typeof input === "string" && input) return input;
  if (input === null || input === undefined) {
    if (exists)
      throw new ApiError(
        409,
        `${path} already exists. Read it and pass the revision note_read returned; a whole-note write is never unchecked.`,
        "note-revision-required",
      );
    return null;
  }
  throw new ApiError(
    400,
    "baseRevision must be the revision note_read returned, or null for a new note",
    "note-revision-invalid",
  );
}
