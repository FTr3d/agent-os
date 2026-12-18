import { Checkbox } from "@/components/ui/checkbox";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  Calendar,
  Event,
  EventType,
  Task,
  TaskStatus,
  View,
} from "../../../shared/types";
import { api } from "../../client/api";
import { DraftStore, useDraft } from "../../app/drafts";
import type { KanbanView } from "../../app/navigation";
import {
  CalendarView,
  type CalendarViewConfig,
  type CalendarSavedViewState,
  type ViewDraft,
} from "../calendar/CalendarView";
import {
  EventEditor,
  type EventEditorRequest,
  type EventEditorSave,
  type SeriesEditorSave,
  type SeriesMasterLoad,
} from "../calendar/EventEditor";
import { ImportCalendar } from "../calendar/ImportCalendar";
import { calendarFetchRange } from "../calendar/date";
import { TaskList } from "./TaskList";
import { ViewSwitch } from "./ViewSwitch";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { Input } from "../ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { Textarea } from "../ui/textarea";
import "./task-workflows.css";

const columns: TaskStatus[] = ["inbox", "ready", "doing", "done"];
const names: Record<TaskStatus, string> = {
  inbox: "Inbox",
  ready: "Ready",
  doing: "In progress",
  done: "Done",
};
const FORM_KEY = "task-workflows:kanban:form";
const NEW_TITLE = "task-workflows:kanban:new:title";
const NEW_BRIEF = "task-workflows:kanban:new:brief";
const taskTitleKey = (id: string) => `task-workflows:task:${id}:title`;
const taskBriefKey = (id: string) => `task-workflows:task:${id}:brief`;
const taskStatusKey = (id: string) => `task-workflows:task:${id}:status`;
const taskOutcomeKey = (id: string) => `task-workflows:task:${id}:outcome`;
/** Local midnight today — the calendar view's initial anchor. */
function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

type FormTarget = { identity: string; keys: string[] };

