import { homedir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";
import {
  openReadOnly,
  hasTable,
  projection,
  selectRows,
  tableColumns,
} from "./sqlite.js";
import { normalizeCodex, normalizeHermes, type Row } from "./normalize.js";
import type { IngestSession } from "../../shared/types.js";

export type SourcesConfig = {
  hermesHome: string | null;
  codexHome: string | null;
  cloud: { url: string; token: string } | null;
};

export function resolveSources(
  env: NodeJS.ProcessEnv = process.env,
): SourcesConfig {
  const home = homedir();
  const hermesHome = [
    env.HERMES_HOME,
    join(home, ".hermes"),
    join(home, ".config", "hermes"),
  ].find((p): p is string => !!p && existsSync(join(p, "state.db")));
  const codexHome = [env.CODEX_HOME, join(home, ".codex")].find(
    (p): p is string => !!p && existsSync(p),
  );
  const url = env.HERMES_URL?.replace(/\/+$/, "") || null;
  const token = env.HERMES_TOKEN || null;
  return {
    // A configured-but-missing home stays visible as an error; an absent
    // default stays unconfigured rather than claiming the host is broken.
    hermesHome: hermesHome ?? env.HERMES_HOME ?? null,
    codexHome: codexHome ?? env.CODEX_HOME ?? null,
    cloud: url && token ? { url, token } : null,
  };
}

export type ReadResult = {
  sessions: IngestSession[];
  detail: string;
};

const HERMES_SESSION_COLUMNS = [
  "id",
  "source",
  "chat_type",
  "model",
  "cwd",
  "git_branch",
  "title",
  "last_activity_at",
  "created_at",
  "started_at",
  "ended_at",
  "message_count",
  "tokens",
  "input_tokens",
  "output_tokens",
  "archived",
];

const HERMES_MESSAGE_COLUMNS = [
  "id",
  "session_id",
  "role",
  "content",
  "tool_name",
  "tool_calls",
  "timestamp",
  "display_kind",
  "reasoning",
  "finish_reason",
  "complete_status",
  "status",
  "metadata",
];

export async function readHermesLocal(
  cfg: SourcesConfig,
  opts: {
    since?: string | null;
    perSession?: Record<string, string>;
    limit?: number;
  },
): Promise<ReadResult> {
  if (!cfg.hermesHome) throw new Error("Hermes home not found");
  const file = join(cfg.hermesHome, "state.db");
  if (!existsSync(file)) throw new Error(`No state.db at ${cfg.hermesHome}`);
  const db = openReadOnly(file);
  try {
    if (!hasTable(db, "sessions") || !hasTable(db, "messages"))
      throw new Error("Hermes state.db has no sessions/messages tables");
    const sessionCols = projection(db, "sessions", HERMES_SESSION_COLUMNS);
    const timeCol = sessionCols.includes("last_activity_at")
      ? "last_activity_at"
      : sessionCols.includes("created_at")
        ? "created_at"
        : null;
    const since = opts.since ?? null;
    const where = timeCol && since ? `${timeCol} > ?` : "";
    const sessionRows = selectRows(
      db,
      "sessions",
      HERMES_SESSION_COLUMNS,
      where,
      since ? [since] : [],
      timeCol ? `${timeCol} asc` : "",
      opts.limit ?? 50,
    );
    const messageCols = projection(db, "messages", HERMES_MESSAGE_COLUMNS);
    const messageTime = messageCols.includes("timestamp") ? "timestamp" : null;
    const sessions = sessionRows.map((session) => {
      const id = String(session.id);
      const cursor = opts.perSession?.[`hermes-local:${id}`];
      const conditions = ["session_id = ?"];
      const params: string[] = [id];
      if (messageTime && cursor) {
        conditions.push(`${messageTime} > ?`);
        params.push(cursor);
      }
      const messages = selectRows(
        db,
        "messages",
        HERMES_MESSAGE_COLUMNS,
        conditions.join(" and "),
        params,
        messageTime ? `${messageTime} asc` : "",
        2000,
      );
      return normalizeHermes("hermes-local", session, messages);
    });
    return {
      sessions,
      detail: `${sessions.length} session(s) after ${since ?? "the beginning"}`,
    };
  } finally {
    db.close();
  }
}

const CODEX_THREAD_COLUMNS = [
  "id",
  "title",
  "model",
  "cwd",
  "git_branch",
  "tokens_used",
  "archived",
  "updated_at_ms",
  "updated_at",
  "created_at",
  "first_user_message",
  "preview",
];

const CODEX_TURN_COLUMNS = [
  "id",
  "turn_id",
  "thread_id",
  "status",
  "error_json",
  "started_at",
  "completed_at",
  "duration_ms",
];

const CODEX_ITEM_COLUMNS = [
  "id",
  "item_id",
  "thread_id",
  "turn_id",
  "item_type",
  "item_json",
  "created_at",
  "created_at_ms",
  "timestamp",
  "ts",
  "rowid",
];

export async function readCodex(
  cfg: SourcesConfig,
  opts: { since?: string | null; limit?: number },
): Promise<ReadResult> {
  if (!cfg.codexHome) throw new Error("Codex home not found");
  const stateFiles = ["state_5.sqlite", "state.sqlite"].filter((f) =>
    existsSync(join(cfg.codexHome!, f)),
  );
  const historyFiles = [
    "thread_history_1.sqlite",
    "thread_history.sqlite",
  ].filter((f) => existsSync(join(cfg.codexHome!, f)));
  if (!stateFiles.length)
    throw new Error(`No Codex state_*.sqlite under ${cfg.codexHome}`);
  if (!historyFiles.length)
    throw new Error(`No Codex thread_history_*.sqlite under ${cfg.codexHome}`);

  const state = openReadOnly(join(cfg.codexHome, stateFiles[0]));
  const history = openReadOnly(join(cfg.codexHome, historyFiles[0]));
  try {
    const threadCols = projection(state, "threads", CODEX_THREAD_COLUMNS);
    const timeCol = threadCols.includes("updated_at_ms")
      ? "updated_at_ms"
      : threadCols.includes("updated_at")
        ? "updated_at"
        : null;
    const since = opts.since ?? null;
    const sinceValue =
      since && timeCol === "updated_at_ms" ? Date.parse(since) || null : since;
    const where = timeCol && sinceValue !== null ? `${timeCol} > ?` : "";
    const threadRows = selectRows(
      state,
      "threads",
      CODEX_THREAD_COLUMNS,
      where,
      where ? [sinceValue!] : [],
      timeCol ? `${timeCol} desc` : "",
      opts.limit ?? 50,
    );
    const turnCols = projection(history, "thread_turns", CODEX_TURN_COLUMNS);
    const turnIdCol = turnCols.includes("id")
      ? "id"
      : turnCols.includes("turn_id")
        ? "turn_id"
        : null;
    const itemCols = projection(history, "thread_items", CODEX_ITEM_COLUMNS);
    const itemOrder = itemCols.includes("rowid")
      ? "rowid asc"
      : itemCols.includes("created_at")
        ? "created_at asc"
        : "";
    const sessions = threadRows.map((thread) => {
      const threadId = String(thread.id);
      const turns = turnIdCol
        ? selectRows(
            history,
            "thread_turns",
            CODEX_TURN_COLUMNS,
            "thread_id = ?",
            [threadId],
            turnIdCol === "id" ? "id asc" : "",
            200,
          )
        : [];
      // Paginate per thread (~482 items on average); cap to keep memory honest.
      const items: Row[] = [];
      for (let offset = 0; offset < 2000; offset += 200) {
        const batch = selectRows(
          history,
          "thread_items",
          CODEX_ITEM_COLUMNS,
          "thread_id = ?",
          [threadId],
          itemOrder,
          200,
          offset,
        );
        items.push(...batch);
        if (batch.length < 200) break;
      }
      return normalizeCodex(thread, turns, items);
    });
    return {
      sessions,
      detail: `${sessions.length} Codex thread(s)`,
    };
  } finally {
    state.close();
    history.close();
  }
}

async function getJson(
  cfg: { url: string; token: string },
  path: string,
): Promise<unknown> {
  const response = await fetch(cfg.url + path, {
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw new Error(
      `Hermes cloud ${path} returned ${response.status} ${response.statusText}`,
    );
  return response.json();
}

function listOf(payload: unknown, keys: string[]): Row[] {
  if (Array.isArray(payload)) return payload as Row[];
  if (payload && typeof payload === "object") {
    for (const key of keys) {
      const value = (payload as Record<string, unknown>)[key];
      if (Array.isArray(value)) return value as Row[];
    }
  }
  return [];
}

export async function readHermesCloud(
  cfg: SourcesConfig,
  opts: { since?: string | null; limit?: number },
): Promise<ReadResult> {
  if (!cfg.cloud) throw new Error("Hermes cloud is not configured");
  const query = new URLSearchParams({ limit: String(opts.limit ?? 50) });
  if (opts.since) query.set("since", opts.since);
  const payload = await getJson(cfg.cloud, `/api/sessions?${query}`);
  const rows = listOf(payload, ["sessions", "data", "items"]);
  const sessions: IngestSession[] = [];
  for (const row of rows) {
    const id = String(row.id ?? row.session_id ?? "");
    if (!id) continue;
    const messagesPayload = await getJson(
      cfg.cloud,
      `/api/sessions/${encodeURIComponent(id)}/messages?limit=500`,
    );
    const messages = listOf(messagesPayload, ["messages", "data", "items"]);
    sessions.push(normalizeHermes("hermes-cloud", row, messages));
  }
  return {
    sessions,
    detail: `${sessions.length} cloud session(s)`,
  };
}
