import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot,
  CalendarDays,
  Inbox,
  ListChecks,
  MessageSquare,
  Play,
} from "lucide-react";
import type {
  Entry,
  Proposal,
  ProposalStatus,
  SourceStatus,
  Task,
  Workspace,
} from "../../shared/types";
import { api, isDemo } from "../api";
import { isSafeNotePath, writeLocation } from "../navigation";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import type { Surface } from "./Sidebar";
import "./today-overview.css";

type DailyWorkspace = Workspace & { dailyPath: string };
type SectionErrors = {
  daily: string;
  tasks: string;
  reviews: string;
  sources: string;
};

const NO_ERRORS: SectionErrors = {
  daily: "",
  tasks: "",
  reviews: "",
  sources: "",
};

const REVIEW_LABELS: Record<ProposalStatus, string> = {
  pending: "Pending",
  applied: "Applied",
  rejected: "Rejected",
  conflict: "Needs rebase",
};

const SOURCE_LABELS: Record<SourceStatus["state"], string> = {
  ok: "Read ok",
  empty: "No sessions",
  stale: "Stale",
  error: "Read error",
  unconfigured: "Not configured",
};

function messageOf(reason: unknown): string {
  return reason instanceof Error && reason.message
    ? reason.message
    : "This section could not be read.";
}

function SectionError({
  message,
  retryLabel,
  onRetry,
}: {
  message: string;
  retryLabel: string;
  onRetry: () => void;
}) {
  return (
    <div role="alert" className="notice error today-error">
      <span>{message}</span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={retryLabel}
        onClick={onRetry}
      >
        Retry
      </Button>
    </div>
  );
}