export function TaskBoard({
  view,
  initialTaskId,
  onSelectionChange,
  onViewChange,
}: {
  /** The surface's active view; `board` when absent (bare renders, tests). */
  view?: KanbanView;
  initialTaskId?: string;
  onSelectionChange?: (entityId?: string) => void;
  onViewChange?: (view: KanbanView) => void;
}) {
  const activeView: KanbanView = view ?? "board";
  const [tasks, setTasks] = useState<Task[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [form, setForm] = useState<string | null>(
      () => initialTaskId ?? DraftStore.get(FORM_KEY) ?? null,
    );
  /*
   * Calendar view state (Task 3 + Task 4): the anchor is the surface's local
   * state; the applied saved view and its working draft live HERE — one
   * owner that survives range loading — because TaskBoard swaps the calendar
   * branch for a loading paragraph on every period navigation and leaf state
   * would drop the applied view (review fix 2). The layout is a field of the
   * draft when one exists (`applyView`/`changeDraft` mirror it down to
   * `calendarLayout` so the viewConfig prop and saved draft agree), and
   * stays plain surface state otherwise.
   *
   * Events and calendars are read-only here: the renderer shows what the
   * server returns. The event editor (Task 5) is wired here: like the saved
   * view state it lives with the OWNER surface so it survives range
   * loading, select/create open it, saving writes through the api and
   * refetches the calendar bundle.
   *
   * Loading is keyed by range: accepted data remembers the exact range it
   * answers, so an anchor change cannot present the old fetch's events as a
   * settled new range, a failed or unqueried range never renders as the
   * first-run empty state, and a recovered request clears the calendar
   * error (with a retry for the failed range).
   */
  const [calendarLoad, setCalendarLoad] = useState<{
      fetchKey: string;
      calendars: Calendar[];
      events: Event[];
    } | null>(null),
    [calendarBusy, setCalendarBusy] = useState(false),
    [calendarError, setCalendarError] = useState(""),
    [calendarAttempt, setCalendarAttempt] = useState(0),
    [calendarLayout, setCalendarLayout] =
      useState<CalendarViewConfig["layout"]>("month"),
    [calendarAnchor, setCalendarAnchor] = useState<Date>(() => startOfToday()),
    // The applied saved view and its working draft (Task 4). Null/null is
    // the untouched parent-config renderer; both survive range fetches.
    [savedView, setSavedView] = useState<CalendarSavedViewState>({
      active: null,
      draft: null,
    }),
    // The open event editor (Task 5): null when closed; busy/error own the
    // save request's state so the editor stays controlled. `dirty` tracks
    // any field change so replacing a draft asks before discarding it, and
    // the editor element sits outside the loading/view conditionals so a
    // period navigation, a failed fetch or a Board round-trip never unmount it.
    [calendarEditor, setCalendarEditor] = useState<EventEditorRequest | null>(
      null,
    ),
    [calendarEditorBusy, setCalendarEditorBusy] = useState(false),
    [calendarEditorError, setCalendarEditorError] = useState(""),
    [calendarEditorDirty, setCalendarEditorDirty] = useState(false),
    [calendarEditorSwap, setCalendarEditorSwap] =
      useState<EventEditorRequest | null>(null),
    [calendarEditorSwapOpen, setCalendarEditorSwapOpen] = useState(false),
    // The editor's identity: every open/swap increments so a discarded draft
    // can never leak into a replacement whose request looks identical (two
    // new-event drafts opened from the same instant share a startsAt).
    [calendarEditorNonce, setCalendarEditorNonce] = useState(0),
    // The fetched MASTER row for a series projection (Task 8): the
    // occurrence projection shares the master's rule but carries one
    // occurrence's times; the recurrence builder anchors on the master.
    // The fetch lifecycle travels with it (review round 2): an in-flight
    // or failed fetch blocks/degrades recurrence editing instead of
    // trusting the projection's date as the rule anchor.
    [calendarEditorMaster, setCalendarEditorMaster] = useState<Event | null>(
      null,
    ),
    [calendarEditorMasterLoad, setCalendarEditorMasterLoad] =
      useState<SeriesMasterLoad>("none"),
    // The event-type vocabulary (Task 5) has its own rows/error state so a
    // failed read keeps the last-good rows and surfaces an honest retry
    // instead of posing as an empty list.
    [calendarTypes, setCalendarTypes] = useState<EventType[]>([]),
    [calendarTypesError, setCalendarTypesError] = useState(""),
    // The import panel (Task 6): opened by the calendar's "Import a
    // calendar" CTA; a finished import bumps the bundle attempt so the
    // calendars + events refetch picks up the snapshot's rows.
    [calendarImportOpen, setCalendarImportOpen] = useState(false),
    // The board card's first-due editor (Task 12 fix round 1): a task
    // without a due date has no generated row yet, so the deadline editor
    // cannot open on it — this native-input affordance is the human hand
    // path that mints the first due through the same route the deadline
    // editor saves to. One panel at a time, seeded from the chosen card.
    [dueTarget, setDueTarget] = useState<Task | null>(null),
    [dueAllDay, setDueAllDay] = useState(true),
    [dueValue, setDueValue] = useState("");

  /** Applying a view copies its values into the draft (the working config). */
  function applySavedView(row: View): void {
    setSavedView({
      active: row,
      draft: {
        name: row.name,
        layout: row.layout,
        config: JSON.parse(JSON.stringify(row.config)),
      },
    });
    setCalendarLayout(row.layout);
  }

  /** Draft edits are the working config; the layout mirror follows. */
  function changeViewDraft(draft: ViewDraft): void {
    setSavedView((previous) => ({ ...previous, draft }));
    setCalendarLayout(draft.layout);
  }

  /** Create/update/restore/delete hand the surviving applied row back. */
  function changeActiveView(view: View | null): void {
    setSavedView((previous) => ({ ...previous, active: view }));
  }
  const previousInitial = useRef(initialTaskId);
  const aliveRef = useRef(true);
  /** Most-recent-wins token for the series editor's master fetch (Task 8). */
  const seriesMasterToken = useRef(0);
  const formIdentityRef = useRef<string | null>(null);
  const formGenerationRef = useRef(0);
  const pendingCancel = useRef<Array<[string, number]>>([]);
  const cancelTarget = useRef<FormTarget | null>(null);
  const cancelReturnFocus = useRef<HTMLElement | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  async function refresh() {
    setTasks(await api.tasks());
  }
  useEffect(() => {
    refresh()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  /*
   * Calendar reads (Task 3): one fetch around the anchor covers every
   * layout — the month grid (42 cells) plus the 30-day agenda, padded by a
   * day so date-only all-day tokens stay inside the server's instant
   * bounds. The fetch is keyed by its range and a retry attempt; its result
   * is only accepted by the effect that asked for it, a success clears the
   * calendar error, and a failure keeps the accepted data but surfaces a
   * calendar-specific notice with retry (the shared task-fetch error stays
   * scoped to the task list/board).
   */
  const calendarFetch = useMemo(
    () =>
      activeView === "calendar" ? calendarFetchRange(calendarAnchor) : null,
    [activeView, calendarAnchor],
  );
  const calendarFetchKey = calendarFetch
    ? calendarFetch.from + "|" + calendarFetch.to
    : null;
  useEffect(() => {
    if (!calendarFetch || !calendarFetchKey) return;
    let alive = true;
    setCalendarBusy(true);
    Promise.all([
      api.listCalendars(),
      api.listEvents({ from: calendarFetch.from, to: calendarFetch.to }),
    ])
      .then(([calendars, events]) => {
        if (!alive) return;
        setCalendarLoad({
          fetchKey: calendarFetchKey,
          calendars,
          events,
        });
        setCalendarError("");
        setCalendarBusy(false);
        // The type vocabulary rides the same range load but fails
        // independently (fix 4): a rejected read keeps the last-good rows
        // here and surfaces its own error+retry, while the events render on.
        void refreshCalendarTypes();
      })
      .catch((e) => {
        if (!alive) return;
        setCalendarError(
          (e as Error).message || "The calendar could not be loaded.",
        );
        setCalendarBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [calendarFetch, calendarFetchKey, calendarAttempt]);

  /* ---- event editing (Task 5) ------------------------------------------- */

  /**
   * The vocabulary load happens on every range load and through the
   * manager's Retry; a rejection keeps the last-good rows here and records
   * the error so the manager (and the panel notice) can retry it. Only the
   * most recent call may commit its result.
   */
  const calendarTypesToken = useRef(0);
  function refreshCalendarTypes(): void {
    const token = ++calendarTypesToken.current;
    api
      .listEventTypes()
      .then((fresh) => {
        if (calendarTypesToken.current !== token) return;
        setCalendarTypes(fresh);
        setCalendarTypesError("");
      })
      .catch((e) => {
        if (calendarTypesToken.current !== token) return;
        setCalendarTypesError(
          (e as Error).message || "Event types could not be loaded.",
        );
      });
  }

  /**
   * Opening (or switching) the editor while a dirty draft is up asks before
   * discarding it — the draft only exists in the open editor, so a silent
   * swap would lose the user's edits.
   */
  function requestCalendarEditor(next: EventEditorRequest): void {
    if (calendarEditor !== null && calendarEditorDirty) {
      setCalendarEditorSwap(next);
      setCalendarEditorSwapOpen(true);
      return;
    }
    openCalendarEditor(next);
  }

  function openCalendarEditor(next: EventEditorRequest): void {
    const token = ++seriesMasterToken.current;
    setCalendarEditorError("");
    // A series projection opens the master fetch (Task 8): the builder
    // anchors on the stored master's fields, not the occurrence's. The
    // lifecycle stays honest (review round 2): "loading" until the row or
    // the failure arrives — the editor blocks the recurrence edit in the
    // meantime and degrades to raw-original after a failure.
    if (next.mode === "edit" && next.event.recurrence_id !== null) {
      setCalendarEditorMaster(null);
      setCalendarEditorMasterLoad("loading");
      api
        .getEvent(next.event.id)
        .then((row) => {
          if (aliveRef.current && seriesMasterToken.current === token) {
            setCalendarEditorMaster(row);
            setCalendarEditorMasterLoad("ready");
          }
        })
        .catch(() => {
          if (aliveRef.current && seriesMasterToken.current === token) {
            setCalendarEditorMaster(null);
            setCalendarEditorMasterLoad("failed");
          }
        });
    } else {
      setCalendarEditorMaster(null);
      setCalendarEditorMasterLoad("none");
    }
    setCalendarEditor(next);
    setCalendarEditorNonce((n) => n + 1);
    setCalendarEditorDirty(false);
    setCalendarEditorSwap(null);
    setCalendarEditorSwapOpen(false);
  }
  function confirmCalendarEditorSwap(): void {
    if (calendarEditorSwap) openCalendarEditor(calendarEditorSwap);
  }
  function cancelCalendarEditorSwap(): void {
    setCalendarEditorSwap(null);
    setCalendarEditorSwapOpen(false);
  }

  /**
   * Select and create open the editor; saving closes it and refetches.
   * A recurring series member (a master with its rule or scheduled
   * additions) never takes the ordinary write path: it saves through the
   * scoped series editor instead (`saveSeriesEditor`), so a stray
   * invocation still cannot PATCH a projected row into the master (Task 5
   * fix 1). Rows already carrying a RECURRENCE-ID without a rule of their
   * own are stored exceptions and edit like plain rows.
   */
  function isSeriesMember(event: Event): boolean {
    return (
      event.rrule !== null ||
      (Array.isArray(event.rdates) && event.rdates.length > 0)
    );
  }
  function saveCalendarEditor(value: EventEditorSave): Promise<void> {
    const request = calendarEditor;
    if (!request) return Promise.resolve();
    if (request.mode === "edit" && isSeriesMember(request.event))
      return Promise.resolve();
    setCalendarEditorBusy(true);
    setCalendarEditorError("");
    const write =
      request.mode === "edit"
        ? api.updateEvent(request.event, {
            title: value.title,
            description: value.description,
            location: value.location,
            starts_at: value.starts_at,
            ends_at: value.ends_at,
            all_day: value.all_day,
            type: value.type,
          })
        : api.createEvent(value);
    return write
      .then(() => {
        setCalendarEditor(null);
        setCalendarEditorDirty(false);
        setCalendarEditorError("");
        setCalendarAttempt((n) => n + 1);
      })
      .catch((e) => {
        if (aliveRef.current)
          setCalendarEditorError(
            (e as Error).message || "The event could not be saved.",
          );
      })
      .finally(() => {
        if (aliveRef.current) setCalendarEditorBusy(false);
      });
  }
  /**
   * The scoped series saves (Task 8): "this event" excepts the occurrence,
   * "this and future" splits the series, "all" patches the master (with the
   * possibly edited rule). Failures surface in the editor; a success closes
   * it and refetches the calendar so the split/exception shape returns.
   */
  function saveSeriesEditor(value: SeriesEditorSave): Promise<void> {
    const request = calendarEditor;
    if (!request || request.mode !== "edit") return Promise.resolve();
    setCalendarEditorBusy(true);
    setCalendarEditorError("");
    const fields = {
      title: value.title,
      description: value.description,
      location: value.location,
      type: value.type,
      ...(value.all_day !== undefined ? { all_day: value.all_day } : {}),
      ...(value.starts_at !== undefined ? { starts_at: value.starts_at } : {}),
      ...(value.ends_at !== undefined ? { ends_at: value.ends_at } : {}),
    };
    const write =
      value.scope === "this"
        ? api.createException(request.event, {
            ...fields,
            occurrence: value.occurrence,
          })
        : value.scope === "future"
          ? api.splitSeries(request.event, {
              ...fields,
              occurrence: value.occurrence,
            })
          : api.updateEvent(request.event, {
              ...fields,
              ...(value.rrule !== undefined ? { rrule: value.rrule } : {}),
              ...(value.rdates !== undefined ? { rdates: value.rdates } : {}),
            });
    return write
      .then(() => {
        setCalendarEditor(null);
        setCalendarEditorMaster(null);
        setCalendarEditorMasterLoad("none");
        setCalendarEditorDirty(false);
        setCalendarEditorError("");
        setCalendarAttempt((n) => n + 1);
      })
      .catch((e) => {
        if (aliveRef.current)
          setCalendarEditorError(
            (e as Error).message || "The event could not be saved.",
          );
      })
      .finally(() => {
        if (aliveRef.current) setCalendarEditorBusy(false);
      });
  }
  useEffect(() => {
    if (initialTaskId) {
      setForm(initialTaskId);
    } else if (previousInitial.current && form === previousInitial.current) {
      // Only an external clear of the selected task closes its edit form. An
      // explicit create leaves `form` === "create", so it survives the parent
      // selection becoming undefined.
      setForm(null);
      DraftStore.clear(FORM_KEY);
    }
    previousInitial.current = initialTaskId;
  }, [initialTaskId]);
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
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
  const createMode = form === "create";
  const editTask =
    form && form !== "create"
      ? (tasks.find((task) => task.id === form) ?? null)
      : null;
  const liveFormIdentity = createMode ? "create" : (editTask?.id ?? null);
  if (formIdentityRef.current !== liveFormIdentity) {
    formIdentityRef.current = liveFormIdentity;
    formGenerationRef.current += 1;
  }
  const titleKey = createMode
    ? NEW_TITLE
    : editTask
      ? taskTitleKey(editTask.id)
      : null;
  const briefKey = createMode
    ? NEW_BRIEF
    : editTask
      ? taskBriefKey(editTask.id)
      : null;
  const [title, setTitle] = useDraft(
    titleKey,
    createMode ? "" : (editTask?.title ?? ""),
  );
  const [brief, setBrief] = useDraft(
    briefKey,
    createMode ? "" : (editTask?.brief ?? ""),
  );
  const [statusDraft, setStatusDraft] = useDraft(
    editTask ? taskStatusKey(editTask.id) : null,
    editTask?.status ?? "inbox",
  );
  const status = columns.includes(statusDraft as TaskStatus)
    ? (statusDraft as TaskStatus)
    : (editTask?.status ?? "inbox");
  const [outcome, setOutcome] = useDraft(
    editTask ? taskOutcomeKey(editTask.id) : null,
    editTask?.outcome ?? "",
  );
  useEffect(() => {
    if (!editTask) return;
    DraftStore.observeRead(
      taskTitleKey(editTask.id),
      editTask.title,
      editTask.revision,
      editTask.id,
    );
    DraftStore.observeRead(
      taskBriefKey(editTask.id),
      editTask.brief ?? "",
      editTask.revision,
      editTask.id,
    );
    DraftStore.observeRead(
      taskStatusKey(editTask.id),
      editTask.status,
      editTask.revision,
      editTask.id,
    );
    DraftStore.observeRead(
      taskOutcomeKey(editTask.id),
      editTask.outcome ?? "",
      editTask.revision,
      editTask.id,
    );
  }, [
    editTask?.id,
    editTask?.title,
    editTask?.brief,
    editTask?.status,
    editTask?.outcome,
    editTask?.revision,
  ]);

  function startCreate() {
    setForm("create");
    DraftStore.setMeta(FORM_KEY, "create");
    setError("");
    onSelectionChange?.(undefined);
  }
  function changeView(next: KanbanView) {
    onViewChange?.(next);
  }
  function select(task: Task) {
    setForm(task.id);
    DraftStore.setMeta(FORM_KEY, task.id);
    onSelectionChange?.(task.id);
  }
  function formHasUnsavedText() {
    const target = formTarget();
    return !!target && target.keys.some((key) => DraftStore.isDirty(key));
  }
  function currentFormIdentity(): string | null {
    return formIdentityRef.current;
  }
  function formTarget(): FormTarget | null {
    if (createMode) return { identity: "create", keys: [NEW_TITLE, NEW_BRIEF] };
    if (editTask) {
      return {
        identity: editTask.id,
        keys: [
          taskTitleKey(editTask.id),
          taskBriefKey(editTask.id),
          taskStatusKey(editTask.id),
          taskOutcomeKey(editTask.id),
        ],
      };
    }
    return null;
  }
  function clearFormMeta(identity: string | null) {
    if (identity && DraftStore.get(FORM_KEY) === identity) {
      DraftStore.clear(FORM_KEY);
    }
  }
  function closeForm(clearDrafts = true, target?: FormTarget | null) {
    const liveIdentity = currentFormIdentity();
    if (target !== undefined && liveIdentity !== target?.identity) return;
    if (clearDrafts && target) {
      for (const key of target.keys) DraftStore.clear(key);
    }
    setForm(null);
    clearFormMeta(target?.identity ?? liveIdentity);
    onSelectionChange?.(undefined);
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
    // History/selection may have moved the live form to another record while
    // the dialog was open. Never clear that record's unreviewed drafts.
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
  }, [cancelOpen, form, initialTaskId]);
  async function save() {
    const submittedTitle = title;
    const submittedBrief = brief;
    const submittedStatus = status;
    const submittedOutcome = outcome;
    const target = formTarget();
    const requestGeneration = formGenerationRef.current;
    const titleSubmitKey = target?.keys[0] ?? null;
    const briefSubmitKey = target?.keys[1] ?? null;
    const statusSubmitKey = editTask ? taskStatusKey(editTask.id) : null;
    const outcomeSubmitKey = editTask ? taskOutcomeKey(editTask.id) : null;
    const versions = {
      title: titleSubmitKey ? DraftStore.getVersion(titleSubmitKey) : 0,
      brief: briefSubmitKey ? DraftStore.getVersion(briefSubmitKey) : 0,
      status: statusSubmitKey ? DraftStore.getVersion(statusSubmitKey) : 0,
      outcome: outcomeSubmitKey ? DraftStore.getVersion(outcomeSubmitKey) : 0,
    };
    await action(async () => {
      let saved: Task;
      if (createMode) {
        if (!submittedTitle.trim()) {
          setError("A task title is required.");
          return;
        }
        saved = await api.createTask(submittedTitle, submittedBrief);
      } else if (editTask) {
        saved = await api.updateTask(editTask, {
          title: submittedTitle,
          brief: submittedBrief,
          status: submittedStatus,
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
      const briefKept = briefSubmitKey
        ? !DraftStore.accept(
            briefSubmitKey,
            submittedBrief,
            saved.brief ?? "",
            versions.brief,
            saved.revision,
            saved.id,
          )
        : false;
      const statusKept = statusSubmitKey
        ? !DraftStore.accept(
            statusSubmitKey,
            submittedStatus,
            saved.status,
            versions.status,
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
      if (!aliveRef.current) return;
      if (
        formGenerationRef.current !== requestGeneration ||
        formIdentityRef.current !== target?.identity
      ) {
        return;
      }
      if (titleKept || briefKept || statusKept || outcomeKept) {
        setError("Saved; newer edits are kept unsaved.");
        return;
      }
      closeForm(true, target);
    });
  }

  /**
   * The first-due hand path (Task 12 fix round 1): compose the native
   * input's value and dispatch it onto the same due route the deadline
   * editor saves to. An all-day due is the bare `YYYY-MM-DD` token; a timed
   * due parses the wall input in this browser's timezone (the definition
   * DeadlineBadge documents for all-day → timed conversions), so the stored
   * token is always a validated offset instant. Publishes the returned row
   * (the fresh revision stays with the owning list) and bumps the calendar
   * bundle attempt so the generated row appears on the next calendar read.
   */
  async function saveFirstDue() {
    // Duplicate-submit guard: a pending write locks the whole panel (N1,
    // review fix round 2) and this early return is the belt to the braces.
    if (busy) return;
    const task = dueTarget;
    if (!task || dueValue === "") return;
    await action(async () => {
      let dueAt: string;
      if (dueAllDay) {
        dueAt = dueValue;
      } else {
        const instant = new Date(dueValue);
        if (Number.isNaN(instant.getTime()))
          throw new Error("Pick a valid due date first.");
        dueAt = instant.toISOString();
      }
      const fresh = await api.setTaskDue(task, dueAt, dueAllDay);
      setTasks((rows) =>
        rows.map((row) => (row.id === fresh.id ? fresh : row)),
      );
      setCalendarAttempt((n) => n + 1);
      setDueTarget(null);
      setDueValue("");
    });
  }

  return (
    <section className="task-surface kanban-surface">
      <div className="section-toolbar">
        <ViewSwitch value={activeView} onChange={changeView} />
        {activeView === "board" && (
          <>
            <Badge variant="outline">Local fixture board</Badge>
            <span className="muted">Not synced with Hermes</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => action(refresh)}
              disabled={busy}
            >
              Refresh board
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={startCreate}
            >
              New task
            </Button>
          </>
        )}
      </div>
      {error && (
        <div role="alert" className="notice error">
          {error}
        </div>
      )}
      {activeView === "board" && (createMode || editTask) && (
        <form
          className="task-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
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
              {createMode ? "CAPTURE AN INTENTION" : "TASK DETAILS"}
            </p>
            <h2>{createMode ? "New task" : "Prepare & move"}</h2>
          </div>
          <label>
            Task title
            <Input
              value={title}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            Brief <small>Required before Ready</small>
            <Textarea
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
            />
          </label>
          {editTask && (
            <>
              <div className="task-field">
                <span className="task-field-label">Status</span>
                <Select
                  value={status}
                  onValueChange={(value) => setStatusDraft(value)}
                >
                  <SelectTrigger
                    type="button"
                    aria-label="Status"
                    className="task-select-trigger"
                    disabled={busy}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {columns.map((s) => (
                      <SelectItem key={s} value={s}>
                        {names[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <label>
                Outcome <small>Required before Done</small>
                <Textarea
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value)}
                />
              </label>
              <p className="muted">
                Inbox → Ready → In progress → Done. Done requires your own
                completion evidence.
              </p>
            </>
          )}
          <div className="button-row">
            <Button type="submit" size="sm" disabled={busy}>
              {createMode ? "Create task" : "Save task"}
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
      {activeView === "board" && dueTarget && (
        /* The first-due editor (Task 12 fix round 1): the same docking
           pattern as the task form; the board keeps one detail editor at a
           time, so this mounts only beside the board's own view. */
        <form
          className="task-form"
          data-testid="task-due"
          onSubmit={(e) => {
            e.preventDefault();
            void saveFirstDue();
          }}
        >
          <div>
            <p className="eyebrow">SET A DUE DATE</p>
            <h2>First due date</h2>
          </div>
          <p className="muted" data-testid="task-due-task">
            {dueTarget.title}
          </p>
          {/* Calendar.css ships with the surface; the deadline editor's
              checkbox/label classes keep the two due forms visually equal. */}
          <label className="view-builder-field view-builder-check">
            <Checkbox
              data-testid="task-due-all-day"
              aria-label="All day"
              checked={dueAllDay}
              disabled={busy}
              onCheckedChange={(checked) => setDueAllDay(checked === true)}
            />
            <span>All day</span>
          </label>
          <label>
            <span>{dueAllDay ? "Due date" : "Due time"}</span>
            <input
              type={dueAllDay ? "date" : "datetime-local"}
              data-testid="task-due-input"
              aria-label={dueAllDay ? "Due date" : "Due time"}
              value={dueValue}
              disabled={busy}
              onChange={(e) => setDueValue(e.target.value)}
            />
          </label>
          <div className="button-row">
            <Button
              type="submit"
              size="sm"
              data-testid="task-due-save"
              disabled={busy || dueValue === ""}
            >
              Save due date
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="task-due-cancel"
              disabled={busy}
              onClick={() => {
                setDueTarget(null);
                setDueValue("");
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
      {activeView === "calendar" &&
        (calendarError ? (
          <div>
            <div
              className="notice error kanban-calendar-error"
              data-testid="calendar-error"
              role="alert"
            >
              <span>{calendarError}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={calendarBusy}
                onClick={() => setCalendarAttempt((n) => n + 1)}
              >
                Retry calendar
              </Button>
            </div>
            {/* Loading only while a request is actually pending — a settled
                failure must stop claiming to load. No stale surface renders
                beside a failed fetch: accepted data returns on recovery, so
                an unqueried range can never pose as settled success. */}
            {calendarBusy && (
              <p className="muted" data-testid="calendar-loading">
                Loading calendar…
              </p>
            )}
          </div>
        ) : !calendarLoad || calendarLoad.fetchKey !== calendarFetchKey ? (
          <p className="muted" data-testid="calendar-loading">
            Loading calendar…
          </p>
        ) : (
          <>
            <CalendarView
              anchor={calendarAnchor}
              viewConfig={{
                layout: calendarLayout,
                calendars: calendarLoad.calendars,
                hours: { start: 7, end: 22 },
                density: "comfortable",
              }}
              saved={savedView}
              onApplyView={applySavedView}
              onDraftChange={changeViewDraft}
              onActiveChange={changeActiveView}
              events={calendarLoad.events}
              tasks={tasks}
              eventTypes={calendarTypes}
              typesError={calendarTypesError || undefined}
              onTypesChange={setCalendarTypes}
              onTypesRetry={refreshCalendarTypes}
              /* A successful due write publishes the returned Task row here:
                 the parent list holds the fresh revision/due, so closing and
                 reselecting the row (or navigating away and back) edits
                 against current state, never the write's pre-image. */
              onTaskChange={(next) =>
                setTasks((rows) =>
                  rows.map((task) => (task.id === next.id ? next : task)),
                )
              }
              onSelectEvent={(event) => {
                requestCalendarEditor({ mode: "edit", event });
              }}
              onCreateEvent={(draft) => {
                requestCalendarEditor({
                  mode: "new",
                  startsAt: draft.startsAt,
                });
              }}
              /* The empty state's writable-calendar hand path (Task 12 fix
                 round 1): the calendar create route is revision-free (a
                 create has no pre-image), so this stays one call plus a
                 bundle refetch; the empty state hides the affordance once a
                 writable local calendar exists. */
              onCreateCalendar={() =>
                void action(async () => {
                  await api.createCalendar({
                    name: "Local",
                    color: "#4f6df5",
                  });
                  setCalendarAttempt((n) => n + 1);
                })
              }
              onImport={() => setCalendarImportOpen(true)}
              onAnchorChange={setCalendarAnchor}
              onConfigChange={(config) => setCalendarLayout(config.layout)}
            />
          </>
        ))}
      {calendarImportOpen && calendarLoad && (
        <ImportCalendar
          calendars={calendarLoad.calendars}
          onCancel={() => setCalendarImportOpen(false)}
          onImport={async (input) => {
            const result = await api.importCalendar(input);
            // The snapshot's rows (and the calendar itself) land through a
            // fresh bundle fetch; the panel stays open with the diff.
            setCalendarAttempt((n) => n + 1);
            return result;
          }}
        />
      )}
      {calendarEditor && calendarLoad && (
        <EventEditor
          key={`calendar-editor-${calendarEditorNonce}`}
          request={calendarEditor}
          calendars={calendarLoad.calendars}
          eventTypes={calendarTypes}
          busy={calendarEditorBusy}
          error={calendarEditorError || undefined}
          seriesMaster={calendarEditorMaster}
          seriesMasterLoad={calendarEditorMasterLoad}
          onCancel={() => {
            setCalendarEditor(null);
            setCalendarEditorMaster(null);
            setCalendarEditorMasterLoad("none");
            setCalendarEditorDirty(false);
            setCalendarEditorSwap(null);
            setCalendarEditorSwapOpen(false);
          }}
          onSave={saveCalendarEditor}
          onSeriesSave={saveSeriesEditor}
          onEdit={() => setCalendarEditorDirty(true)}
        />
      )}
      {activeView === "list" &&
        (loading ? (
          <p className="muted">Loading tasks…</p>
        ) : (
          <TaskList tasks={tasks} />
        ))}
      {activeView === "board" &&
        (loading ? (
          <p className="muted">Loading board…</p>
        ) : (
          <div className="kanban">
            {columns.map((s) => (
              <section className="kanban-column" key={s}>
                <header>
                  <span className={"status-dot " + s} aria-hidden="true" />
                  <h2>{names[s]}</h2>
                  <span className="count">
                    {tasks.filter((t) => t.status === s).length}
                  </span>
                </header>
                <div className="column-body">
                  {tasks
                    .filter((t) => t.status === s)
                    .map((task) => (
                      <article
                        className="kanban-row"
                        key={task.id}
                        data-selected={editTask?.id === task.id || undefined}
                      >
                        <Button
                          type="button"
                          variant="ghost"
                          className="kanban-row-title h-auto w-full justify-start whitespace-normal px-0 py-0 text-left"
                          disabled={busy}
                          onClick={() => select(task)}
                        >
                          {task.title}
                        </Button>
                        <p className="kanban-row-brief">
                          {task.brief ||
                            "Add a clear brief before moving to Ready."}
                        </p>
                        {task.status === "done" && (
                          <p className="kanban-row-outcome">✓ {task.outcome}</p>
                        )}
                        <div className="kanban-row-actions">
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            disabled={busy}
                            onClick={() => select(task)}
                          >
                            Edit / move
                          </Button>
                          {/* First-due hand path (Task 12 fix round 1): the
                            deadline editor only opens on a generated row, so
                            a task without a due date is given one here, in
                            the board's own card actions, through a native
                            date-time input. Dated tasks keep editing their
                            due in the calendar's deadline editor. */}
                          {!task.dueAt && !(createMode || editTask) && (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              data-testid="task-set-due"
                              disabled={busy}
                              onClick={() => {
                                setDueTarget(task);
                                setDueAllDay(true);
                                setDueValue("");
                              }}
                            >
                              Set due…
                            </Button>
                          )}
                        </div>
                      </article>
                    ))}
                  {!tasks.some((t) => t.status === s) && (
                    <p className="column-empty">
                      {s === "inbox"
                        ? "Capture what comes next."
                        : s === "ready"
                          ? "A clear brief opens the way."
                          : s === "doing"
                            ? "One thing at a time."
                            : "Outcomes, not just checkmarks."}
                    </p>
                  )}
                </div>
              </section>
            ))}
          </div>
        ))}
      <ConfirmDialog
        open={cancelOpen}
        returnFocusTo={cancelReturnFocus.current}
        title="Discard unsaved task changes?"
        description="Your edits stay in this tab if you keep editing. Discarding clears this task form's unsaved title, brief, status and outcome changes."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        destructive
        onCancel={() => setCancelOpen(false)}
        onConfirm={confirmCancel}
      />
      <ConfirmDialog
        open={calendarEditorSwapOpen}
        title="Discard the unsaved event draft?"
        description="Switching to another event replaces the open editor. The current draft's title, calendar, type, times and notes would be lost."
        confirmLabel="Discard draft"
        cancelLabel="Keep editing"
        destructive
        onCancel={cancelCalendarEditorSwap}
        onConfirm={confirmCalendarEditorSwap}
      />
    </section>
  );
}
