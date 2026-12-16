import { existsSync } from "node:fs";
import { join } from "node:path";
import type {
  IngestSession,
  SessionSummary,
  SourceId,
  SourceStatus,
  SyncResult,
  Workspace,
} from "../../shared/types.js";
import { SOURCE_IDS } from "../../shared/types.js";
import { ApiError, Store } from "../core/store.js";
import { dailyPath, isExcluded } from "../workspace/workspace.js";
import { Proposals } from "../agents/proposals.js";
import { readLinkSettings, type LinkSettings } from "../workspace/links.js";
import { extractDigest } from "./extract.js";
import {
  readCodex,
  readHermesCloud,
  readHermesLocal,
  type SourcesConfig,
} from "./readers.js";

const LABELS: Record<SourceId, string> = {
  "hermes-cloud": "Hermes cloud",
  "hermes-local": "Hermes local",
  codex: "Codex CLI",
};

const STALE_MS = 24 * 60 * 60 * 1000;
const OVERLAP_MS = 10 * 60 * 1000;

export type IngestState = {
  version: 1;
  sources: Record<
    SourceId,
    {
      lastSyncAt: string | null;
      lastError: string | null;
      lastSessionCount: number;
    }
  >;
  /** Metadata only. No message text reaches this file. */
  sessions: Record<string, SessionSummary & { syncedThrough: string | null }>;
};

function emptyState(): IngestState {
  return {
    version: 1,
    sources: {
      "hermes-cloud": {
        lastSyncAt: null,
        lastError: null,
        lastSessionCount: 0,
      },
      "hermes-local": {
        lastSyncAt: null,
        lastError: null,
        lastSessionCount: 0,
      },
      codex: { lastSyncAt: null, lastError: null, lastSessionCount: 0 },
    },
    sessions: {},
  };
}

export function summarize(session: IngestSession): SessionSummary {
  const items = session.turns.flatMap((t) => t.items);
  return {
    id: session.id,
    source: session.source,
    externalId: session.externalId,
    title: session.title,
    model: session.model,
    cwd: session.cwd,
    gitBranch: session.gitBranch,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    archived: session.archived,
    tokens: session.tokens,
    messageCount: session.messageCount,
    turnCount: session.turns.length,
    userTurns: items.filter((i) => i.kind === "user_message").length,
    assistantTurns: items.filter((i) => i.kind === "assistant_message").length,
    toolCalls: items.filter((i) => i.kind === "tool_call").length,
    lastActivityAt: session.endedAt ?? session.startedAt,
    proposalId: null,
  };
}

