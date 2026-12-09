import { useEffect, useRef, useState } from "react";
import { Check as CheckIcon, FileText, X } from "lucide-react";
import { Checkbox, DropdownMenu } from "radix-ui";
import type { Entry, Project, ProjectStatus, Task } from "../../shared/types";
import { api } from "../api";
import { DraftStore, useDraft } from "../drafts";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ui/confirm-dialog";
import { Input } from "./ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Textarea } from "./ui/textarea";
import "./task-workflows.css";

const order: ProjectStatus[] = ["planned", "active", "paused", "completed"];
const names: Record<ProjectStatus, string> = {
  planned: "Planned",
  active: "Active",
  paused: "Paused",
  completed: "Completed",
};
const STALE_DAYS = 14;
const PHONE_QUERY = "(max-width: 760px)";

const FORM_KEY = "task-workflows:project:form";
const SELECTED_KEY = "task-workflows:project:selected";
const NEW_TITLE = "task-workflows:project:new:title";
const NEW_OUTCOME = "task-workflows:project:new:outcome";
const NEW_STATUS = "task-workflows:project:new:status";
const editKey = (id: string, field: "title" | "outcome") =>
  `task-workflows:project:${id}:${field}`;
const quickTaskKey = (id: string) => `task-workflows:project:${id}:quick-task`;
const newNoteKey = (id: string) => `task-workflows:project:${id}:new-note`;
const taskBriefKey = (id: string) => `task-workflows:task:${id}:brief`;
const taskOutcomeKey = (id: string) => `task-workflows:task:${id}:outcome`;

type ProjectFilter = "all" | ProjectStatus;
type ProjectStatePatch = {
  entityId?: string;
  filter?: string;
  query?: string;
  archived?: boolean;
};
type ProjectFormTarget = {
  identity: string;
  editingId: string | null;
  keys: string[];
};

function isProjectFilter(value: unknown): value is ProjectFilter {
  return value === "all" || order.includes(value as ProjectStatus);
}
function daysSince(iso: string) {
  return Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86400000));
}
function edited(iso: string) {
  const days = daysSince(iso);
  return days === 0 ? "today" : days === 1 ? "yesterday" : `${days}d ago`;
}
function slug(title: string) {
  return (
    title
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "project"
  );
}
function readInitialForm(): "create" | "edit" | null {
  const stored = DraftStore.get(FORM_KEY);
  if (stored === "create") return "create";
  if (stored?.startsWith("edit:")) return "edit";
  return null;
}
function readInitialSelection(): string | null {
  const stored = DraftStore.get(FORM_KEY);
  if (stored?.startsWith("edit:")) return stored.slice("edit:".length) || null;
  return DraftStore.get(SELECTED_KEY) ?? null;
}
function readEditingId(): string | null {
  const stored = DraftStore.get(FORM_KEY);
  if (stored?.startsWith("edit:")) return stored.slice("edit:".length) || null;
  return null;
}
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

