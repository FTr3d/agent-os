import type { AgentToolId, NoteSearchHit, SourceRef } from "../shared/types.js";
import type { Policy } from "./policy.js";
import { ApiError, required, Store } from "./store.js";

/**
 * The read side of the existing policy gate (`server/policy.ts`); a full
 * `Policy` satisfies it. Tools never grant themselves access: every vault
 * path a tool surfaces is checked through `effective` with the caller's
 * principal. `note_read` is fail-closed — a missing `read` verb raises the
 * gate's 403 — while `note_search` drops denied hits and returns the rest.
 */
export type Gate = Pick<Policy, "effective">;

export type AgentTool = {
  id: AgentToolId;
  description: string;
  parameters: Record<string, { type: string; description: string }>;
};

export type AgentToolContext = {
  workspaceRoot: string;
  /** `agent:<driver>:<profile>` for agent callers; never widened here. */
  principal: string;
  gate: Gate;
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

/** Read-only by construction: every tool here reads, none can write. */
export const AGENT_TOOLS: AgentTool[] = [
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
    description: `Read a Markdown note from the vault (first ${NOTE_READ_TOOL_CHARS} characters).`,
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
];

/** The same Store internals the /note/meta and /search/notes handlers use. */
const noteStore = (workspaceRoot: string) =>
  new Store(workspaceRoot, { workspaceRoot });

/** Every vault access goes through the gate with the caller's principal. */
async function readAllowed(ctx: AgentToolContext, path: string): Promise<void> {
  const permission = await ctx.gate.effective(ctx.principal, path, "read", {});
  if (!permission.allowed) throw new ApiError(403, permission.reason);
}

export async function runTool(
  id: AgentToolId,
  input: unknown,
  ctx: AgentToolContext,
  deps: AgentToolClock = {},
): Promise<AgentToolResult> {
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
      const store = noteStore(ctx.workspaceRoot);
      // Same bounded search implementation the /search/notes handler serves.
      const result = await store.searchResult(query, {
        limit: NOTE_SEARCH_TOOL_HITS,
      });
      // Per-hit gate mirroring per-note access: a protected file that matches
      // must not fail the whole search; its hit is never surfaced.
      const hits: NoteSearchHit[] = [];
      for (const hit of result.hits) {
        const permission = await ctx.gate.effective(
          ctx.principal,
          hit.path,
          "read",
          {},
        );
        if (permission.allowed) hits.push(hit);
      }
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
      const store = noteStore(ctx.workspaceRoot);
      const path = store.validate(args.path);
      await readAllowed(ctx, path);
      const note = await store.read(path);
      const truncated = note.content.length > NOTE_READ_TOOL_CHARS;
      return {
        summary: `Read ${note.path}${
          truncated
            ? ` (truncated to ${NOTE_READ_TOOL_CHARS} characters)`
            : ""
        }`,
        sources: [{ path: note.path, label: note.path }],
        content: truncated
          ? note.content.slice(0, NOTE_READ_TOOL_CHARS)
          : note.content,
      };
    }
    default:
      throw new ApiError(400, `Unknown tool: ${String(id)}`);
  }
}