function sessionDay(session: IngestSession): Date {
  const iso = session.endedAt ?? session.startedAt;
  const date = iso ? new Date(iso) : new Date();
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

export class Ingestion {
  constructor(
    private store: Store,
    private workspace: Workspace,
    private sources: SourcesConfig,
    private proposals: Proposals,
  ) {}

  private async state(): Promise<IngestState> {
    const stored = await this.store.json<IngestState>("ingest", emptyState());
    if (stored.version !== 1) return emptyState();
    return {
      ...emptyState(),
      ...stored,
      sources: { ...emptyState().sources, ...stored.sources },
      sessions: stored.sessions ?? {},
    };
  }

  private async save(state: IngestState) {
    await this.store.putJson("ingest", state);
  }

  async sessions(source?: SourceId): Promise<SessionSummary[]> {
    const state = await this.state();
    return Object.values(state.sessions)
      .filter((s) => !source || s.source === source)
      .sort((a, b) =>
        (b.lastActivityAt ?? "").localeCompare(a.lastActivityAt ?? ""),
      )
      .map(({ syncedThrough: _ignored, ...summary }) => summary);
  }

  async session(id: string) {
    const state = await this.state();
    const found = state.sessions[id];
    if (!found)
      throw new ApiError(
        404,
        "Session not recorded yet; sync the source first.",
      );
    const proposal = found.proposalId
      ? ((await this.proposals.list()).find((p) => p.id === found.proposalId) ??
        null)
      : null;
    const { syncedThrough: _ignored, ...summary } = found;
    return { session: summary, proposal };
  }

  async status(): Promise<SourceStatus[]> {
    const state = await this.state();
    const all = await this.proposals.list();
    return SOURCE_IDS.map((id) => {
      const stored = state.sources[id];
      const own = Object.values(state.sessions).filter((s) => s.source === id);
      const pending = all.filter(
        (p) => p.source === id && p.status === "pending",
      ).length;
      let status: Pick<SourceStatus, "state" | "detail"> = {
        state: "unconfigured",
        detail: "Not configured on this host.",
      };
      if (id === "hermes-cloud") {
        status = this.sources.cloud
          ? { state: "ok", detail: `Connected to ${this.sources.cloud.url}` }
          : {
              state: "unconfigured",
              detail:
                "Set HERMES_URL and HERMES_TOKEN to ingest hosted sessions.",
            };
      }
      if (id === "hermes-local") {
        const file = this.sources.hermesHome
          ? join(this.sources.hermesHome, "state.db")
          : null;
        status =
          file && existsSync(file)
            ? { state: "ok", detail: `Read-only at ${file}` }
            : {
                state: this.sources.hermesHome ? "error" : "unconfigured",
                detail: this.sources.hermesHome
                  ? `No state.db under ${this.sources.hermesHome}. Is Hermes installed here?`
                  : "Set HERMES_HOME to the Hermes install.",
              };
      }
      if (id === "codex") {
        const present =
          this.sources.codexHome &&
          ["state_5.sqlite", "thread_history_1.sqlite"].every((f) =>
            existsSync(join(this.sources.codexHome!, f)),
          );
        status = present
          ? { state: "ok", detail: `Read-only at ${this.sources.codexHome}` }
          : {
              state: this.sources.codexHome ? "error" : "unconfigured",
              detail: this.sources.codexHome
                ? "Codex databases were not found in the expected shape."
                : "Set CODEX_HOME for the Codex install.",
            };
      }
      if (status.state === "ok" && stored.lastError)
        status = { state: "error", detail: stored.lastError };
      else if (
        status.state === "ok" &&
        stored.lastSyncAt &&
        Date.now() - Date.parse(stored.lastSyncAt) > STALE_MS
      )
        status = {
          state: "stale",
          detail: `Last synced ${new Date(stored.lastSyncAt).toLocaleString()}.`,
        };
      else if (status.state === "ok" && stored.lastSyncAt && !own.length)
        status = {
          state: "empty",
          detail: "Connected, but no sessions matched.",
        };
      return {
        id,
        label: LABELS[id],
        ...status,
        lastSyncAt: stored.lastSyncAt,
        sessionCount: own.length,
        pendingProposals: pending,
      };
    });
  }

  async sync(source: SourceId): Promise<SyncResult> {
    if (!SOURCE_IDS.includes(source)) throw new ApiError(400, "Unknown source");
    const state = await this.state();
    const stored = state.sources[source];
    const runStartedAt = new Date().toISOString();
    let since = stored.lastSyncAt;
    if (since) since = new Date(Date.parse(since) - OVERLAP_MS).toISOString();

    const perSession: Record<string, string> = {};
    for (const summary of Object.values(state.sessions))
      if (summary.source === source && summary.syncedThrough)
        perSession[summary.id] = summary.syncedThrough;

    let read;
    try {
      read =
        source === "hermes-cloud"
          ? await readHermesCloud(this.sources, { since })
          : source === "hermes-local"
            ? await readHermesLocal(this.sources, { since, perSession })
            : await readCodex(this.sources, { since });
    } catch (e) {
      const detail = (e as Error).message;
      state.sources[source] = {
        ...stored,
        lastError: detail,
        lastSyncAt: stored.lastSyncAt,
      };
      await this.save(state);
      return {
        source,
        state: "error",
        detail,
        sessionsRead: 0,
        proposalsCreated: 0,
        skipped: 0,
      };
    }

    const entries = await this.store.list();
    const notes = entries.filter((e) => e.kind === "file").map((e) => e.path);
    let settings: LinkSettings;
    try {
      settings = await readLinkSettings(this.workspace.root);
    } catch {
      settings = { useMarkdownLinks: false, newLinkFormat: "shortest" };
    }

    let created = 0;
    let skipped = 0;
    const failures: string[] = [];
    for (const session of read.sessions) {
      try {
        const key = `${session.source}:${session.externalId}`;
        const previous = state.sessions[key];
        // A source may return a session unchanged because of the overlap window.
        const fingerprint = session.endedAt ?? session.startedAt ?? "";
        if (
          previous?.proposalId &&
          previous.syncedThrough &&
          fingerprint &&
          fingerprint <= previous.syncedThrough
        ) {
          skipped++;
          continue;
        }
        const digest = extractDigest(session, { notes, links: settings });
        const targetPath = dailyPath(
          this.workspace.dailyPattern,
          sessionDay(session),
        );
        if (isExcluded(targetPath, this.workspace.excludes)) {
          skipped++;
          continue;
        }
        const result = await this.proposals.create({
          session,
          digest,
          targetPath,
        });
        if (result.created) created++;
        else skipped++;
        const summary = summarize(session);
        const items = session.turns.flatMap((t) => t.items);
        const lastItem = items[items.length - 1];
        state.sessions[key] = {
          ...summary,
          proposalId: result.proposal.id,
          syncedThrough:
            lastItem?.timestamp ??
            session.endedAt ??
            session.startedAt ??
            runStartedAt,
        };
        // Save after each session so one bad transcript cannot discard the rest.
        await this.save(state);
      } catch (e) {
        failures.push(`${session.id}: ${(e as Error).message}`);
        skipped++;
      }
    }
    state.sources[source] = {
      lastSyncAt: runStartedAt,
      lastError: failures.length
        ? `${failures.length} session(s) could not be processed. ${failures[0]}`
        : null,
      lastSessionCount: read.sessions.length,
    };
    await this.save(state);
    return {
      source,
      state: failures.length
        ? ("error" as const)
        : read.sessions.length
          ? ("ok" as const)
          : ("empty" as const),
      detail:
        read.detail +
        (failures.length ? ` · ${failures.length} session(s) failed` : ""),
      sessionsRead: read.sessions.length,
      proposalsCreated: created,
      skipped,
    };
  }
}
