import type {
  IngestItem,
  IngestSession,
  IngestTurn,
  ItemKind,
  SourceId,
  TurnStatus,
} from "../../shared/types.js";

export type Row = Record<string, unknown>;

const str = (v: unknown, max = 8000): string => {
  if (typeof v === "string") return v.slice(0, max);
  if (v === null || v === undefined) return "";
  try {
    return JSON.stringify(v).slice(0, max);
  } catch {
    return "";
  }
};

const strOrNull = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v : null;

const numOrNull = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Sources mix ISO strings, epoch seconds and epoch milliseconds. */
export function toIso(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" || /^\d+(\.\d+)?$/.test(String(value))) {
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    const ms = n > 1e12 ? n : n > 1e9 ? n * 1000 : n;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function json(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/** Find a file path in free-form tool arguments without storing the arguments. */
export function pathFromArguments(value: unknown): string | null {
  const parsed = json(value);
  if (!parsed || typeof parsed !== "object") return null;
  const walk = (node: unknown, depth: number): string | null => {
    if (depth > 4 || !node || typeof node !== "object") return null;
    const record = node as Record<string, unknown>;
    for (const key of ["path", "file_path", "filePath", "filename", "file"]) {
      const candidate = record[key];
      if (typeof candidate === "string" && candidate.trim())
        return candidate.slice(0, 500);
    }
    for (const key of ["patch", "changes", "files", "edits"])
      if (record[key]) {
        const found = walk(record[key], depth + 1);
        if (found) return found;
      }
    return null;
  };
  return walk(parsed, 0);
}

export function itemKindFor(role: string, displayKind: string): ItemKind {
  if (role === "user") return "user_message";
  if (role === "tool") return "tool_result";
  if (displayKind === "reasoning") return "reasoning";
  if (role === "assistant") return "assistant_message";
  return "unknown";
}

const QUOTA =
  /(quota|usage limit|rate limit|daily limit|out of credits|insufficient_quota)/i;
const INTERRUPTED = /(interrupt|cancel|abort)/i;

export function turnStatus(
  explicit: string | null,
  error: string | null,
  hasAssistantText: boolean,
): TurnStatus {
  const status = (explicit ?? "").toLowerCase();
  const message = `${status} ${error ?? ""}`;
  if (QUOTA.test(message)) return "usage_limited";
  if (INTERRUPTED.test(status)) return "interrupted";
  if (/(error|failed|failure)/.test(status)) return "failed";
  if (/(completed|complete|success|ok|done)/.test(status)) return "completed";
  // Finished is not succeeded: no explicit status and no output is unknown.
  return hasAssistantText ? "completed" : "unknown";
}

function explicitStatus(row: Row): {
  status: string | null;
  error: string | null;
} {
  const metadata = json(row.metadata) as Record<string, unknown> | null;
  const display = str(row.display_kind).toLowerCase();
  const finish = str(row.finish_reason).toLowerCase();
  const status =
    strOrNull(row.complete_status) ??
    strOrNull(row.status) ??
    strOrNull(metadata?.status) ??
    (display.includes("failed") || finish === "error" ? "failed" : null) ??
    (finish === "stop" ? "completed" : null);
  const errValue = row.error ?? row.error_json ?? metadata?.error;
  const error = errValue
    ? str(errValue, 500)
    : (strOrNull(metadata?.error_message) ??
      (display.includes("failed")
        ? "The source recorded a failed turn."
        : null));
  return { status, error };
}

function toolCalls(row: Row): { name: string; filePath: string | null }[] {
  const calls = json(row.tool_calls);
  if (!Array.isArray(calls)) return [];
  const out: { name: string; filePath: string | null }[] = [];
  for (const call of calls.slice(0, 40)) {
    if (!call || typeof call !== "object") continue;
    const c = call as Record<string, unknown>;
    const fn = (c.function ?? c) as Record<string, unknown>;
    out.push({
      name: str(fn.name ?? c.tool_name ?? c.name, 120) || "tool",
      filePath: pathFromArguments(fn.arguments ?? c.arguments ?? c.input),
    });
  }
  return out;
}

/**
 * Hermes stores a flat message stream. Turns are derived at user-message
 * boundaries with deterministic ids, so a re-read produces the same ids.
 */
export function normalizeHermes(
  source: Extract<SourceId, "hermes-cloud" | "hermes-local">,
  sessionRow: Row,
  messageRows: Row[],
): IngestSession {
  const externalId = str(sessionRow.id);
  if (!externalId) throw new Error("Hermes session row has no id");
  const ordered = [...messageRows].sort(
    (a, b) =>
      (toIso(a.timestamp) ?? "").localeCompare(toIso(b.timestamp) ?? "") ||
      str(a.id).localeCompare(str(b.id)),
  );
  const turns: IngestTurn[] = [];
  let current: IngestTurn | null = null;
  let ordinal = 0;
  for (const row of ordered) {
    const role = str(row.role).toLowerCase();
    const display = str(row.display_kind).toLowerCase();
    const text = str(row.content);
    if (role === "user" || !current) {
      const { status, error } = explicitStatus(row);
      current = {
        id: `hermes:${externalId}:${str(row.id) || ordinal}`,
        status: turnStatus(status, error, false),
        error,
        startedAt: toIso(row.timestamp),
        completedAt: null,
        durationMs: null,
        items: [],
      };
      turns.push(current);
    }
    const kind =
      role === "assistant" && !text.trim() && str(row.reasoning).trim()
        ? "reasoning"
        : itemKindFor(role, display);
    const item: IngestItem = {
      id: `${source}:${externalId}:${str(row.id) || ordinal}`,
      ordinal: ordinal++,
      kind,
      role:
        role === "user" ||
        role === "assistant" ||
        role === "system" ||
        role === "tool"
          ? (role as IngestItem["role"])
          : null,
      // Messages keep their text in memory for extraction. Tool output is
      // capped and never stored; the digest only keeps counts and paths.
      text:
        kind === "tool_result" || kind === "tool_call"
          ? text.slice(0, 600)
          : text,
      toolName: strOrNull(row.tool_name),
      filePath: null,
      timestamp: toIso(row.timestamp),
    };
    current.items.push(item);
    for (const call of toolCalls(row)) {
      current.items.push({
        id: `${item.id}:call:${current.items.length}`,
        ordinal: ordinal++,
        kind: "tool_call",
        role: "assistant",
        text: "",
        toolName: call.name,
        filePath: call.filePath,
        timestamp: item.timestamp,
      });
    }
    if (role === "assistant") {
      const { status, error } = explicitStatus(row);
      current.status = turnStatus(status, error, !!text.trim());
      current.error = error;
      current.completedAt = toIso(row.timestamp);
    }
  }
  const last = ordered[ordered.length - 1];
  return {
    id: `${source}:${externalId}`,
    source,
    externalId,
    title:
      str(sessionRow.title) ||
      str(sessionRow.first_user_message, 120) ||
      "Untitled session",
    model: strOrNull(sessionRow.model),
    cwd: strOrNull(sessionRow.cwd),
    gitBranch: strOrNull(sessionRow.git_branch),
    startedAt: toIso(
      sessionRow.started_at ?? sessionRow.created_at ?? ordered[0]?.timestamp,
    ),
    endedAt: toIso(sessionRow.last_activity_at ?? last?.timestamp),
    archived: sessionRow.archived === true || sessionRow.archived === 1,
    tokens:
      numOrNull(sessionRow.tokens) ??
      (numOrNull(sessionRow.input_tokens) !== null ||
      numOrNull(sessionRow.output_tokens) !== null
        ? (numOrNull(sessionRow.input_tokens) ?? 0) +
          (numOrNull(sessionRow.output_tokens) ?? 0)
        : null),
    messageCount: numOrNull(sessionRow.message_count) ?? ordered.length,
    turns,
  };
}

function codexKind(type: string): ItemKind {
  const t = type.toLowerCase();
  if (t.includes("reasoning")) return "reasoning";
  if (
    t.includes("patch") ||
    t.includes("file_edit") ||
    t.includes("file_change")
  )
    return "file_edit";
  if (t.includes("output") || t.includes("result")) return "tool_result";
  if (t.includes("call") || t.includes("tool")) return "tool_call";
  if (t.includes("user")) return "user_message";
  if (t.includes("assistant") || t === "message") return "assistant_message";
  return "unknown";
}

function itemText(parsed: Record<string, unknown>): string {
  const direct = str(parsed.text ?? parsed.message ?? parsed.output, 4000);
  if (direct) return direct;
  const content = parsed.content;
  if (typeof content === "string") return content.slice(0, 4000);
  if (Array.isArray(content))
    return content
      .map((part) =>
        part && typeof part === "object"
          ? str((part as Record<string, unknown>).text, 4000)
          : "",
      )
      .filter(Boolean)
      .join("\n")
      .slice(0, 4000);
  return "";
}

export function normalizeCodexItem(row: Row, ordinal: number): IngestItem {
  const type = str(row.item_type) || "unknown";
  const parsed = (json(row.item_json) ?? {}) as Record<string, unknown>;
  const kind = codexKind(type);
  const roleValue = str(parsed.role).toLowerCase();
  const role =
    kind === "user_message"
      ? "user"
      : kind === "assistant_message"
        ? "assistant"
        : kind === "tool_call" || kind === "tool_result"
          ? "tool"
          : roleValue === "user" || roleValue === "assistant"
            ? (roleValue as IngestItem["role"])
            : null;
  const filePath =
    strOrNull(parsed.path) ??
    pathFromArguments(parsed.arguments ?? parsed.input ?? parsed.patch);
  return {
    id: `codex:${str(row.thread_id)}:${str(row.id ?? row.item_id ?? ordinal)}`,
    ordinal,
    kind:
      kind === "assistant_message" && roleValue === "user"
        ? "user_message"
        : kind,
    role: kind === "assistant_message" && roleValue === "user" ? "user" : role,
    text: kind === "tool_result" ? "" : itemText(parsed),
    toolName:
      strOrNull(parsed.name) ??
      strOrNull(parsed.tool_name) ??
      (kind === "tool_call" ? type : null),
    filePath,
    timestamp: toIso(row.created_at ?? row.created_at_ms ?? row.timestamp),
  };
}

export function normalizeCodex(
  thread: Row,
  turnRows: Row[],
  itemRows: Row[],
): IngestSession {
  const externalId = str(thread.id);
  if (!externalId) throw new Error("Codex thread row has no id");
  const byTurn = new Map<string, Row[]>();
  itemRows.forEach((row) => {
    const turnId = str(row.turn_id);
    byTurn.set(turnId, [...(byTurn.get(turnId) ?? []), row]);
  });
  const turns: IngestTurn[] = turnRows.map((row) => {
    const turnId = str(row.id ?? row.turn_id);
    const errorJson = json(row.error_json) as Record<string, unknown> | null;
    const error = row.error_json
      ? str(errorJson?.message ?? row.error_json, 500)
      : null;
    const items = (byTurn.get(turnId) ?? []).map((item, index) =>
      normalizeCodexItem(item, index),
    );
    const hasAssistant = items.some(
      (i) => i.kind === "assistant_message" && !!i.text.trim(),
    );
    return {
      id: `codex:${externalId}:${turnId}`,
      status: turnStatus(strOrNull(row.status), error, hasAssistant),
      error,
      startedAt: toIso(row.started_at),
      completedAt: toIso(row.completed_at),
      durationMs: numOrNull(row.duration_ms),
      items,
    };
  });
  const lastItem = itemRows[itemRows.length - 1];
  return {
    id: `codex:${externalId}`,
    source: "codex",
    externalId,
    title:
      str(thread.title) ||
      str(thread.first_user_message, 120) ||
      "Untitled Codex thread",
    model: strOrNull(thread.model),
    cwd: strOrNull(thread.cwd),
    gitBranch: strOrNull(thread.git_branch),
    startedAt: toIso(thread.created_at ?? turnRows[0]?.started_at),
    endedAt: toIso(
      thread.updated_at_ms ?? thread.updated_at ?? lastItem?.created_at,
    ),
    archived: thread.archived === true || thread.archived === 1,
    tokens: numOrNull(thread.tokens_used),
    messageCount: itemRows.length,
    turns,
  };
}
