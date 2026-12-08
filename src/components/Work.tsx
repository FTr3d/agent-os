import { useEffect, useRef, useState } from "react";
import type { Task, WorkResult } from "../../shared/types";
import { api } from "../api";
import { DraftStore, useDraft } from "../drafts";
import { writeLocation, type Surface } from "../navigation";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Textarea } from "./ui/textarea";
import "./task-workflows.css";

const taskBriefKey = (id: string) => `task-workflows:task:${id}:brief`;
const taskOutcomeKey = (id: string) => `task-workflows:task:${id}:outcome`;
const PHONE_QUERY = "(max-width: 760px)";

function usePhoneLayout() {
  const [phone, setPhone] = useState(
    () =>
      typeof window !== "undefined" &&
      !!window.matchMedia?.(PHONE_QUERY).matches,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const media = window.matchMedia(PHONE_QUERY);
    const update = () => setPhone(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return phone;
}

export function Work({
  initialTask,
  onTaskChange,
  origin,
  originId,
  originFilter,
  originQuery,
  originArchived,
  workspaceId,
}: {
  initialTask: Task | null;
  onTaskChange: (task: Task) => void;
  origin?: Surface;
  originId?: string;
  originFilter?: string;
  originQuery?: string;
  originArchived?: boolean;
  workspaceId?: string;
}) {
  const [tasks, setTasks] = useState<Task[]>([]),
    [task, setTask] = useState<Task | null>(initialTask),
    [result, setResult] = useState<WorkResult | null>(null),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [phonePane, setPhonePane] = useState<"input" | "output">("input");
  const initialTaskId = initialTask?.id ?? null;
  const operationRef = useRef(0);
  const busyGenerationRef = useRef(0);
  const activeRef = useRef(true);
  const taskIdRef = useRef<string | null>(task?.id ?? null);
  taskIdRef.current = task?.id ?? null;
  const isPhone = usePhoneLayout();
  useEffect(() => {
    activeRef.current = true;
    return () => {
      // Invalidate every pending mutation/simulation callback for this mount.
      activeRef.current = false;
      operationRef.current += 1;
    };
  }, []);
  useEffect(() => {
    const generation = ++operationRef.current;
    let live = true;
    setResult(null);
    api
      .tasks()
      .then((nextTasks) => {
        if (!live || generation !== operationRef.current) return;
        setTasks(nextTasks);
        if (!initialTaskId) {
          setTask(null);
          return;
        }
        const current = nextTasks.find((item) => item.id === initialTaskId);
        if (current) setTask(current);
      })
      .catch((e) => {
        if (live && generation === operationRef.current) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [initialTaskId]);
  const taskId = task?.id ?? null;
  const [brief, setBrief] = useDraft(
    taskId ? taskBriefKey(taskId) : null,
    task?.brief ?? "",
  );
  const [outcome, setOutcome] = useDraft(
    taskId ? taskOutcomeKey(taskId) : null,
    task?.outcome ?? "",
  );
  const briefDirty = !!task && brief !== task.brief;
  const outcomeDirty = !!task && outcome !== (task.outcome ?? "");
  useEffect(() => {
    if (!task) return;
    DraftStore.observeRead(
      taskBriefKey(task.id),
      task.brief,
      task.revision,
      task.id,
    );
    DraftStore.observeRead(
      taskOutcomeKey(task.id),
      task.outcome ?? "",
      task.revision,
      task.id,
    );
  }, [task?.id, task?.brief, task?.outcome, task?.revision]);
  const returnSurface = origin ?? "Kanban";
  const returnLabel = `Back to ${returnSurface}`;

  function choose(id: string) {
    operationRef.current += 1;
    const next = tasks.find((item) => item.id === id) ?? null;
    setTask(next);
    setResult(null);
    setError("");
    setMessage("");
    setPhonePane("input");
    if (next) onTaskChange(next);
  }
  async function saveBrief() {
    if (!task) return;
    if (!brief.trim()) {
      setError("A brief is required before Ready.");
      return;
    }
    const generation = ++operationRef.current;
    const submitted = brief;
    const key = taskBriefKey(task.id);
    const submittedVersion = DraftStore.getVersion(key);
    busyGenerationRef.current = generation;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const updated = await api.updateTask(task, { brief: submitted });
      const cleared = DraftStore.accept(
        key,
        submitted,
        updated.brief,
        submittedVersion,
        updated.revision,
        updated.id,
      );
      if (!activeRef.current) return;
      if (taskIdRef.current !== updated.id) {
        const nextTasks = await api.tasks();
        if (activeRef.current) setTasks(nextTasks);
        return;
      }
      setTask(updated);
      onTaskChange(updated);
      setMessage(
        cleared
          ? "Brief saved to the task."
          : "Brief saved; newer edits are kept unsaved.",
      );
    } catch (e) {
      if (activeRef.current) setError((e as Error).message);
    } finally {
      if (activeRef.current && busyGenerationRef.current === generation) {
        setBusy(false);
      }
    }
  }
  async function run() {
    if (!task) return;
    const generation = ++operationRef.current;
    const briefKey = taskBriefKey(task.id);
    busyGenerationRef.current = generation;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      let current = task;
      if (brief !== task.brief) {
        const submitted = brief;
        const submittedVersion = DraftStore.getVersion(briefKey);
        current = await api.updateTask(task, { brief: submitted });
        const cleared = DraftStore.accept(
          briefKey,
          submitted,
          current.brief,
          submittedVersion,
          current.revision,
          current.id,
        );
        if (!activeRef.current) return;
        if (taskIdRef.current !== current.id) {
          const nextTasks = await api.tasks();
          if (activeRef.current) setTasks(nextTasks);
          return;
        }
        // The accepted revision/baseline is real server state; record it even
        // when a newer edit invalidates the simulation intent below.
        setTask(current);
        onTaskChange(current);
        if (!cleared) {
          setMessage("Brief saved; newer edits are kept unsaved.");
        }
        if (generation !== operationRef.current) return;
      }
      const simulated = await api.simulate(current);
      if (
        !activeRef.current ||
        generation !== operationRef.current ||
        taskIdRef.current !== current.id
      ) {
        return;
      }
      setResult(simulated);
      if (isPhone) setPhonePane("output");
    } catch (e) {
      if (activeRef.current && generation === operationRef.current) {
        setError((e as Error).message);
      }
    } finally {
      if (activeRef.current && busyGenerationRef.current === generation) {
        setBusy(false);
      }
    }
  }
  async function complete() {
    if (!task) return;
    if (!outcome.trim()) {
      setError("An outcome is required before Done.");
      return;
    }
    if (!["ready", "doing"].includes(task.status)) return;
    const generation = ++operationRef.current;
    const submittedBrief = brief;
    const submittedOutcome = outcome;
    const briefKey = taskBriefKey(task.id);
    const outcomeKey = taskOutcomeKey(task.id);
    const briefVersion = DraftStore.getVersion(briefKey);
    const outcomeVersion = DraftStore.getVersion(outcomeKey);
    let advanced = false;
    busyGenerationRef.current = generation;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      let current = task;
      if (brief !== task.brief) {
        current = await api.updateTask(current, { brief: submittedBrief });
        DraftStore.accept(
          briefKey,
          submittedBrief,
          current.brief,
          briefVersion,
          current.revision,
          current.id,
        );
        if (!activeRef.current) return;
        if (taskIdRef.current !== current.id) {
          const nextTasks = await api.tasks();
          if (activeRef.current) setTasks(nextTasks);
          return;
        }
        setTask(current);
        onTaskChange(current);
        if (generation !== operationRef.current) return;
      }
      if (current.status === "ready") {
        current = await api.updateTask(current, { status: "doing" });
        advanced = true;
        if (!activeRef.current) return;
        if (taskIdRef.current !== current.id) {
          const nextTasks = await api.tasks();
          if (activeRef.current) setTasks(nextTasks);
          return;
        }
        setTask(current);
        onTaskChange(current);
        if (generation !== operationRef.current) return;
      }
      const completed = await api.updateTask(current, {
        status: "done",
        outcome: submittedOutcome,
      });
      // Authoritative reconciliation belongs to the captured record even when
      // this surface has been abandoned or now shows another task.
      const briefCleared = DraftStore.accept(
        briefKey,
        submittedBrief,
        completed.brief,
        briefVersion,
        completed.revision,
        completed.id,
      );
      const outcomeCleared = DraftStore.accept(
        outcomeKey,
        submittedOutcome,
        completed.outcome ?? "",
        outcomeVersion,
        completed.revision,
        completed.id,
      );
      if (!activeRef.current) return;
      if (taskIdRef.current !== completed.id) {
        const nextTasks = await api.tasks();
        if (activeRef.current) setTasks(nextTasks);
        return;
      }
      setTask(completed);
      onTaskChange(completed);
      setMessage(
        briefCleared && outcomeCleared
          ? "Task completed and moved to Done."
          : "Task completed; newer edits are kept unsaved.",
      );
      const nextTasks = await api.tasks();
      if (activeRef.current) setTasks(nextTasks);
    } catch (e) {
      if (!activeRef.current || generation !== operationRef.current) return;
      const suffix = advanced
        ? " The task remains In progress; review the latest revision before retrying."
        : "";
      setError((e as Error).message + suffix);
      try {
        const nextTasks = await api.tasks();
        if (!activeRef.current) return;
        setTasks(nextTasks);
        if (taskIdRef.current === task.id) {
          const latest = nextTasks.find((item) => item.id === task.id);
          if (latest) setTask(latest);
        }
      } catch {
        /* Keep the original conflict visible if the refresh also fails. */
      }
    } finally {
      if (activeRef.current && busyGenerationRef.current === generation) {
        setBusy(false);
      }
    }
  }
  function returnToOrigin() {
    const target = returnSurface;
    const entityId =
      target === "Projects" || target === "Kanban" ? originId : undefined;
    writeLocation({
      surface: target,
      ...(workspaceId ? { workspaceId } : {}),
      ...(entityId ? { entityId } : {}),
      ...(target === "Projects" && originFilter
        ? { filter: originFilter }
        : {}),
      ...(target === "Projects" && originQuery ? { query: originQuery } : {}),
      ...(target === "Projects" && originArchived ? { archived: true } : {}),
    });
    window.dispatchEvent(new Event("popstate"));
  }
  const prepared = tasks.filter((item) =>
    ["ready", "doing"].includes(item.status),
  );
  const options =
    task && !prepared.some((item) => item.id === task.id)
      ? [task, ...prepared]
      : prepared;

  return (
    <div className="task-surface work-layout" data-phone-pane={phonePane}>
      {isPhone && (
        <div className="work-pane-switch" role="group" aria-label="Work pane">
          <Button
            type="button"
            variant={phonePane === "input" ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={phonePane === "input"}
            onClick={() => setPhonePane("input")}
          >
            Brief & outcome
          </Button>
          <Button
            type="button"
            variant={phonePane === "output" ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={phonePane === "output"}
            onClick={() => setPhonePane("output")}
          >
            Output
          </Button>
        </div>
      )}
      {(!isPhone || phonePane === "input") && (
        <section className="work-brief">
          <Badge variant="outline" className="task-badge warning">
            △ Simulation only
          </Badge>
          <h2>Keep the intent in view.</h2>
          <p className="muted">
            No model or runtime is connected. This demo returns a deterministic
            review checklist and changes no files.
          </p>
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
          <div className="task-field">
            <span className="task-field-label">Prepared task</span>
            <Select
              value={task?.id ?? ""}
              onValueChange={choose}
              disabled={busy}
            >
              <SelectTrigger
                type="button"
                aria-label="Prepared task"
                className="task-select-trigger"
              >
                <SelectValue placeholder="Select a Ready / In progress task" />
              </SelectTrigger>
              <SelectContent>
                {options.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.title}
                    {item.status === "done" ? " · Done" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {task && (
            <>
              <div className="task-provenance">
                FROM {returnSurface.toUpperCase()} · {task.id.slice(0, 8)}
                <h3>{task.title}</h3>
                {task.status === "done" ? (
                  <Badge variant="secondary" className="task-badge done">
                    Done
                  </Badge>
                ) : (
                  <Badge variant="outline" className="task-badge">
                    {task.status === "doing" ? "In progress" : "Ready"}
                  </Badge>
                )}
              </div>
              <label>
                Work brief
                <Textarea
                  value={brief}
                  onChange={(e) => {
                    operationRef.current += 1;
                    setBrief(e.target.value);
                    setResult(null);
                  }}
                />
              </label>
              <p className="muted">
                A changed brief is saved to the originating task before
                simulation or completion.
              </p>
              {briefDirty && (
                <p className="draft-note" role="status">
                  Unsaved brief draft — it stays in this tab while it remains
                  open.
                </p>
              )}
              <div className="button-row">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy || !briefDirty || !brief.trim()}
                  onClick={() => void saveBrief()}
                >
                  Save brief
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    busy ||
                    !task ||
                    !brief.trim() ||
                    !["ready", "doing"].includes(task.status)
                  }
                  onClick={() => void run()}
                >
                  {busy ? "Preparing…" : "Run simulated Work"}
                </Button>
              </div>
              {task.status !== "done" ? (
                <div className="work-completion">
                  <div>
                    <h3>Record the outcome</h3>
                    <p className="muted">
                      Simulation never marks a task Done. Enter what you
                      verified yourself, then complete the task in place.
                    </p>
                  </div>
                  <label>
                    Verified outcome <small>Required before Done</small>
                    <Textarea
                      value={outcome}
                      onChange={(e) => setOutcome(e.target.value)}
                    />
                  </label>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    disabled={busy || !["ready", "doing"].includes(task.status)}
                    onClick={() => void complete()}
                  >
                    Complete task
                  </Button>
                </div>
              ) : (
                <div className="work-completion work-completed">
                  <div>
                    <h3>Task completed</h3>
                    <p className="muted">
                      Your recorded outcome is saved on the task.
                    </p>
                  </div>
                  {task.outcome && <p className="outcome">✓ {task.outcome}</p>}
                  {outcomeDirty && (
                    <p className="draft-note" role="status">
                      A newer unsaved outcome is kept in this tab.
                    </p>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={returnToOrigin}
                  >
                    {returnLabel}
                  </Button>
                </div>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="work-return"
                onClick={returnToOrigin}
              >
                ← {returnLabel}
              </Button>
            </>
          )}
        </section>
      )}
      {(!isPhone || phonePane === "output") && (
        <section className="work-output">
          <div className="pane-heading">
            <strong>Output</strong>
            <span className="micro">NOT AGENT EXECUTION</span>
          </div>
          {result ? (
            <>
              <div className="notice warning">
                △ Simulated output · manually verify before recording an outcome
              </div>
              <pre>{result.output}</pre>
              <p className="muted">
                This simulation never marks a task Done. Record your verified
                outcome in the brief pane when you are ready.
              </p>
              {isPhone && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="work-output-back"
                  onClick={() => setPhonePane("input")}
                >
                  ← Back to brief & outcome
                </Button>
              )}
            </>
          ) : (
            <div className="editor-empty">
              <span className="empty-glyph">⌘</span>
              <h2>Context in. A clear next step out.</h2>
              <p>
                Select a prepared task and run the simulation to see its title
                and brief carried through.
              </p>
              <small>
                Future Hermes integration belongs behind the WorkAdapter
                interface.
              </small>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