export function Projects({
  openWork,
  openNote,
  initialProjectId,
  initialFilter,
  initialQuery,
  initialArchived,
  onStateChange,
}: {
  openWork: (task: Task) => void;
  openNote: (path: string) => void;
  initialProjectId?: string;
  initialFilter?: string;
  initialQuery?: string;
  initialArchived?: boolean;
  onStateChange?: (patch: ProjectStatePatch) => void;
}) {
  const [projects, setProjects] = useState<Project[]>([]),
    [tasks, setTasks] = useState<Task[]>([]),
    [notes, setNotes] = useState<Entry[]>([]),
    [selectedId, setSelectedId] = useState<string | null>(
      () => initialProjectId ?? readInitialSelection(),
    ),
    [query, setQuery] = useState(initialQuery ?? ""),
    [filter, setFilter] = useState<ProjectFilter>(
      isProjectFilter(initialFilter) ? initialFilter : "all",
    ),
    [showArchived, setShowArchived] = useState(!!initialArchived),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [undo, setUndo] = useState<Project | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [formMode, setFormMode] = useState<"create" | "edit" | null>(
      readInitialForm,
    ),
    [editingId, setEditingId] = useState<string | null>(readEditingId),
    [cancelOpen, setCancelOpen] = useState(false),
    [completing, setCompleting] = useState<string | null>(null),
    [briefing, setBriefing] = useState<string | null>(null),
    [linkTaskId, setLinkTaskId] = useState(""),
    [linkNotePath, setLinkNotePath] = useState(""),
    [noteForm, setNoteForm] = useState(false),
    [pendingDelete, setPendingDelete] = useState<Project | null>(null),
    [phonePane, setPhonePane] = useState<"list" | "detail">(
      initialProjectId ? "detail" : "list",
    );
  const previousInitialProject = useRef(initialProjectId);
  const deleteReturnFocus = useRef<HTMLElement | null>(null);
  const cancelReturnFocus = useRef<HTMLElement | null>(null);
  const pendingCancel = useRef<Array<[string, number]>>([]);
  const cancelTarget = useRef<ProjectFormTarget | null>(null);
  const pendingSelection = useRef<string | null>(null);
  const aliveRef = useRef(true);
  const formIdentityRef = useRef<string | null>(null);
  const formGenerationRef = useRef(0);
  const selectedIdRef = useRef<string | null>(selectedId);
  selectedIdRef.current = selectedId;
  const isPhone = usePhoneLayout();
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  async function refresh() {
    const [p, t, e] = await Promise.all([
      api.projects(),
      api.tasks(),
      api.entries(),
    ]);
    if (
      pendingSelection.current &&
      !p.some((project) => project.id === pendingSelection.current)
    ) {
      // The authoritative list has settled without the created id; expire the
      // temporary create exception so normal missing-record fallback applies.
      pendingSelection.current = null;
    }
    setProjects(p);
    setTasks(t);
    setNotes(e.filter((entry) => entry.kind === "file"));
  }
  useEffect(() => {
    refresh()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (
      initialProjectId &&
      initialProjectId !== previousInitialProject.current
    ) {
      setSelectedId(initialProjectId);
      if (isPhone) setPhonePane("detail");
    }
    previousInitialProject.current = initialProjectId;
  }, [initialProjectId, isPhone]);
  useEffect(() => {
    const next = isProjectFilter(initialFilter) ? initialFilter : "all";
    setFilter((current) => (current === next ? current : next));
  }, [initialFilter]);
  useEffect(() => {
    const next = initialQuery ?? "";
    setQuery((current: string) => (current === next ? current : next));
  }, [initialQuery]);
  useEffect(() => {
    const next = !!initialArchived;
    setShowArchived((current: boolean) => (current === next ? current : next));
  }, [initialArchived]);

  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    setUndo(null);
    try {
      await fn();
      if (!aliveRef.current) return;
      await refresh();
    } catch (e) {
      if (aliveRef.current) setError((e as Error).message);
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }
  const visible = projects
    .filter(
      (p) =>
        (showArchived || !p.archivedAt) &&
        (filter === "all" || p.status === filter) &&
        (p.title + " " + p.outcome).toLowerCase().includes(query.toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(!!a.archivedAt) - Number(!!b.archivedAt) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
  const selected =
    visible.find((p) => p.id === selectedId) ?? visible[0] ?? null;
  const linkedTasks = selected
    ? selected.taskIds
        .map((id) => tasks.find((task) => task.id === id))
        .filter((task): task is Task => !!task)
    : [];
  const done = linkedTasks.filter((task) => task.status === "done").length;
  const allLinkedDone = linkedTasks.length > 0 && done === linkedTasks.length;
  const inboxOnly =
    linkedTasks.length > 0 &&
    linkedTasks.every((task) => task.status === "inbox");
  const nextTask = linkedTasks.find((task) =>
    ["ready", "doing"].includes(task.status),
  );
  const stale =
    !!selected &&
    selected.status === "active" &&
    !selected.archivedAt &&
    daysSince(selected.updatedAt) >= STALE_DAYS;
  const linkableTasks = selected
    ? tasks.filter((task) => !selected.taskIds.includes(task.id))
    : [];
  const linkableNotes = selected
    ? notes.filter((note) => !selected.notePaths.includes(note.path))
    : [];
  const archivedCount = projects.filter((p) => p.archivedAt).length;
  const createMode = formMode === "create";
  const editProject = editingId
    ? (projects.find((project: Project) => project.id === editingId) ?? null)
    : null;
  const editMode = formMode === "edit" && !!editProject;
  const liveFormIdentity = createMode ? "create" : (editingId ?? null);
  if (formIdentityRef.current !== liveFormIdentity) {
    formIdentityRef.current = liveFormIdentity;
    formGenerationRef.current += 1;
  }

  // Publish the identity the detail pane actually shows. Selection can move
  // because a filter/refresh/archive removed the previous project, so the
  // URL must follow the visible fallback instead of keeping a stale id.
  useEffect(() => {
    if (loading) return;
    const known =
      !selectedId || projects.some((p: Project) => p.id === selectedId);
    // A create response can publish its id before the refreshed list contains
    // it. That pending identity is the only missing id allowed to suppress
    // reconciliation; a deep-linked/deleted id falls back after load.
    if (
      selectedId &&
      !known &&
      pendingSelection.current === selectedId
    ) {
      return;
    }
    if (known && pendingSelection.current === selectedId) {
      pendingSelection.current = null;
      if (selectedId) publish({ entityId: selectedId });
    }
    const nextId = selected?.id ?? null;
    if (nextId === selectedId) return;
    pendingSelection.current = null;
    setSelectedId(nextId);
    if (nextId) {
      DraftStore.setMeta(SELECTED_KEY, nextId);
      publish({ entityId: nextId });
    } else {
      DraftStore.clear(SELECTED_KEY);
      publish({ entityId: undefined });
    }
    // publish is intentionally omitted: it is stable enough for this effect
    // and including it would republish on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, projects, selected?.id, selectedId]);
  useEffect(() => {
    if (!editProject) return;
    DraftStore.observeRead(
      editKey(editProject.id, "title"),
      editProject.title,
      editProject.revision,
      editProject.id,
    );
    DraftStore.observeRead(
      editKey(editProject.id, "outcome"),
      editProject.outcome ?? "",
      editProject.revision,
      editProject.id,
    );
  }, [
    editProject?.id,
    editProject?.title,
    editProject?.outcome,
    editProject?.revision,
  ]);

  const titleKey = createMode
    ? NEW_TITLE
    : editMode && editProject
      ? editKey(editProject.id, "title")
      : null;
  const outcomeKey = createMode
    ? NEW_OUTCOME
    : editMode && editProject
      ? editKey(editProject.id, "outcome")
      : null;
  const baseTitle = createMode ? "" : (editProject?.title ?? "");
  const baseOutcome = createMode ? "" : (editProject?.outcome ?? "");
  const [title, setTitle] = useDraft(titleKey, baseTitle);
  const [outcome, setOutcome] = useDraft(outcomeKey, baseOutcome);
  const [statusDraft, setStatusDraft] = useDraft(
    createMode ? NEW_STATUS : null,
    "planned",
  );
  const status = order.includes(statusDraft as ProjectStatus)
    ? (statusDraft as ProjectStatus)
    : "planned";
  const quickKey = selected ? quickTaskKey(selected.id) : null;
  const [taskTitle, setTaskTitle] = useDraft(quickKey, "");
  const noteDefault = selected ? `Projects/${slug(selected.title)}.md` : "";
  const [notePath, setNotePath] = useDraft(
    selected ? newNoteKey(selected.id) : null,
    noteDefault,
  );
  const briefTask = briefing
    ? (tasks.find((task) => task.id === briefing) ?? null)
    : null;
  const [briefDraft, setBriefDraft] = useDraft(
    briefing ? taskBriefKey(briefing) : null,
    briefTask?.brief ?? "",
  );
  const completingTask = completing
    ? (tasks.find((task) => task.id === completing) ?? null)
    : null;
  const [taskOutcome, setTaskOutcome] = useDraft(
    completing ? taskOutcomeKey(completing) : null,
    completingTask?.outcome ?? "",
  );
  useEffect(() => {
    if (briefTask) {
      DraftStore.observeRead(
        taskBriefKey(briefTask.id),
        briefTask.brief ?? "",
        briefTask.revision,
        briefTask.id,
      );
    }
    if (completingTask) {
      DraftStore.observeRead(
        taskOutcomeKey(completingTask.id),
        completingTask.outcome ?? "",
        completingTask.revision,
        completingTask.id,
      );
    }
  }, [
    briefTask?.id,
    briefTask?.brief,
    briefTask?.revision,
    completingTask?.id,
    completingTask?.outcome,
    completingTask?.revision,
  ]);

  function publish(patch: ProjectStatePatch) {
    onStateChange?.(patch);
  }

  function startCreate() {
    pendingSelection.current = null;
    setEditingId(null);
    setFormMode("create");
    DraftStore.setMeta(FORM_KEY, "create");
    setError("");
  }
  function startEdit(project: Project) {
    setSelectedId(project.id);
    DraftStore.setMeta(SELECTED_KEY, project.id);
    setEditingId(project.id);
    setFormMode("edit");
    DraftStore.setMeta(FORM_KEY, "edit:" + project.id);
  }
  function formHasUnsavedText() {
    const target = formTarget();
    return !!target && target.keys.some((key) => DraftStore.isDirty(key));
  }
  function currentFormIdentity(): string | null {
    return formIdentityRef.current;
  }
  function formTarget(): ProjectFormTarget | null {
    if (createMode) {
      return {
        identity: "create",
        editingId: null,
        keys: [NEW_TITLE, NEW_OUTCOME, NEW_STATUS],
      };
    }
    if (editMode && editProject) {
      return {
        identity: editProject.id,
        editingId: editProject.id,
        keys: [
          editKey(editProject.id, "title"),
          editKey(editProject.id, "outcome"),
        ],
      };
    }
    return null;
  }
  function clearFormMeta(identity: string | null) {
    const expected =
      identity === "create"
        ? "create"
        : identity
          ? "edit:" + identity
          : null;
    if (expected && DraftStore.get(FORM_KEY) === expected) {
      DraftStore.clear(FORM_KEY);
    }
  }
  function closeForm(clearDrafts = true, target?: ProjectFormTarget | null) {
    const liveIdentity = currentFormIdentity();
    if (target !== undefined && liveIdentity !== target?.identity) return;
    if (clearDrafts && target) {
      for (const key of target.keys) DraftStore.clear(key);
    }
    setFormMode(null);
    setEditingId(null);
    clearFormMeta(target?.identity ?? liveIdentity);
  }
  function requestCancel() {
    const target = formTarget();
    if (!target) return;
    if (!formHasUnsavedText()) {
      closeForm(true, target);
      return;
    }
    cancelReturnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    cancelTarget.current = target;
    pendingCancel.current = target.keys.map((key) => [
      key,
      DraftStore.getVersion(key),
    ]);
    setCancelOpen(true);
  }
  function confirmCancel() {
    const target = cancelTarget.current;
    setCancelOpen(false);
    if (!target || currentFormIdentity() !== target.identity) return;
    const changed = pendingCancel.current.some(
      ([key, version]: [string, number]) =>
        DraftStore.getVersion(key) !== version,
    );
    closeForm(!changed, target);
  }
  useEffect(() => {
    if (
      cancelOpen &&
      cancelTarget.current &&
      currentFormIdentity() !== cancelTarget.current.identity
    ) {
      setCancelOpen(false);
    }
  }, [cancelOpen, formMode, editingId]);
  function select(project: Project) {
    pendingSelection.current = null;
    setSelectedId(project.id);
    DraftStore.setMeta(SELECTED_KEY, project.id);
    setFormMode(null);
    setEditingId(null);
    DraftStore.clear(FORM_KEY);
    setCompleting(null);
    setBriefing(null);
    setNoteForm(false);
    setMessage("");
    setUndo(null);
    publish({ entityId: project.id });
    if (isPhone) setPhonePane("detail");
  }
  async function submit() {
    const submittedTitle = title;
    const submittedOutcome = outcome;
    const submittedStatus = status;
    const target = formTarget();
    const requestGeneration = formGenerationRef.current;
    const titleSubmitKey = target?.keys[0] ?? null;
    const outcomeSubmitKey = target?.keys[1] ?? null;
    const versions = {
      title: titleSubmitKey ? DraftStore.getVersion(titleSubmitKey) : 0,
      outcome: outcomeSubmitKey ? DraftStore.getVersion(outcomeSubmitKey) : 0,
      status:
        createMode && target
          ? DraftStore.getVersion(target.keys[2])
          : 0,
    };
    await action(async () => {
      let saved: Project;
      if (createMode) {
        saved = await api.createProject({
          title: submittedTitle,
          outcome: submittedOutcome,
          status: submittedStatus,
          taskIds: [],
          notePaths: [],
        });
      } else if (editMode && editProject) {
        saved = await api.updateProject(editProject, {
          title: submittedTitle,
          outcome: submittedOutcome,
        });
      } else {
        return;
      }
      const titleKept = titleSubmitKey
        ? !DraftStore.accept(
            titleSubmitKey,
            submittedTitle,
            saved.title,
            versions.title,
            saved.revision,
            saved.id,
          )
        : false;
      const outcomeKept = outcomeSubmitKey
        ? !DraftStore.accept(
            outcomeSubmitKey,
            submittedOutcome,
            saved.outcome ?? "",
            versions.outcome,
            saved.revision,
            saved.id,
          )
        : false;
      const statusKept = createMode && target
        ? !DraftStore.accept(
            target.keys[2],
            submittedStatus,
            saved.status,
            versions.status,
            saved.revision,
            saved.id,
          )
        : false;
      if (!aliveRef.current) return;
      if (
        formGenerationRef.current !== requestGeneration ||
        formIdentityRef.current !== target?.identity
      ) {
        return;
      }
      if (createMode) {
        pendingSelection.current = saved.id;
        setSelectedId(saved.id);
        DraftStore.setMeta(SELECTED_KEY, saved.id);
      }
      if (titleKept || outcomeKept || statusKept) {
        setMessage("Project saved; newer edits are kept unsaved.");
      } else {
        closeForm(true, target);
      }
    });
  }
  async function setProjectStatus(next: ProjectStatus) {
    if (!selected || next === selected.status || selected.archivedAt) return;
    if (next === "completed" && !selected.outcome.trim()) {
      startEdit(selected);
      setError("Add an outcome before completing this project.");
      return;
    }
    await action(async () => {
      await api.updateProject(selected, { status: next });
    });
  }
  async function archive(project: Project) {
    await action(async () => {
      const archived = await api.archiveProject(project);
      if (!aliveRef.current) return;
      setUndo(archived);
      setMessage("Project archived. Hidden from the default list.");
    });
  }
  async function restore(project: Project) {
    await action(async () => {
      const restored = await api.restoreProject(project);
      if (!aliveRef.current) return;
      setSelectedId(restored.id);
      DraftStore.setMeta(SELECTED_KEY, restored.id);
      setShowArchived(true);
      setMessage("Project restored.");
      publish({ entityId: restored.id, archived: true });
    });
  }
  function requestRemove(project: Project) {
    deleteReturnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setPendingDelete(project);
  }
  async function remove(project: Project) {
    await action(async () => {
      await api.deleteProject(project);
      if (!aliveRef.current) return;
      setSelectedId(null);
      DraftStore.clear(SELECTED_KEY);
      setMessage("Project deleted. Tasks and notes remain.");
      publish({ entityId: undefined });
    });
  }
  async function addTask() {
    if (!selected || !taskTitle.trim()) return;
    const project = selected;
    const submitted = taskTitle;
    const key = quickTaskKey(project.id);
    await action(async () => {
      await api.addTaskToProject(project, submitted.trim());
      const cleared = DraftStore.clearIfUnchanged(key, submitted);
      if (!aliveRef.current) return;
      if (cleared) {
        setMessage("Task added to Kanban.");
      } else {
        setMessage("Task added; newer quick-add text is kept unsaved.");
      }
    });
  }
  async function saveBrief(task: Task) {
    if (!briefDraft.trim()) {
      setError("A brief is required before Ready.");
      return;
    }
    const submitted = briefDraft;
    const key = taskBriefKey(task.id);
    const version = DraftStore.getVersion(key);
    await action(async () => {
      const updated = await api.updateTask(task, { brief: submitted });
      const cleared = DraftStore.accept(
        key,
        submitted,
        updated.brief,
        version,
        updated.revision,
        updated.id,
      );
      if (!aliveRef.current) return;
      if (cleared) {
        setBriefing(null);
        if (updated.status === "inbox") setMessage("Brief saved.");
      } else {
        setMessage("Brief saved; newer edits are kept unsaved.");
      }
    });
  }
  async function advance(task: Task, next: "ready" | "doing") {
    await action(async () => {
      await api.updateTask(task, { status: next });
    });
  }
  async function completeTask(task: Task) {
    if (!taskOutcome.trim()) {
      setError("An outcome is required before Done.");
      return;
    }
    const submitted = taskOutcome;
    const key = taskOutcomeKey(task.id);
    const version = DraftStore.getVersion(key);
    await action(async () => {
      const updated = await api.updateTask(task, {
        status: "done",
        outcome: submitted,
      });
      const cleared = DraftStore.accept(
        key,
        submitted,
        updated.outcome ?? "",
        version,
        updated.revision,
        updated.id,
      );
      if (!aliveRef.current) return;
      if (cleared) {
        setCompleting(null);
      } else {
        setMessage("Outcome saved; newer edits are kept unsaved.");
      }
    });
  }
  async function unlinkTask(id: string) {
    if (!selected) return;
    await action(async () => {
      await api.updateProject(selected, {
        taskIds: selected.taskIds.filter((taskId) => taskId !== id),
      });
    });
  }
  async function linkTask() {
    if (!selected || !linkTaskId) return;
    await action(async () => {
      await api.updateProject(selected, {
        taskIds: [...selected.taskIds, linkTaskId],
      });
      if (aliveRef.current) setLinkTaskId("");
    });
  }
  async function linkNote() {
    if (!selected || !linkNotePath) return;
    await action(async () => {
      await api.updateProject(selected, {
        notePaths: [...selected.notePaths, linkNotePath],
      });
      if (aliveRef.current) setLinkNotePath("");
    });
  }
  async function unlinkNote(path: string) {
    if (!selected) return;
    await action(async () => {
      await api.updateProject(selected, {
        notePaths: selected.notePaths.filter((p) => p !== path),
      });
    });
  }
  function startNote(project: Project) {
    setNoteForm(true);
    setError("");
    if (isPhone) setPhonePane("detail");
    void project;
  }
  async function createNote() {
    if (!selected) return;
    const project = selected;
    const submitted = notePath;
    const key = newNoteKey(project.id);
    await action(async () => {
      const result = await api.addNoteToProject(project, submitted);
      const cleared = DraftStore.accept(key, submitted, result.note.path);
      if (!aliveRef.current || selectedIdRef.current !== project.id) {
        // The write completed, but the surface/project that started it is no
        // longer active. Reconcile the captured path, never replay navigation.
        return;
      }
      if (cleared) {
        setNoteForm(false);
      } else {
        setMessage("Note created; newer path text is kept unsaved.");
      }
      openNote(result.note.path);
    });
  }

  return (
    <section
      className="task-surface projects-surface"
      data-phone-pane={phonePane}
    >
      <div className="section-toolbar">
        <Badge variant="outline">Local project metadata</Badge>
        <span className="muted">
          Links stay references. Nothing is copied, synced or executed.
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => action(refresh)}
          disabled={busy}
        >
          Refresh projects
        </Button>
        <Button type="button" size="sm" disabled={busy} onClick={startCreate}>
          New project
        </Button>
      </div>
      {error && (
        <div role="alert" className="notice error">
          {error}
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={busy}
            onClick={() => action(async () => {})}
          >
            Reload projects
          </Button>
        </div>
      )}
      {message && (
        <div role="status" className="notice success">
          {message}
          {undo && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={busy}
              onClick={() => restore(undo)}
            >
              Undo
            </Button>
          )}
        </div>
      )}
      {(createMode || editMode) && (
        <form
          className="task-form project-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          onKeyDown={(e) => {
            const target = e.target as HTMLElement;
            if (
              e.key === "Enter" &&
              target.closest(
                '[data-slot="select-content"], [data-slot="select-trigger"]',
              )
            ) {
              e.preventDefault();
            }
          }}
        >
          <div>
            <p className="eyebrow">
              {createMode ? "AN OUTCOME WITH CONTEXT" : "PROJECT DETAILS"}
            </p>
            <h2>{createMode ? "New project" : "Edit details"}</h2>
          </div>
          <label>
            Project title
            <Input
              value={title}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          {createMode && (
            <div className="task-field">
              <span className="task-field-label">Initial status</span>
              <Select
                value={status}
                onValueChange={(value) => setStatusDraft(value)}
              >
                <SelectTrigger
                  type="button"
                  id="project-initial-status"
                  aria-label="Initial status"
                  className="task-select-trigger"
                  disabled={busy}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {order.map((s) => (
                    <SelectItem key={s} value={s}>
                      {names[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <label className="span-2">
            Outcome <small>Required before Completed</small>
            <Textarea
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
            />
          </label>
          <p className="muted span-2">
            A project links work that already exists. Add or link tasks and
            notes from the detail pane after saving.
          </p>
          <div className="button-row">
            <Button type="submit" size="sm" disabled={busy}>
              {createMode ? "Create project" : "Save project"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={requestCancel}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
      {loading ? (
        <p className="muted">Loading projects…</p>
      ) : projects.length ? (
        <div className="projects-layout">
          {(!isPhone || phonePane === "list") && (
            <aside className="project-list">
              <div className="project-list-head">
                <label className="sr-only" htmlFor="project-search">
                  Filter projects
                </label>
                <Input
                  id="project-search"
                  className="search"
                  placeholder="Filter projects…"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    publish({ query: e.target.value });
                  }}
                />
                <div className="status-chips" role="group" aria-label="Status">
                  {(["all", ...order] as const).map((s) => (
                    <Button
                      type="button"
                      key={s}
                      variant={filter === s ? "secondary" : "ghost"}
                      size="xs"
                      className={filter === s ? "selected" : ""}
                      aria-pressed={filter === s}
                      aria-label={"Filter: " + (s === "all" ? "All" : names[s])}
                      onClick={() => {
                        setFilter(s);
                        publish({ filter: s });
                      }}
                    >
                      {s === "all" ? "All" : names[s]}
                      <span>
                        {
                          projects.filter(
                            (p) =>
                              !p.archivedAt && (s === "all" || p.status === s),
                          ).length
                        }
                      </span>
                    </Button>
                  ))}
                </div>
                <label className="archive-toggle" htmlFor="show-archived">
                  <Checkbox.Root
                    id="show-archived"
                    className="task-checkbox"
                    checked={showArchived}
                    onCheckedChange={(checked) => {
                      const next = checked === true;
                      setShowArchived(next);
                      publish({ archived: next || undefined });
                    }}
                  >
                    <Checkbox.Indicator className="task-checkbox-indicator">
                      <CheckIcon size={12} aria-hidden="true" />
                    </Checkbox.Indicator>
                  </Checkbox.Root>
                  Show archived ({archivedCount})
                </label>
              </div>
              <div className="project-list-items">
                {visible.length ? (
                  visible.map((project) => {
                    const projectTasks = project.taskIds
                      .map((id) => tasks.find((task) => task.id === id))
                      .filter((task): task is Task => !!task);
                    const finished = projectTasks.filter(
                      (task) => task.status === "done",
                    ).length;
                    return (
                      <Button
                        type="button"
                        variant="ghost"
                        key={project.id}
                        data-row
                        className={
                          "project-list-item" +
                          (selected?.id === project.id ? " active" : "")
                        }
                        aria-current={
                          selected?.id === project.id ? "true" : undefined
                        }
                        disabled={busy}
                        onClick={() => select(project)}
                      >
                        <strong>{project.title}</strong>
                        <small>
                          {projectTasks.length
                            ? `${finished}/${projectTasks.length} tasks`
                            : "No tasks"}
                          {project.archivedAt ? " · archived" : ""}
                        </small>
                      </Button>
                    );
                  })
                ) : (
                  <p className="project-list-empty">
                    No projects match this filter.
                  </p>
                )}
              </div>
            </aside>
          )}
          {(!isPhone || phonePane === "detail") && (
            <article className="project-detail">
              {isPhone && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="phone-back"
                  onClick={() => setPhonePane("list")}
                >
                  ← Projects
                </Button>
              )}
              {selected ? (
                <>
                  <header className="project-detail-head">
                    <div>
                      <p className="eyebrow">
                        PROJECT · REV {selected.revision}
                        {selected.archivedAt ? " · ARCHIVED" : ""}
                      </p>
                    <div className="project-title-row">
                      <h2>{selected.title}</h2>
                      <DropdownMenu.Root>
                        <DropdownMenu.Trigger asChild>
                          <button
                            type="button"
                            className="project-status"
                            aria-label={
                              "Change project status (currently " +
                              names[selected.status] +
                              ")"
                            }
                            disabled={busy || !!selected.archivedAt}
                          >
                            <span
                              className={"status-dot " + selected.status}
                              aria-hidden="true"
                            />
                            {names[selected.status]}
                          </button>
                        </DropdownMenu.Trigger>
                        <DropdownMenu.Portal>
                          <DropdownMenu.Content
                            className="project-status-menu"
                            sideOffset={6}
                            align="start"
                          >
                            <DropdownMenu.RadioGroup
                              value={selected.status}
                              onValueChange={(value) =>
                                void setProjectStatus(value as ProjectStatus)
                              }
                            >
                              {order.map((s) => (
                                <DropdownMenu.RadioItem
                                  key={s}
                                  className="project-status-item"
                                  value={s}
                                >
                                  <span
                                    className={"status-dot " + s}
                                    aria-hidden="true"
                                  />
                                  {names[s]}
                                </DropdownMenu.RadioItem>
                              ))}
                            </DropdownMenu.RadioGroup>
                          </DropdownMenu.Content>
                        </DropdownMenu.Portal>
                      </DropdownMenu.Root>
                    </div>
                      <p className="project-meta">
                        <span>Edited {edited(selected.updatedAt)}</span>
                        <span>Created {edited(selected.createdAt)}</span>
                        {stale && (
                          <span className="warning-text">
                            Stale · {daysSince(selected.updatedAt)}d without
                            change
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="project-head-actions">
                      <div className="button-row">
                        {selected.archivedAt ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => restore(selected)}
                          >
                            Restore
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => archive(selected)}
                          >
                            Archive
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy || !!selected.archivedAt}
                          onClick={() => startEdit(selected)}
                        >
                          Edit details
                        </Button>
                      </div>
                    </div>
                  </header>
                  <div
                    className={
                      selected.outcome
                        ? "project-outcome"
                        : "project-outcome empty"
                    }
                  >
                    {selected.outcome ||
                      "No outcome yet. Say what this project should reach, then set it Active."}
                  </div>
                  <div className="project-callout">
                    <span className="micro">NEXT ACTION</span>
                    {nextTask ? (
                      <>
                        <strong>{nextTask.title}</strong>
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy}
                          onClick={() => openWork(nextTask)}
                        >
                          Open Work ↗
                        </Button>
                      </>
                    ) : (
                      <span className="muted">
                        {allLinkedDone
                          ? "All linked tasks are done — record the project outcome and complete it."
                          : inboxOnly
                            ? "Linked tasks are still in Inbox. Add a brief and move one to Ready before opening Work."
                            : linkedTasks.length
                              ? "No linked task is Ready or In progress. Prepare one before opening Work."
                              : "No next action yet. Add a task or link an existing one."}
                      </span>
                    )}
                  </div>
                  <section className="project-section">
                    <div className="project-section-head">
                      <h3>Tasks</h3>
                      <span className="count">
                        {done}/{linkedTasks.length}
                      </span>
                      <form
                        className="project-inline"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void addTask();
                        }}
                      >
                        <label className="sr-only" htmlFor="new-task-title">
                          New task title
                        </label>
                        <Input
                          id="new-task-title"
                          placeholder="Add a task…"
                          value={taskTitle}
                          disabled={busy || !!selected.archivedAt}
                          onChange={(e) => setTaskTitle(e.target.value)}
                        />
                        <Button
                          type="submit"
                          size="sm"
                          disabled={
                            busy || !!selected.archivedAt || !taskTitle.trim()
                          }
                        >
                          Add task
                        </Button>
                      </form>
                    </div>
                    {selected.taskIds.length ? (
                      selected.taskIds.map((id) => {
                        const task = tasks.find((t) => t.id === id);
                        if (!task)
                          return (
                            <div className="task-row" key={id}>
                              <span className="status-dot" />
                              <div className="task-row-title">
                                <span className="project-missing">
                                  Missing task · {id.slice(0, 8)}
                                </span>
                              </div>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                className="danger-quiet"
                                aria-label="Unlink missing task"
                                onClick={() => unlinkTask(id)}
                              >
                                <X aria-hidden="true" />
                              </Button>
                            </div>
                          );
                        return (
                          <div key={id}>
                            <div className="task-row">
                              <span className={"status-dot " + task.status} />
                              <div className="task-row-title">
                                <span>{task.title}</span>
                                <small>
                                  {task.status}
                                  {task.status === "done" && task.outcome
                                    ? " · " + task.outcome
                                    : ""}
                                </small>
                              </div>
                              {task.status === "inbox" && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  disabled={busy || !!selected.archivedAt}
                                  onClick={() => {
                                    setBriefing(task.id);
                                    setCompleting(null);
                                  }}
                                >
                                  {task.brief ? "Edit brief" : "Add brief"}
                                </Button>
                              )}
                              {task.status === "inbox" && task.brief && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  disabled={busy || !!selected.archivedAt}
                                  onClick={() => advance(task, "ready")}
                                >
                                  Ready
                                </Button>
                              )}
                              {task.status === "ready" && (
                                <>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="xs"
                                    disabled={busy || !!selected.archivedAt}
                                    onClick={() => advance(task, "doing")}
                                  >
                                    Start
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    disabled={busy}
                                    onClick={() => openWork(task)}
                                  >
                                    Open Work ↗
                                  </Button>
                                </>
                              )}
                              {task.status === "doing" && (
                                <>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="xs"
                                    disabled={busy || !!selected.archivedAt}
                                    onClick={() => {
                                      setCompleting(task.id);
                                      setBriefing(null);
                                    }}
                                  >
                                    Complete…
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    disabled={busy}
                                    onClick={() => openWork(task)}
                                  >
                                    Open Work ↗
                                  </Button>
                                </>
                              )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                className="danger-quiet"
                                aria-label={"Unlink task " + task.title}
                                disabled={busy || !!selected.archivedAt}
                                onClick={() => unlinkTask(task.id)}
                              >
                                <X aria-hidden="true" />
                              </Button>
                            </div>
                            {briefing === task.id && (
                              <form
                                className="project-complete"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void saveBrief(task);
                                }}
                              >
                                <label>
                                  Brief for “{task.title}”
                                  <Textarea
                                    autoFocus
                                    value={briefDraft}
                                    onChange={(e) =>
                                      setBriefDraft(e.target.value)
                                    }
                                  />
                                </label>
                                <div className="button-row">
                                  <Button
                                    type="submit"
                                    size="sm"
                                    disabled={busy}
                                  >
                                    Save brief
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setBriefing(null)}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </form>
                            )}
                            {completing === task.id && (
                              <form
                                className="project-complete"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void completeTask(task);
                                }}
                              >
                                <label>
                                  Outcome for “{task.title}”
                                  <Input
                                    autoFocus
                                    value={taskOutcome}
                                    onChange={(e) =>
                                      setTaskOutcome(e.target.value)
                                    }
                                  />
                                </label>
                                <div className="button-row">
                                  <Button
                                    type="submit"
                                    size="sm"
                                    disabled={busy}
                                  >
                                    Mark done
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setCompleting(null)}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </form>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <p className="project-missing">
                        No linked tasks yet. Add one above or link an existing
                        task.
                      </p>
                    )}
                    {!!linkableTasks.length && (
                      <div className="project-inline link-existing">
                        <Select
                          value={linkTaskId}
                          onValueChange={setLinkTaskId}
                          disabled={busy || !!selected.archivedAt}
                        >
                          <SelectTrigger
                            type="button"
                            aria-label="Link an existing task"
                            className="task-select-trigger"
                          >
                            <SelectValue placeholder="Link an existing task…" />
                          </SelectTrigger>
                          <SelectContent>
                            {linkableTasks.map((task) => (
                              <SelectItem key={task.id} value={task.id}>
                                {task.title} · {task.status}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={
                            busy || !linkTaskId || !!selected.archivedAt
                          }
                          onClick={linkTask}
                        >
                          Link task
                        </Button>
                      </div>
                    )}
                  </section>
                  <section className="project-section">
                    <div className="project-section-head">
                      <h3>Notes</h3>
                      <span className="count">{selected.notePaths.length}</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy || !!selected.archivedAt}
                        onClick={() => startNote(selected)}
                      >
                        New note
                      </Button>
                    </div>
                    {noteForm && (
                      <form
                        className="project-complete"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void createNote();
                        }}
                      >
                        <label>
                          Note path
                          <Input
                            autoFocus
                            value={notePath}
                            onChange={(e) => setNotePath(e.target.value)}
                            placeholder="Projects/note.md"
                            required
                          />
                        </label>
                        <div className="button-row">
                          <Button type="submit" size="sm" disabled={busy}>
                            Create note
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setNoteForm(false)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </form>
                    )}
                    {selected.notePaths.length ? (
                      selected.notePaths.map((path) => {
                        const exists = notes.some((note) => note.path === path);
                        return (
                          <div className="task-row" key={path}>
                            <FileText
                              className="note-glyph"
                              size={13}
                              aria-hidden="true"
                            />
                            <div className="task-row-title">
                              <span className="project-note">{path}</span>
                              {!exists && (
                                <small className="warning-text">
                                  Missing note · stale reference
                                </small>
                              )}
                            </div>
                            {exists ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                disabled={busy}
                                onClick={() => openNote(path)}
                              >
                                Open in X ↗
                              </Button>
                            ) : (
                              <span className="project-missing">Missing</span>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              className="danger-quiet"
                              aria-label={"Unlink note " + path}
                              disabled={busy || !!selected.archivedAt}
                              onClick={() => unlinkNote(path)}
                            >
                              <X aria-hidden="true" />
                            </Button>
                          </div>
                        );
                      })
                    ) : (
                      <p className="project-missing">
                        No linked notes yet. Create one or link an existing
                        note.
                      </p>
                    )}
                    {!!linkableNotes.length && (
                      <div className="project-inline link-existing">
                        <Select
                          value={linkNotePath}
                          onValueChange={setLinkNotePath}
                          disabled={busy || !!selected.archivedAt}
                        >
                          <SelectTrigger
                            type="button"
                            aria-label="Link an existing note"
                            className="task-select-trigger"
                          >
                            <SelectValue placeholder="Link an existing note…" />
                          </SelectTrigger>
                          <SelectContent>
                            {linkableNotes.map((note) => (
                              <SelectItem key={note.path} value={note.path}>
                                {note.path}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={
                            busy || !linkNotePath || !!selected.archivedAt
                          }
                          onClick={linkNote}
                        >
                          Link note
                        </Button>
                      </div>
                    )}
                  </section>
                  {selected.archivedAt && (
                    <div className="project-danger">
                      <span className="micro">ARCHIVED</span>
                      <p>
                        Archived projects are hidden by default and kept here
                        until you delete them. Deleting never touches tasks or
                        notes.
                      </p>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={busy}
                        onClick={() => requestRemove(selected)}
                      >
                        Delete permanently
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <div className="calm-empty">
                  <span>◇</span>
                  <h3>Nothing selected.</h3>
                  <p>
                    Adjust the filter or clear the search to find a project.
                  </p>
                </div>
              )}
            </article>
          )}
        </div>
      ) : (
        <div className="calm-empty">
          <span>◇</span>
          <h3>No projects yet.</h3>
          <p>
            Give a piece of work an outcome, then link the tasks and notes that
            serve it.
          </p>
          <Button type="button" size="sm" onClick={startCreate}>
            Create the first project
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={cancelOpen}
        returnFocusTo={cancelReturnFocus.current}
        title="Discard unsaved project changes?"
        description="Your edits stay in this tab if you keep editing. Discarding clears this form's unsaved title, outcome and status changes."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        destructive
        onCancel={() => setCancelOpen(false)}
        onConfirm={confirmCancel}
      />
      <ConfirmDialog
        open={!!pendingDelete}
        returnFocusTo={deleteReturnFocus.current}
        title="Delete this project?"
        description={`Permanently delete “${pendingDelete?.title ?? ""}”? Linked tasks and notes are not deleted.`}
        confirmLabel="Delete project"
        destructive
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          const project = pendingDelete;
          setPendingDelete(null);
          if (project) void remove(project);
        }}
      />
    </section>
  );
}
