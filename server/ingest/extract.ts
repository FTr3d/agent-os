import type {
  Digest,
  IngestItem,
  IngestSession,
  TurnStatus,
} from "../../shared/types.js";
import { linkFor, objectRef, type LinkSettings } from "../links.js";

const clean = (text: string) =>
  text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const trim = (text: string, max: number) =>
  text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;

const DECISION =
  /^(?:[-*]\s*)?(?:\*\*)?(?:decision|decided|we decided|i decided|we will|we'll|i will|i'll|i chose|we chose|agreed|conclusion)(?:\*\*)?\s*[:\-—]\s*(.+)$/i;
const ACTION =
  /^(?:[-*]\s*)?(?:\[ \]\s*|todo[:\s]+|next(?:\s+step)?[:\s]+|action[:\s]+|remaining[:\s]+)(.+)$/i;

function lines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function isMessage(item: IngestItem): boolean {
  return item.kind === "user_message" || item.kind === "assistant_message";
}

function candidateNotes(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g))
    found.push(match[1].trim());
  for (const match of text.matchAll(/(?:^|[\s(`'"])([\w./-]+\.md)\b/g))
    found.push(match[1].trim());
  return found;
}

/**
 * Resolve a mentioned path against the real vault. A bare basename is only
 * accepted when it is unique; otherwise the mention is ambiguous and skipped
 * rather than silently pointing at the wrong note.
 */
export function resolveNote(
  candidate: string,
  notes: string[],
): string | null {
  const wanted = candidate.replace(/^\.\//, "").replace(/\\/g, "/");
  if (notes.includes(wanted)) return wanted;
  const suffix = notes.filter((note) => note.endsWith("/" + wanted));
  if (suffix.length === 1) return suffix[0];
  const base = wanted.split("/").pop()!;
  const byBase = notes.filter((note) => note.split("/").pop() === base);
  if (byBase.length === 1) return byBase[0];
  return null;
}

export function extractDigest(
  session: IngestSession,
  options: { notes: string[]; links: LinkSettings },
): Digest {
  const items = session.turns.flatMap((turn) => turn.items);
  const userText = items
    .filter((i) => i.kind === "user_message")
    .map((i) => i.text)
    .filter(Boolean);
  const assistantText = items
    .filter((i) => i.kind === "assistant_message")
    .map((i) => i.text)
    .filter(Boolean);

  const decisions: string[] = [];
  const actions: string[] = [];
  for (const text of assistantText) {
    for (const line of lines(text)) {
      const decision = DECISION.exec(line);
      if (decision && decisions.length < 5) {
        const value = trim(clean(decision[1].replace(/\*\*/g, "")), 200);
        if (value && !decisions.includes(value)) decisions.push(value);
      }
      const action = ACTION.exec(line);
      if (action && actions.length < 8) {
        const value = trim(clean(action[1].replace(/\*\*/g, "")), 200);
        if (value && !actions.includes(value)) actions.push(value);
      }
    }
  }
  for (const text of userText)
    for (const line of lines(text)) {
      const action = ACTION.exec(line);
      if (action && actions.length < 8) {
        const value = trim(clean(action[1].replace(/\*\*/g, "")), 200);
        if (value && !actions.includes(value)) actions.push(value);
      }
    }

  const tools = new Map<string, number>();
  const files = new Set<string>();
  let toolCalls = 0;
  for (const item of items) {
    if (item.kind === "tool_call" || item.kind === "tool_result") {
      if (item.kind === "tool_call") toolCalls++;
      const name = item.toolName?.trim() || "tool";
      tools.set(name, (tools.get(name) ?? 0) + 1);
    }
    if (item.filePath) files.add(item.filePath);
    if (item.kind === "file_edit" && item.text)
      for (const candidate of candidateNotes(item.text))
        files.add(candidate);
  }

  const refs = new Map<string, "mentioned" | "edited">();
  for (const text of [...userText, ...assistantText])
    for (const candidate of candidateNotes(text)) {
      const resolved = resolveNote(candidate, options.notes);
      if (resolved && !refs.has(resolved)) refs.set(resolved, "mentioned");
    }
  for (const file of files) {
    const resolved = resolveNote(file, options.notes);
    if (resolved) refs.set(resolved, "edited");
  }

  const firstUser = userText[0] ?? "";
  const lastTurn = session.turns[session.turns.length - 1];
  const outcome: TurnStatus = lastTurn?.status ?? "unknown";
  const summary = firstUser
    ? trim(clean(firstUser), 280)
    : assistantText[0]
      ? trim(clean(assistantText[0]), 280)
      : "No user or assistant text was recorded.";

  return {
    summary,
    decisions,
    actions,
    toolCalls,
    tools: [...tools.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
    files: [...files].slice(0, 20),
    noteRefs: [...refs.entries()]
      .map(([path, reason]) => ({
        path,
        link: linkFor(path, { notes: options.notes, settings: options.links }),
        reason,
      }))
      .slice(0, 12),
    outcome,
  };
}

function sessionDay(session: IngestSession): string {
  const iso = session.endedAt ?? session.startedAt;
  if (!iso) return "Undated session";
  return iso.slice(0, 10);
}

/** Append-ready Markdown. No raw transcript and no tool output. */
export function renderProposal(
  session: IngestSession,
  digest: Digest,
  options: { existing: boolean; noteLink: (path: string) => string },
): string {
  const ref = objectRef("session", session.id);
  const status =
    digest.outcome === "completed"
      ? "completed"
      : digest.outcome === "usage_limited"
        ? "ended: usage limited"
        : digest.outcome === "unknown"
          ? "outcome unrecorded"
          : digest.outcome;
  const body: string[] = [
    `## ${sessionDay(session)} — ${trim(session.title, 90)}`,
    "",
    `- Source: ${session.source} · ${ref} · ${status}`,
    ...(session.model ? [`- Model: ${session.model}`] : []),
    ...(session.gitBranch ? [`- Branch: ${session.gitBranch}`] : []),
    "",
    "**What happened**",
    "",
    trim(digest.summary, 280),
    "",
  ];
  if (digest.decisions.length) {
    body.push("**Decisions**", "");
    body.push(...digest.decisions.map((d) => `- ${d}`), "");
  }
  if (digest.actions.length) {
    body.push("**Next actions**", "");
    body.push(...digest.actions.map((a) => `- [ ] ${a}`), "");
  }
  if (digest.noteRefs.length) {
    body.push("**Notes**", "");
    body.push(
      ...digest.noteRefs.map(
        (ref) =>
          `- ${options.noteLink(ref.path)} — ${ref.reason === "edited" ? "edited" : "mentioned"}`,
      ),
      "",
    );
  }
  if (digest.toolCalls || digest.files.length) {
    const tools = digest.tools
      .map((t) => `${t.name} ×${t.count}`)
      .join(", ");
    body.push(
      `**Activity** ${digest.toolCalls} tool call${digest.toolCalls === 1 ? "" : "s"}${tools ? ` (${tools})` : ""}${digest.files.length ? ` · ${digest.files.length} file${digest.files.length === 1 ? "" : "s"} touched` : ""}`,
      "",
    );
  }
  body.push(`Agent OS ref: ${ref}`, "");
  const text = body.join("\n");
  if (options.existing) return "\n" + text;
  return `---\nrefs:\n  - ${ref}\n---\n\n` + text;
}