export function Today({
  navigate,
  openWork,
  openNote,
}: {
  navigate: (s: Surface) => void;
  openWork: (task: Task) => void;
  /**
   * Optional shell hook. When present it must route through the shell's
   * unsaved-draft guard. Without it, Today writes the addressable Notes
   * location and lets the existing popstate contract open the note.
   */
  openNote?: (path: string) => void;
}) {
  const [dailyPath, setDailyPath] = useState<string | null>(null);
  const [dailyExists, setDailyExists] = useState<boolean | null>(null);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [sources, setSources] = useState<SourceStatus[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [dailyBusy, setDailyBusy] = useState(false);
  const [errors, setErrors] = useState<SectionErrors>(NO_ERRORS);
  const generation = useRef(0);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    const run = ++generation.current;
    const current = () => mounted.current && run === generation.current;
    setLoading(true);
    setErrors(NO_ERRORS);

    const nextErrors = { ...NO_ERRORS };
    let path: string | null = null;

    // The server serializes API work. Load one section at a time so a first
    // paint never queues a burst of overview requests ahead of the user's own
    // navigation, note or task actions.
    try {
      const nextTasks = await api.tasks();
      if (!current()) return;
      setTasks(nextTasks);
    } catch (error) {
      if (!current()) return;
      setTasks(null);
      nextErrors.tasks = messageOf(error);
    }

    try {
      const workspace = (await api.workspace()) as DailyWorkspace;
      if (!current()) return;
      path = workspace.dailyPath;
      setDailyPath(path);
    } catch (error) {
      if (!current()) return;
      setDailyPath(null);
      nextErrors.daily = messageOf(error);
    }

    try {
      const all: Entry[] = await api.entries();
      if (!current()) return;
      setDailyExists(
        path
          ? all.some((entry) => entry.kind === "file" && entry.path === path)
          : null,
      );
      if (!path && !nextErrors.daily) {
        nextErrors.daily = "The workspace daily-note path is unavailable.";
      }
    } catch (error) {
      if (!current()) return;
      setDailyExists(null);
      if (!nextErrors.daily) nextErrors.daily = messageOf(error);
    }

    try {
      const nextProposals = await api.proposals();
      if (!current()) return;
      setProposals(nextProposals);
    } catch (error) {
      if (!current()) return;
      setProposals(null);
      nextErrors.reviews = messageOf(error);
    }

    try {
      const nextSources = await api.sources();
      if (!current()) return;
      setSources(nextSources);
    } catch (error) {
      if (!current()) return;
      setSources(null);
      nextErrors.sources = messageOf(error);
    }

    if (!current()) return;
    setErrors(nextErrors);
    setLoading(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      generation.current += 1;
    };
  }, [load]);

  async function openDaily() {
    setDailyBusy(true);
    setErrors((current) => ({ ...current, daily: "" }));
    try {
      // The daily API reads the existing note or creates it on this explicit
      // click. Nothing about mounting this surface touches the file.
      const note = await api.daily();
      if (!mounted.current) return;
      if (!isSafeNotePath(note.path)) {
        setErrors((current) => ({
          ...current,
          daily: "The daily note path is not safe to open.",
        }));
        return;
      }
      setDailyPath(note.path);
      setDailyExists(true);
      if (openNote) {
        openNote(note.path);
        return;
      }
      writeLocation({ surface: "Notes", path: note.path });
      window.dispatchEvent(new PopStateEvent("popstate"));
    } catch (error) {
      if (mounted.current) {
        setErrors((current) => ({ ...current, daily: messageOf(error) }));
      }
    } finally {
      if (mounted.current) setDailyBusy(false);
    }
  }

  const actionableTasks =
    tasks?.filter((task) => task.status === "ready" || task.status === "doing") ??
    [];
  const waitingReviews =
    proposals?.filter(
      (proposal) =>
        proposal.status === "pending" || proposal.status === "conflict",
    ) ?? [];
  const conflicts = waitingReviews.filter(
    (proposal) => proposal.status === "conflict",
  ).length;
  const sessionTotal =
    sources?.reduce((total, source) => total + source.sessionCount, 0) ?? 0;
  const configuredSources =
    sources?.filter((source) => source.state !== "unconfigured") ?? [];
  const dailyDate = dailyPath
    ? (dailyPath.split("/").pop() ?? dailyPath).replace(/\.md$/i, "")
    : null;

  return (
    <div className="today-overview">
      <div className="today-main">
        <section
          className="today-section today-note-section"
          aria-labelledby="today-note-heading"
        >
          <div className="today-section-head">
            <div>
              <h2 id="today-note-heading">Today&apos;s note</h2>
              <p>
                {isDemo
                  ? "A sample daily note kept in this browser."
                  : "One ordinary Markdown note for today, beside your other notes."}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Refresh daily overview"
              onClick={() => void load()}
            >
              Refresh
            </Button>
          </div>

          {errors.daily && (
            <SectionError
              message={errors.daily}
              retryLabel="Retry loading the daily note"
              onRetry={() => void load()}
            />
          )}

          {loading && dailyPath === null ? (
            <p className="today-loading" role="status">
              Reading the workspace…
            </p>
          ) : dailyPath ? (
            <div className="today-note">
              <div className="today-note-top">
                <span className="today-date">
                  <CalendarDays aria-hidden="true" size={16} />
                  {dailyDate}
                </span>
                <Badge variant={dailyExists ? "secondary" : "outline"}>
                  {dailyExists === null
                    ? "Status unknown"
                    : dailyExists
                      ? "Saved"
                      : "Not created yet"}
                </Badge>
              </div>
              <code className="today-path">{dailyPath}</code>
              <p className="today-note-copy">
                {dailyExists === true
                  ? "Today's entry already exists. Open it to read or write."
                  : dailyExists === false
                    ? "No entry exists for today. Creating it is your choice."
                    : "The note's presence could not be checked."}
              </p>
              <div className="today-actions">
                <Button
                  type="button"
                  onClick={() => void openDaily()}
                  disabled={dailyBusy}
                >
                  {dailyBusy
                    ? "Opening…"
                    : dailyExists === true
                      ? "Open today's note"
                      : dailyExists === false
                        ? "Create today's note"
                        : "Open or create today's note"}
                </Button>
                <span className="today-hint">
                  {dailyExists === false
                    ? "Nothing is created until you choose this."
                    : "Opening never changes the file."}
                </span>
              </div>
            </div>
          ) : (
            <p className="today-empty">
              The daily note is unavailable until the workspace responds.
            </p>
          )}
        </section>

        <section className="today-section" aria-labelledby="today-tasks-heading">
          <div className="today-section-head">
            <div>
              <h2 id="today-tasks-heading">Ready for your attention</h2>
              <p>
                Tasks that already have a brief, moved to Ready or In progress.
              </p>
            </div>
            {actionableTasks.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigate("Kanban")}
              >
                Open Kanban
              </Button>
            )}
          </div>

          {errors.tasks && (
            <SectionError
              message={errors.tasks}
              retryLabel="Retry loading tasks"
              onRetry={() => void load()}
            />
          )}

          {!tasks && !errors.tasks ? (
            <p className="today-loading" role="status">
              Reading tasks…
            </p>
          ) : tasks && actionableTasks.length > 0 ? (
            <ul className="today-task-list">
              {actionableTasks.map((task) => (
                <li className="today-task" key={task.id}>
                  <div className="today-task-copy">
                    <Badge
                      variant={task.status === "doing" ? "default" : "secondary"}
                    >
                      {task.status === "doing" ? "In progress" : "Ready"}
                    </Badge>
                    <h3>{task.title}</h3>
                    <p>
                      {task.brief ||
                        "No brief yet. Add one before opening Work."}
                    </p>
                  </div>
                  <div className="today-actions">
                    <Button
                      type="button"
                      onClick={() => openWork(task)}
                    >
                      <Play aria-hidden="true" size={14} />
                      Open Work ↗
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : tasks ? (
            <div className="today-empty">
              <strong>No task is ready.</strong>
              <p>
                Move an intention to Ready on the Kanban board, then write its
                brief.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigate("Kanban")}
              >
                Open Kanban
              </Button>
            </div>
          ) : null}
        </section>

        <section
          className="today-section"
          aria-labelledby="today-reviews-heading"
        >
          <div className="today-section-head">
            <div>
              <h2 id="today-reviews-heading">Waiting for review</h2>
              <p>
                {proposals === null && !errors.reviews
                  ? "Checking proposals…"
                  : `${waitingReviews.length} ${
                      waitingReviews.length === 1 ? "proposal" : "proposals"
                    } waiting${
                      conflicts
                        ? ` · ${conflicts} ${
                            conflicts === 1 ? "needs" : "need"
                          } a rebase`
                        : ""
                    }`}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate("Review")}
            >
              Review proposals
            </Button>
          </div>

          {errors.reviews && (
            <SectionError
              message={errors.reviews}
              retryLabel="Retry loading reviews"
              onRetry={() => void load()}
            />
          )}

          {!proposals && !errors.reviews ? (
            <p className="today-loading" role="status">
              Reading proposals…
            </p>
          ) : proposals && waitingReviews.length > 0 ? (
            <>
              <ul className="today-review-list">
                {waitingReviews.slice(0, 4).map((proposal) => (
                  <li className="today-review-row" key={proposal.id}>
                    <div>
                      <strong>{proposal.title}</strong>
                      <small>
                        {proposal.source} · {proposal.targetPath}
                      </small>
                    </div>
                    <Badge
                      variant={
                        proposal.status === "conflict"
                          ? "destructive"
                          : "outline"
                      }
                    >
                      {REVIEW_LABELS[proposal.status]}
                    </Badge>
                  </li>
                ))}
              </ul>
              {waitingReviews.length > 4 && (
                <p className="today-hint">
                  {waitingReviews.length - 4} more waiting in Review.
                </p>
              )}
            </>
          ) : proposals ? (
            <p className="today-empty">
              No proposals are waiting for review.
            </p>
          ) : null}
        </section>
      </div>

      <aside className="today-rail" aria-label="Workspace status">
        <section
          className="today-rail-block"
          aria-labelledby="today-sessions-heading"
        >
          <div className="today-rail-heading">
            <MessageSquare aria-hidden="true" size={16} />
            <h2 id="today-sessions-heading">Recorded sessions</h2>
          </div>
          <p className="today-note-copy">
            Read-only history that Hermes and Codex already recorded.
          </p>

          {errors.sources && (
            <SectionError
              message={errors.sources}
              retryLabel="Retry loading sources"
              onRetry={() => void load()}
            />
          )}

          {!sources && !errors.sources ? (
            <p className="today-loading" role="status">
              Reading session sources…
            </p>
          ) : sources ? (
            configuredSources.length > 0 ? (
              <>
                <p className="today-session-total">
                  <strong>{sessionTotal}</strong> recorded{" "}
                  {sessionTotal === 1 ? "session" : "sessions"} available.
                </p>
                <ul className="today-source-list">
                  {sources.map((source) => (
                    <li className="today-source" key={source.id}>
                      <span>{source.label}</span>
                      <span className="today-source-meta">
                        {source.sessionCount}{" "}
                        {source.sessionCount === 1 ? "session" : "sessions"} ·{" "}
                        {SOURCE_LABELS[source.state]}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="today-empty">
                No session source is configured yet.
              </p>
            )
          ) : null}

          <div className="today-actions">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate("Review")}
            >
              Open recorded sessions
            </Button>
          </div>
        </section>

        <section
          className="today-rail-block"
          aria-labelledby="today-execution-heading"
        >
          <div className="today-rail-heading">
            <Bot aria-hidden="true" size={16} />
            <h2 id="today-execution-heading">Agent execution</h2>
          </div>
          <div className="today-status-line">
            <Badge variant="outline">Unavailable</Badge>
            <span>No agent is connected.</span>
          </div>
          <p className="today-note-copy">
            This build cannot start or supervise an agent. Work is a labeled
            simulation — no runs, tokens, or success rates are reported.
          </p>
        </section>

        <section className="today-rail-note" aria-label="What is real here">
          <div className="today-rail-heading">
            {isDemo ? (
              <Inbox aria-hidden="true" size={16} />
            ) : (
              <ListChecks aria-hidden="true" size={16} />
            )}
            <h2>What is real here</h2>
          </div>
          <p>
            {isDemo
              ? "Notes and tasks are samples stored in this browser. Nothing reads or writes your filesystem, and Work never claims an agent ran."
              : "Notes and daily entries are real local Markdown. Tasks are local JSON. Recorded sessions are read-only; execution is not connected."}
          </p>
        </section>
      </aside>
    </div>
  );
}
