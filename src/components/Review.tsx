import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  EffectivePermission,
  Grant,
  Proposal,
  ProposalStatus,
  SessionSummary,
  SourceId,
  SourceStatus,
  SyncResult,
} from "../../shared/types";
import { api, ApiError, isDemo } from "../api";

const LABELS: Record<SourceId, string> = {
  "hermes-cloud": "Hermes cloud",
  "hermes-local": "Hermes local",
  codex: "Codex",
};
const STATUS_COPY: Record<ProposalStatus, string> = {
  pending: "Pending",
  applied: "Applied",
  rejected: "Rejected",
  conflict: "Needs rebase",
};

function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const delta = Date.now() - Date.parse(iso);
  if (!Number.isFinite(delta) || delta < 0) return "just now";
  const minutes = Math.round(delta / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

const stateTone: Record<SourceStatus["state"], string> = {
  ok: "",
  empty: "warning",
  stale: "warning",
  error: "danger",
  unconfigured: "muted",
};

export function Review({ openNote }: { openNote: (path: string) => void }) {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [sources, setSources] = useState<SourceStatus[]>([]);
  const [filter, setFilter] = useState<ProposalStatus | "all">("pending");
  const [sourceFilter, setSourceFilter] = useState<SourceId | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [permission, setPermission] = useState<EffectivePermission | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [syncResults, setSyncResults] = useState<SyncResult[]>([]);
  const [showSourcePanel, setShowSourcePanel] = useState(false);

  const load = useCallback(async () => {
    const [p, s, src] = await Promise.all([
      api.proposals(),
      api.sessions(),
      api.sources(),
    ]);
    setProposals(p);
    setSessions(s);
    setSources(src);
    setSelectedId((current) => current ?? p[0]?.id ?? null);
    return p;
  }, []);

  useEffect(() => {
    load()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [load]);

  const visible = useMemo(
    () =>
      proposals.filter(
        (p) =>
          (filter === "all" || p.status === filter) &&
          (sourceFilter === "all" || p.source === sourceFilter),
      ),
    [proposals, filter, sourceFilter],
  );
  const selected = proposals.find((p) => p.id === selectedId) ?? visible[0] ?? null;

  useEffect(() => {
    if (!selected) {
      setPermission(null);
      return;
    }
    const verb = selected.baseRevision ? "append" : "write";
    api
      .permission(selected.principal, selected.targetPath, verb, selected.sessionId)
      .then(setPermission)
      .catch(() => setPermission(null));
  }, [selected?.id, selected?.baseRevision, selected?.denial]);

  const session = sessions.find((s) => s.id === selected?.sessionId);
  const sessionHref = selected?.sessionId ?? "";

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
    } catch (e) {
      const err = e as ApiError;
      const data = err.data as { proposal?: Proposal; code?: string } | undefined;
      if (data?.proposal) {
        setProposals((all) =>
          all.map((p) => (p.id === data.proposal!.id ? data.proposal! : p)),
        );
        if (err.status === 409) setMessage("");
      }
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function sync() {
    await run(async () => {
      const results = await api.sync("all");
      setSyncResults(results);
      await load();
      const failed = results.filter((r) => r.state === "error");
      setMessage(
        failed.length
          ? `${failed.length} source(s) could not be read. Nothing was invented.`
          : "Sync finished. Check each source below.",
      );
    });
  }

  async function apply(proposal: Proposal) {
    await run(async () => {
      const result = await api.applyProposal(proposal);
      setProposals((all) =>
        all.map((p) => (p.id === result.proposal.id ? result.proposal : p)),
      );
      setMessage(result.detail);
    });
  }

  async function reject(proposal: Proposal) {
    await run(async () => {
      const next = await api.rejectProposal(proposal);
      setProposals((all) => all.map((p) => (p.id === next.id ? next : p)));
      setMessage("Proposal rejected. It stays in the record.");
    });
  }

  async function rebase(proposal: Proposal) {
    await run(async () => {
      const next = await api.rebaseProposal(proposal);
      setProposals((all) => all.map((p) => (p.id === next.id ? next : p)));
      setMessage("Base revision updated. Review the note again before applying.");
    });
  }

  async function grant(proposal: Proposal) {
    await run(async () => {
      const folder = proposal.targetPath.includes("/")
        ? proposal.targetPath.slice(0, proposal.targetPath.lastIndexOf("/")) +
          "/**"
        : proposal.targetPath;
      const created: Grant = await api.createGrant({
        principal: proposal.principal,
        scope: {
          workspaceId: "x-canonical",
          globs: [folder],
          notePaths: [],
          sessionId: null,
          taskId: null,
        },
        verbs: ["append", "write"],
        note: `Granted while reviewing ${proposal.title}`,
      });
      setMessage(
        `Granted ${created.verbs.join(" + ")} on ${folder}. Audit entry written.`,
      );
      const verb = proposal.baseRevision ? "append" : "write";
      setPermission(
        await api.permission(
          proposal.principal,
          proposal.targetPath,
          verb,
          proposal.sessionId,
        ),
      );
    });
  }

  const count = (status: ProposalStatus | "all") =>
    proposals.filter(
      (p) =>
        (status === "all" || p.status === status) &&
        (sourceFilter === "all" || p.source === sourceFilter),
    ).length;

  return (
    <section className="review-layout">
      <aside className="review-rail">
        <div className="pane-heading">
          <strong>Review</strong>
          <span className="micro">
            {count("pending")} PENDING · {isDemo ? "SAMPLE" : "RECORDED"}
          </span>
        </div>
        <div className="review-filters">
          {(["pending", "applied", "rejected", "all"] as const).map((s) => (
            <button
              key={s}
              aria-pressed={filter === s}
              className={"chip " + (filter === s ? "selected" : "")}
              onClick={() => setFilter(s)}
            >
              {s === "all" ? "All" : STATUS_COPY[s]} ({count(s)})
            </button>
          ))}
        </div>
        <label className="sr-only" htmlFor="review-source">
          Filter by source
        </label>
        <select
          id="review-source"
          className="review-source"
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as SourceId | "all")}
        >
          <option value="all">All sources</option>
          {(Object.keys(LABELS) as SourceId[]).map((id) => (
            <option key={id} value={id}>
              {LABELS[id]}
            </option>
          ))}
        </select>

        <div className="review-list">
          {loading ? (
            <p className="muted" role="status">
              Reading recorded sessions…
            </p>
          ) : !visible.length ? (
            <p className="empty-copy">
              {filter === "pending"
                ? "Nothing waiting for review."
                : "No proposals in this state."}
            </p>
          ) : (
            visible.map((p) => (
              <button
                key={p.id}
                className={"review-row " + (selected?.id === p.id ? "selected" : "")}
                onClick={() => setSelectedId(p.id)}
              >
                <span className="review-row-top">
                  <strong>{p.title}</strong>
                  <span className={"tag " + p.status}>{STATUS_COPY[p.status]}</span>
                </span>
                <span className="review-row-meta">
                  {LABELS[p.source]} · {timeAgo(p.createdAt)} ·{" "}
                  {p.targetPath.split("/").pop()}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="source-panel">
          <div className="pane-heading">
            <strong>Sources</strong>
            <button
              className="quiet"
              onClick={() => setShowSourcePanel(!showSourcePanel)}
              aria-expanded={showSourcePanel}
            >
              {showSourcePanel ? "Hide" : "Details"}
            </button>
          </div>
          <button className="primary wide" disabled={busy} onClick={() => void sync()}>
            {busy ? "Syncing…" : "Sync sources"}
          </button>
          <ul className="source-list">
            {sources.map((s) => (
              <li key={s.id} title={s.detail}>
                <span
                  className={"status-dot " + (stateTone[s.state] || "")}
                  aria-hidden="true"
                />
                <span className="source-name">{s.label}</span>
                <span className="source-state">{s.state}</span>
              </li>
            ))}
          </ul>
          {showSourcePanel && (
            <ul className="source-detail">
              {sources.map((s) => (
                <li key={s.id}>
                  <strong>{s.label}</strong>
                  <span>{s.detail}</span>
                  <small>
                    {s.sessionCount} session(s) · synced {timeAgo(s.lastSyncAt)}
                  </small>
                </li>
              ))}
            </ul>
          )}
          {syncResults.length > 0 && (
            <ul className="sync-results">
              {syncResults.map((r) => (
                <li key={r.source}>
                  {LABELS[r.source]}: {r.state} — {r.detail}
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      <div className="review-detail">
        {error && (
          <div role="alert" className="notice error">
            {error}
          </div>
        )}
        {message && (
          <div role="status" className="notice success">
            {message}
          </div>
        )}
        {!selected ? (
          <div className="editor-empty">
            <span className="empty-glyph">◈</span>
            <h2>Nothing to review yet.</h2>
            <p>
              Agent OS reads what Hermes and Codex already recorded, extracts
              decisions and next actions, and asks before touching a note.
            </p>
            <button className="primary" disabled={busy} onClick={() => void sync()}>
              Sync sources
            </button>
            <small>
              {isDemo
                ? "This preview uses sample sessions. Sync only replays them."
                : "Sources stay read-only. Raw transcripts never reach your notes."}
            </small>
          </div>
        ) : (
          <>
            <div className="review-heading">
              <div>
                <span className="eyebrow">
                  {LABELS[selected.source]} · {selected.principal}
                </span>
                <h2>{selected.title}</h2>
                <p className="review-sub">
                  Session <code>{sessionHref}</code> ·{" "}
                  {session ? `${session.turnCount} turn(s) · ${session.toolCalls} tool call(s)` : "metadata only"}
                </p>
              </div>
              <span className={"tag large " + selected.status}>
                {STATUS_COPY[selected.status]}
              </span>
            </div>

            {selected.denial && (
              <div className="notice permission" role="status">
                <strong>Needs permission.</strong> {selected.denial}{" "}
                {permission && !permission.allowed && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => void grant(selected)}
                  >
                    Grant append + write to{" "}
                    {selected.targetPath.includes("/")
                      ? selected.targetPath.slice(
                          0,
                          selected.targetPath.lastIndexOf("/"),
                        ) + "/**"
                      : selected.targetPath}
                  </button>
                )}
              </div>
            )}
            {!selected.denial && permission && !permission.allowed && (
              <div className="notice permission" role="status">
                <strong>This agent can propose but not write here.</strong>{" "}
                {permission.reason}{" "}
                <button className="primary" disabled={busy} onClick={() => void grant(selected)}>
                  Grant append + write
                </button>
              </div>
            )}
            {selected.status === "conflict" && (
              <div className="notice warning" role="alert">
                <strong>Note changed since this proposal.</strong> Your draft is
                retained.{" "}
                <button disabled={busy} onClick={() => void rebase(selected)}>
                  Rebase to the current revision
                </button>
              </div>
            )}

            <div className="digest">
              <div className="digest-main">
                <h3>What happened</h3>
                <p>{selected.digest.summary}</p>
                {selected.digest.decisions.length > 0 && (
                  <>
                    <h3>Decisions</h3>
                    <ul>
                      {selected.digest.decisions.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  </>
                )}
                {selected.digest.actions.length > 0 && (
                  <>
                    <h3>Next actions</h3>
                    <ul className="actions">
                      {selected.digest.actions.map((a) => (
                        <li key={a}>
                          <span aria-hidden="true">☐</span> {a}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <h3>Proposed note update</h3>
                <p className="muted small">
                  Appends to <code>{selected.targetPath}</code>
                  {selected.baseRevision
                    ? ` at revision ${selected.baseRevision.slice(0, 8)}`
                    : " (new note)"}
                  . Obsidian links follow your vault settings.
                </p>
                <pre className="proposal-text">{selected.content}</pre>
              </div>
              <aside className="digest-side">
                <h3>Outcome</h3>
                <span className={"tag outcome " + (selected.digest.outcome ?? "unknown")}>
                  {selected.digest.outcome === "completed"
                    ? "Completed"
                    : selected.digest.outcome === "usage_limited"
                      ? "Usage limited"
                      : selected.digest.outcome === "unknown"
                        ? "Unrecorded"
                        : selected.digest.outcome}
                </span>
                <h3>Activity</h3>
                <p className="small">
                  {selected.digest.toolCalls} tool call(s)
                  {selected.digest.files.length
                    ? ` · ${selected.digest.files.length} file(s) touched`
                    : ""}
                </p>
                {selected.digest.noteRefs.length > 0 && (
                  <>
                    <h3>Notes referenced</h3>
                    <ul className="refs">
                      {selected.digest.noteRefs.map((r) => (
                        <li key={r.path}>
                          <button
                            className="link-button"
                            onClick={() => openNote(r.path)}
                          >
                            {r.link}
                          </button>
                          <small>{r.reason}</small>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <h3>Session</h3>
                <p className="small">
                  {session
                    ? `${session.externalId} · ${session.messageCount ?? 0} messages`
                    : "Not in the local index"}
                </p>
              </aside>
            </div>

            <div className="review-actions">
              {selected.status === "applied" ? (
                <>
                  <span className="muted">
                    Applied {timeAgo(selected.decidedAt)} · revision{" "}
                    {selected.appliedRevision?.slice(0, 8) ?? "?"}
                  </span>
                  <button className="primary" onClick={() => openNote(selected.targetPath)}>
                    Open in Notes ↗
                  </button>
                </>
              ) : selected.status === "rejected" ? (
                <span className="muted">Rejected {timeAgo(selected.decidedAt)}.</span>
              ) : (
                <>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => void apply(selected)}
                  >
                    {busy ? "Working…" : "Apply to note"}
                  </button>
                  <button disabled={busy} onClick={() => void reject(selected)}>
                    Reject
                  </button>
                  <span className="muted small">
                    One chokepoint checks permission, revision and writes an audit entry.
                  </span>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
