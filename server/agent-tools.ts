import type {
  AgentToolId,
  Proposal,
  SourceId,
  SourceRef,
  TierResolution,
} from "../shared/types.js";
import type { GateRequest, GateResult } from "./gate.js";
import type { Policy } from "./policy.js";
import type { Proposals } from "./proposals.js";
import { ApiError, required, Store } from "./store.js";

/**
 * The read side of the existing policy gate (`server/policy.ts`); a full
 * `Policy` satisfies it. Tools never grant themselves access: every vault
 * path a tool surfaces is checked through `effective` with the caller's
 * principal. `note_read` is fail-closed — a missing `read` verb raises the
 * gate's 403 — while `note_search` drops denied hits and returns the rest.
 */
export type Gate = Pick<Policy, "effective">;

/** The tier lookup a write tool consults before it does anything. */
export type TierGate = Pick<Policy, "tierFor">;

/** The single write chokepoint; an auto write never bypasses it. */
export type WriteGateLike = { write(request: GateRequest): Promise<GateResult> };

/** The proposal queue; a propose writes nothing and files here instead. */
export type ProposalSink = Pick<Proposals, "file">;

export type AgentTool = {
  id: AgentToolId;
  description: string;
  parameters: Record<string, { type: string; description: string }>;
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
      },
      content: {
        type: "string",
        description: "The complete note text (frontmatter included); it replaces the note.",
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
      },
      content: {
        type: "string",
        description: "The complete proposed note text (frontmatter included).",
      },
      baseRevision: {
        type: "string",
        description:
          "The revision note_read returned. Optional: omitted binds the proposal to the note's current revision.",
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
      return {
        summary: `Found ${hits.length} note search ${noun} for "${query}"${
          result.truncated ? " (truncated; not proven complete)" : ""
        }.`,
        sources,
        content: hits
          .map((hit) => `${hit.path}:${hit.line}: ${hit.snippet}`)
          .join("\n"),
      };
    }
    case "note_read": {
      const store = noteStore(ctx);
      const path = store.validate(args.path);
      await readAllowed(ctx, path);
      // Bounded prefix read: never buffers more than the returned window, so
      // a huge note cannot exhaust memory before the small result returns.
      const note = await store.readPrefix(path, NOTE_READ_TOOL_CHARS);
      // The revision a write must carry, from the metadata probe (never a
      // whole-file read). Above the hash cap it is honestly absent.
      const meta = await store.metadata(path);
      return {
        summary: `Read ${note.path}${
          note.truncated
            ? ` (truncated to ${NOTE_READ_TOOL_CHARS} characters)`
            : ""
        } · ${
          meta.revision
            ? `revision ${meta.revision}`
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
        const baseRevision = await revisionToWrite(store, path, args.baseRevision);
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
            result.reason === "denied" ? "tool-write-denied" : "tool-write-conflict",
          );
        return {
          summary: `${result.created ? "Created" : "Wrote"} ${path} at revision ${result.note.revision}${
            resolution.ruleId ? ` (tier auto by rule ${resolution.ruleId})` : " (tier auto)"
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
