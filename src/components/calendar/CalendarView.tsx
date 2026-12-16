import { useEffect, useState } from "react";
import type {
  Calendar,
  Event,
  EventType,
  EventTypeCreateRequest,
  Task,
  View,
  ViewConfig,
  ViewVersion,
} from "../../../shared/types";
import { DEFAULT_VIEW_CONFIG } from "../../../shared/calendar/view-rules";
import { api } from "../../client/api";
import { ApiError } from "../../client/api-error";
import {
  FALLBACK_CALENDAR_COLOR,
  addDays,
  addMonths,
  dayKey,
  layoutRange,
  sameDay,
  startOfDay,
  startOfWeek,
  expandVisible,
  DEFAULT_WORK_HOURS,
  type CalendarLayout,
  type WorkingHours,
} from "./date";
import { AgendaView, type AgendaTypeRef } from "./AgendaView";
import { DayView } from "./DayView";
import { MonthView } from "./MonthView";
import { WeekView } from "./WeekView";
import { ViewBuilder } from "./ViewBuilder";
import { VersionHistory } from "./VersionHistory";
import { EventTypeManager } from "./EventTypeManager";
import { DeadlineBadge } from "./DeadlineBadge";
import "./calendar.css";

/**
 * The Kanban surface's Calendar view (calendar plan Tasks 3, 4 and 10). It
 * renders the four read-only layouts — month, week, day, agenda — over
 * events the parent fetched with `listEvents`. Events display exactly as
 * the server returns them: no client recurrence expansion (Task 7 owns the
 * engine) and no `Task.dueAt` computation — generated deadline rows are
 * server events (Task 10), and selecting one opens the DeadlineBadge, the
 * due editor the row derives from, instead of the ordinary editor.
 *
 * The anchor belongs to the parent; `onAnchorChange` and `onConfigChange`
 * hand new values back. The saved-view state (Task 4) is owned by the parent
 * surface and rides in as `saved` — applied row plus working draft — because
 * TaskBoard swaps this component for a loading paragraph on every range
 * fetch and leaf state would silently drop the applied view (review fix 2):
 * the draft's filters, layout, hours and density therefore survive period
 * navigation, and the parent's `viewConfig` still drives the renderer when
 * `saved.draft` is null (Task 3 behaviour, unchanged). Panel-local state —
 * the saved list, versions, notices — stays here, fetched lazily.
 *
 * Event selection and creation are callbacks — every affordance backed by an
 * absent callback renders disabled with a visible reason. The current
 * instant is one cleaned-up minute tick shared by every layout's today mark
 * and the now line, so the marker advances while the view sits idle.
 */

const MINUTE_MS = 60_000;
const SEAM_REASON =
  "Event creation, selection and import arrive with the calendar forms update";
const VIEWS_UNWIRED_REASON =
  "Saved-view state arrives with the Kanban surface wiring";

export type CalendarViewConfig = {
  layout: CalendarLayout;
  /**
   * Calendar rows backing colour and name lookups. The colour bar is always
   * calendar-based (spec: no project colours); an event whose calendar row
   * is missing falls back to the token colour. The kind and read-only flags
   * back the view builder's RO badges (Task 6).
   */
  calendars?: Pick<Calendar, "id" | "name" | "color" | "kind" | "read_only">[];
  /** Working window of the hour grids; the plan default is 07:00–22:00. */
  hours?: WorkingHours;
  density?: "comfortable" | "compact";
};

/** A create draft: an absolute start instant; the editor adds the shape. */
export type EventDraft = { startsAt: string };

export type ViewDraft = {
  name: string;
  layout: CalendarLayout;
  config: ViewConfig;
};

/**
 * The saved-view state the owning surface holds: the applied row (`active`)
 * and the working draft the renderer already shows. Both survive range
 * loading; null/null renders the parent's fixed config.
 */
export type CalendarSavedViewState = {
  active: View | null;
  draft: ViewDraft | null;
};

/**
 * Panel notices distinguish what failed, because recovery differs. A failed
 * mutation's target rides along (fix 6): recovery acts on THE ROW THE
 * MUTATION TARGETED, never blindly on the applied row — deleting a
 * non-applied row must not reapply or discard the applied draft. A list
 * failure that happened DURING a recovery remembers the recovery target, so
 * Retry reruns the recovery instead of the plain list refresh.
 */
type Notice =
  | {
      kind: "list";
      message: string;
      /** Set when this list failure interrupted a recovery for `targetId`. */
      recovery?: { targetId: string | null };
    }
  | { kind: "conflict"; message: string; targetId: string | null }
  | { kind: "removed"; message: string; targetId: string | null }
  | { kind: "mutation"; message: string };

/** A view config is pure JSON, so a round-trip is a deep clone. */
const cloneViewConfig = (config: ViewConfig): ViewConfig =>
  JSON.parse(JSON.stringify(config)) as ViewConfig;

export function CalendarView({
  anchor,
  viewConfig,
  saved,
  events,
  tasks,
  eventTypes,
  typesError,
  onSelectEvent,
  onCreateEvent,
  onCreateCalendar,
  onImport,
  onAnchorChange,
  onConfigChange,
  onApplyView,
  onDraftChange,
  onActiveChange,
  onTypesChange,
  onTypesRetry,
  onTaskChange,
}: {
  anchor: Date;
  viewConfig: CalendarViewConfig;
  /** Owner-held saved-view state; survives the parent's range loading. */
  saved?: CalendarSavedViewState;
  events: Event[];
  tasks: Task[];
  /**
   * The event-type rows (Task 5), fetched by the owning surface alongside
   * its calendar bundle: the agenda glyph lookup, the builder checkboxes
   * and the manager all read this one list, and mutations hand the fresh
   * list back through `onTypesChange`. A failed vocabulary READ is reported
   * through `typesError` (last-good rows are kept) and retried through
   * `onTypesRetry` — an unavailable list never poses as an empty one.
   */
  eventTypes?: EventType[];
  typesError?: string;
  onSelectEvent?: (event: Event) => void;
  onCreateEvent?: (draft: EventDraft) => void;
  /**
   * The empty state's "New calendar" hand path (Task 12 fix round 1): a
   * person on a fresh workspace cannot create a writable local calendar
   * anywhere else — imports are read-only snapshots by definition. The
   * owner creates one through the calendar create route and refetches the
   * bundle; absent, the affordance renders disabled with a reason. Shown
   * only while no writable local calendar exists.
   */
  onCreateCalendar?: () => void;
  /** The "Import a calendar" CTA; the import flow arrives with Task 6. */
  onImport?: () => void;
  onAnchorChange: (anchor: Date) => void;
  onConfigChange?: (config: CalendarViewConfig) => void;
  /** Apply a saved view: the owner copies its values into the draft. */
  onApplyView?: (view: View) => void;
  /** The working draft changed (builder edit, save, restore, seed). */
  onDraftChange?: (draft: ViewDraft) => void;
  /** The applied row changed (create, update, restore, delete, clear). */
  onActiveChange?: (view: View | null) => void;
  /** The type list changed (create, delete, refresh through the manager). */
  onTypesChange?: (types: EventType[]) => void;
  /** Retry the owner's vocabulary load after a failure. */
  onTypesRetry?: () => void;
  /**
   * A due write succeeded and the owner must adopt the returned Task row
   * (Task 10 fix: the fresh revision/shape lives with the owning surface,
   * not in this panel's ephemeral cache) — on save and on clear.
   */
  onTaskChange?: (task: Task) => void;
}) {
  /* ---- saved-view panel state (transient; the owner holds the truth) --- */
  const active = saved?.active ?? null;
  const draft = saved?.draft ?? null;
  const viewsWired = Boolean(onApplyView && onDraftChange && onActiveChange);
  const [panel, setPanel] = useState<
    "closed" | "builder" | "history" | "types"
  >("closed");
  const [views, setViews] = useState<View[]>([]);
  const [viewsLoaded, setViewsLoaded] = useState(false);
  const [versions, setVersions] = useState<ViewVersion[] | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [viewBusy, setViewBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  /* ---- event-type state (Task 5; rows owned by the parent) ------------- */
  const typeRows = eventTypes ?? [];
  const [typesBusy, setTypesBusy] = useState(false);
  const [typesNotice, setTypesNotice] = useState<string | null>(null);
  /* ---- generated deadline rows (Task 10) -------------------------------- */
  /**
   * A deadline row opens the DeadlineBadge — the due-date editor the row is
   * derived from — instead of the ordinary event editor: the row's date IS
   * its task's due date, the only write is the task's due route, and
   * deleting asks then clears the due date. The panel is local state, kept
   * across its own save's range refetch (the parent's fetch key is
   * unchanged by an anchor refresh, so this component stays mounted), and
   * `freshTask` holds the row the write answered with so the panel never
   * saves against a stale revision while the parent's task list lags.
   */
  const [deadline, setDeadline] = useState<Event | null>(null);
  const [freshTask, setFreshTask] = useState<Task | null>(null);
  const [deadlineBusy, setDeadlineBusy] = useState(false);
  const [deadlineError, setDeadlineError] = useState("");

  const layout: CalendarLayout = draft?.layout ?? viewConfig.layout ?? "month";
  const hours = draft?.config.hours ?? viewConfig.hours ?? DEFAULT_WORK_HOURS;
  const density = draft?.config.density ?? viewConfig.density ?? "comfortable";
  const calendarIds = draft?.config.calendars ?? [];
  const types = draft?.config.types ?? [];
  const search = draft?.config.search ?? "";
  const linkedOnly = draft?.config.linkedOnly ?? false;
  const calendars = viewConfig.calendars ?? [];
  const range = layoutRange(layout, anchor);
  const filteredEvents = events.filter((event) =>
    matchesFilters(event, { calendarIds, types, search, linkedOnly }),
  );
  const occurrences = expandVisible(filteredEvents, range);
  const selectEnabled = Boolean(onSelectEvent);
  const createEnabled = Boolean(onCreateEvent);
  /** Nothing of the editor seam is wired — the renderer explains it all. */
  const seamsUnwired = !(onSelectEvent || onCreateEvent || onImport);
  /** Task 5 wired create/select; only the import seam may remain. */
  const importOnlyUnwired = (onSelectEvent || onCreateEvent) && !onImport;
  /** The live draft no longer matches the applied view's stored values. */
  const dirty =
    Boolean(active && draft) &&
    JSON.stringify(draft) !==
      JSON.stringify({
        name: active!.name,
        layout: active!.layout,
        config: active!.config,
      });

  // One minute tick for the whole view: the today mark and the now line
  // advance while the calendar sits idle, cleaned up on unmount.
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), MINUTE_MS);
    return () => window.clearInterval(timer);
  }, []);

  const notifyLayout = (next: CalendarLayout): void => {
    onConfigChange?.({ ...viewConfig, layout: next });
  };
  /**
   * One layout owner: with a draft, the draft holds it (and the owner
   * mirrors it onto the parent's layout prop); without one, the parent's
   * prop drives the layout exactly as in Task 3.
   */
  const adoptLayout = (next: CalendarLayout): void => {
    if (draft && onDraftChange) {
      onDraftChange({ ...draft, layout: next });
      return;
    }
    notifyLayout(next);
  };

  function calendarOf(event: Event) {
    return (
      calendars.find((calendar) => calendar.id === event.calendar_id) ?? null
    );
  }
  function colorOf(event: Event): string {
    return calendarOf(event)?.color ?? FALLBACK_CALENDAR_COLOR;
  }
  /**
   * The type row an event carries, resolved for the agenda's glyph and
   * label; an id the store never listed (a legacy or imported row) keeps
   * the raw-id rendering.
   */
  function typeOf(event: Event): AgendaTypeRef | null {
    const row = typeRows.find((entry) => entry.id === event.type);
    return row ? { name: row.name, glyph: row.glyph, color: row.color } : null;
  }

  /* ---- generated deadline rows (Task 10) -------------------------------- */

  const deadlineTask = deadline
    ? freshTask?.id === deadline.task_id
      ? freshTask
      : (tasks.find((task) => task.id === deadline.task_id) ?? null)
    : null;

  /**
   * The one selection seam: a row in a deadline-kind calendar routes to its
   * due editor (the panel above) exactly when its task is at hand; every
   * other row — and an unresolvable deadline row — keeps the owner's
   * selection behaviour.
   */
  function selectEvent(event: Event): void {
    if (calendarOf(event)?.kind === "deadline" && event.task_id) {
      setDeadline(event);
      setFreshTask(null);
      setDeadlineError("");
      return;
    }
    onSelectEvent?.(event);
  }

  /**
   * Saving maps onto the task's due route (the row is derived server-side,
   * so nothing here writes an event); the fresh task row is kept for the
   * panel and the range bundle refreshes without moving the anchor — a new
   * anchor object with the same instant re-keys the owner's fetch memo.
   */
  async function saveDeadlineDue(due: {
    dueAt: string;
    dueAllDay: boolean;
  }): Promise<void> {
    const task = deadlineTask;
    if (!task || deadlineBusy) return;
    setDeadlineBusy(true);
    setDeadlineError("");
    try {
      const fresh = await api.setTaskDue(task, due.dueAt, due.dueAllDay);
      // The returned row is published to the owning surface (the parent's
      // task list becomes the durable copy) and kept as the panel's
      // fallback for owners that do not wire onTaskChange.
      setFreshTask(fresh);
      onTaskChange?.(fresh);
      onAnchorChange(new Date(anchor.getTime()));
    } catch (error) {
      setDeadlineError(errorMessage(error, "The due date could not be saved."));
    } finally {
      setDeadlineBusy(false);
    }
  }

  /** The confirmed removal: clear `dueAt` — never a delete of the event. */
  async function clearDeadline(): Promise<void> {
    const task = deadlineTask;
    if (!task || deadlineBusy) return;
    setDeadlineBusy(true);
    setDeadlineError("");
    try {
      const fresh = await api.setTaskDue(task, null, false);
      onTaskChange?.(fresh);
      setFreshTask(null);
      setDeadline(null);
      onAnchorChange(new Date(anchor.getTime()));
    } catch (error) {
      setDeadlineError(
        errorMessage(error, "The deadline could not be removed."),
      );
    } finally {
      setDeadlineBusy(false);
    }
  }

  function stepAnchor(direction: 1 | -1) {
    if (layout === "month") onAnchorChange(addMonths(anchor, direction));
    else if (layout === "week")
      onAnchorChange(addDays(startOfWeek(anchor), 7 * direction));
    else if (layout === "day")
      onAnchorChange(addDays(startOfDay(anchor), direction));
    else onAnchorChange(addDays(startOfDay(anchor), 30 * direction));
  }

  function openDay(day: Date) {
    const settled = startOfDay(day);
    if (!sameDay(settled, anchor)) onAnchorChange(settled);
    adoptLayout("day");
  }

  function createDayDraft(day: Date, hour = 9) {
    onCreateEvent?.({
      startsAt: new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        hour,
      ).toISOString(),
    });
  }

  /* ---- saved-view actions (Task 4) ------------------------------------ */

  async function fetchViews(): Promise<void> {
    setViewBusy(true);
    setNotice(null);
    try {
      setViews(await api.listViews());
      setViewsLoaded(true);
    } catch (error) {
      setNotice({
        kind: "list",
        message: errorMessage(error, "Saved views could not be loaded."),
      });
    } finally {
      setViewBusy(false);
    }
  }

  /** Opening seeds the draft from the live config; list loads lazily. */
  function togglePanel(): void {
    if (panel === "builder" || panel === "history") {
      setPanel("closed");
      return;
    }
    setPanel("builder");
    if (!draft && onDraftChange)
      onDraftChange({
        name: active?.name ?? "Current view",
        layout,
        config: { ...DEFAULT_VIEW_CONFIG, hours: { ...hours }, density },
      });
    if (!viewsLoaded) void fetchViews();
  }

  /**
   * Recovery for a failed mutation (review fix 6): refresh the list and act
   * on the failed mutation's TARGET row — when that row is the applied view,
   * re-applying its stored values refreshes the mutation gate (an explicit
   * action that discards the unsaved edits, never a silent overwrite); a
   * target removed out-of-band detaches the applied row and leaves the
   * working filters on as unsaved state; a target that is NOT the applied
   * row is only refreshed in the list — the gate of row B (or its absence)
   * comes back with it, and the applied row A and its draft are untouched.
   * A transient `listViews` failure inside the recovery retries THE WHOLE
   * RECOVERY for the same target (the notice carries `recovery.targetId`),
   * never falling back to a plain list refresh that would leave a stale
   * mutation gate behind.
   */
  async function reloadStoredViews(
    targetId: string | null = null,
  ): Promise<void> {
    setNotice(null);
    setViewBusy(true);
    try {
      const fresh = await api.listViews();
      setViews(fresh);
      setViewsLoaded(true);
      if (targetId === null) return;
      const target = fresh.find((entry) => entry.id === targetId) ?? null;
      if (target && targetId === active?.id && onApplyView) {
        onApplyView(target);
      } else if (!target && targetId === active?.id && onActiveChange) {
        onActiveChange(null);
        setVersions(null);
        setNotice({
          kind: "mutation",
          message:
            "This view no longer exists. Its filters stay on as unsaved edits.",
        });
      }
    } catch (error) {
      setNotice({
        kind: "list",
        message: errorMessage(error, "Saved views could not be loaded."),
        recovery: { targetId },
      });
    } finally {
      setViewBusy(false);
    }
  }

  /** A failed mutation needs its own recovery, not a list retry (fix 6). */
  function failedMutation(
    error: unknown,
    fallback: string,
    targetId: string | null,
  ): void {
    const message = errorMessage(error, fallback);
    if (error instanceof ApiError && error.status === 409)
      setNotice({
        kind: "conflict",
        message:
          message +
          " This view changed while you were editing. Reload it to continue from the stored version.",
        targetId,
      });
    else if (error instanceof ApiError && error.status === 404)
      setNotice({
        kind: "removed",
        message: message + " This view no longer exists.",
        targetId,
      });
    else setNotice({ kind: "mutation", message });
  }

  function applyView(row: View): void {
    setVersions(null);
    onApplyView?.(row);
  }

  async function saveAsView(next: ViewDraft): Promise<void> {
    setViewBusy(true);
    try {
      const created = await api.createView({
        name: next.name,
        layout: next.layout,
        config: next.config,
      });
      setViews((rows) => [...rows, created]);
      onActiveChange?.(created);
      onDraftChange?.({
        name: created.name,
        layout: created.layout,
        config: cloneViewConfig(created.config),
      });
      setVersions(null);
      setNotice(null);
    } catch (error) {
      // A create has no prior row, so its conflict recovery has no target.
      failedMutation(error, "The view could not be saved.", null);
    } finally {
      setViewBusy(false);
    }
  }

  /** Saving over the applied view appends its next version (v2, v3, …). */
  async function saveExisting(next: ViewDraft): Promise<void> {
    if (!active) return;
    setViewBusy(true);
    try {
      const updated = await api.updateView(active, {
        name: next.name,
        layout: next.layout,
        config: next.config,
      });
      setViews((rows) =>
        rows.map((row) => (row.id === updated.id ? updated : row)),
      );
      onActiveChange?.(updated);
      onDraftChange?.({
        name: updated.name,
        layout: updated.layout,
        config: cloneViewConfig(updated.config),
      });
      setVersions(null);
      setNotice(null);
    } catch (error) {
      failedMutation(error, "The view could not be saved.", active.id);
    } finally {
      setViewBusy(false);
    }
  }

  async function deleteView(row: View): Promise<void> {
    setViewBusy(true);
    try {
      await api.deleteView(row);
      setViews((rows) => rows.filter((entry) => entry.id !== row.id));
      if (active?.id === row.id) {
        // The working filters stay live as unsaved state; the row and its
        // versions are gone from the store.
        onActiveChange?.(null);
        setVersions(null);
      }
      setNotice(null);
    } catch (error) {
      // The failed row is the target: deleting non-applied row B recovers
      // B's gate (or absence) without ever touching applied row A.
      failedMutation(error, "The view could not be deleted.", row.id);
    } finally {
      setViewBusy(false);
    }
  }

  /** Failed versions fetches are panel-scoped errors with a retry (fix 7). */
  async function openHistory(): Promise<void> {
    if (!active) return;
    setPanel("history");
    setVersions(null);
    setHistoryError("");
    setViewBusy(true);
    try {
      setVersions(await api.listViewVersions(active));
    } catch (error) {
      setHistoryError(errorMessage(error, "Versions could not be loaded."));
    } finally {
      setViewBusy(false);
    }
  }

  /** Restore = update with an older snapshot's values → the next version. */
  async function restoreVersion(version: ViewVersion): Promise<void> {
    if (!active) return;
    setViewBusy(true);
    try {
      const updated = await api.updateView(active, {
        name: version.name,
        layout: version.layout,
        config: cloneViewConfig(version.config),
      });
      setViews((rows) =>
        rows.map((row) => (row.id === updated.id ? updated : row)),
      );
      onActiveChange?.(updated);
      onDraftChange?.({
        name: updated.name,
        layout: updated.layout,
        config: cloneViewConfig(updated.config),
      });
      setNotice(null);
      setHistoryError("");
      setVersions(await api.listViewVersions(updated));
    } catch (error) {
      failedMutation(error, "The version could not be restored.", active.id);
    } finally {
      setViewBusy(false);
    }
  }

  /* ---- event-type actions (Task 5) ------------------------------------- */

  /**
   * Mutations hand the fresh list to the owning surface (rows stay with the
   * bundle fetch) and resolve only on confirmed success — create REJECTS on
   * failure so the manager keeps its entered values, and every refusal
   * surfaces as the panel's error with a refresh retry, so an unknown
   * mutation state is never guessed at.
   */
  async function createType(input: EventTypeCreateRequest): Promise<void> {
    setTypesBusy(true);
    setTypesNotice(null);
    try {
      const created = await api.createEventType(input);
      onTypesChange?.([...typeRows, created]);
    } catch (error) {
      const message = errorMessage(
        error,
        "The event type could not be created.",
      );
      setTypesNotice(message);
      throw error instanceof Error ? error : new Error(message);
    } finally {
      setTypesBusy(false);
    }
  }
  async function removeType(row: EventType): Promise<void> {
    setTypesBusy(true);
    setTypesNotice(null);
    try {
      await api.deleteEventType(row);
      onTypesChange?.(typeRows.filter((entry) => entry.id !== row.id));
    } catch (error) {
      setTypesNotice(
        errorMessage(error, "The event type could not be removed."),
      );
    } finally {
      setTypesBusy(false);
    }
  }
  async function refreshTypes(): Promise<void> {
    setTypesNotice(null);
    // The owner fetched the vocabulary with its bundle and holds the load
    // error state — retry that load when wired; fall back to a direct fetch
    // for a bare renderer.
    if (onTypesRetry) {
      onTypesRetry();
      return;
    }
    setTypesBusy(true);
    try {
      onTypesChange?.(await api.listEventTypes());
    } catch (error) {
      setTypesNotice(errorMessage(error, "Event types could not be loaded."));
    } finally {
      setTypesBusy(false);
    }
  }

  return (
    <div
      className="calendar-view"
      data-testid="calendar-view"
      data-density={density}
    >
      <div className="calendar-toolbar">
        <div className="calendar-nav">
          <button
            type="button"
            aria-label="Previous period"
            onClick={() => stepAnchor(-1)}
          >
            ‹
          </button>
          <button type="button" onClick={() => onAnchorChange(startOfDay(now))}>
            Today
          </button>
          <button
            type="button"
            aria-label="Next period"
            onClick={() => stepAnchor(1)}
          >
            ›
          </button>
        </div>
        <h2 className="calendar-title">{titleFor(layout, anchor)}</h2>
        <div className="calendar-spacer" />
        <div className="calendar-seg" role="group" aria-label="Calendar layout">
          {(["month", "week", "day", "agenda"] as const).map((token) => (
            <button
              key={token}
              type="button"
              className={layout === token ? "selected" : ""}
              aria-pressed={layout === token}
              onClick={() => adoptLayout(token)}
            >
              {LAYOUT_LABELS[token]}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="calendar-views-toggle"
          aria-expanded={viewsWired && panel !== "closed" && panel !== "types"}
          aria-pressed={viewsWired && panel !== "closed" && panel !== "types"}
          disabled={!viewsWired}
          title={viewsWired ? undefined : VIEWS_UNWIRED_REASON}
          data-testid="calendar-views-toggle"
          onClick={togglePanel}
        >
          Saved views
        </button>
        <button
          type="button"
          className="calendar-views-toggle"
          aria-expanded={panel === "types"}
          aria-pressed={panel === "types"}
          data-testid="calendar-types-toggle"
          onClick={() => setPanel(panel === "types" ? "closed" : "types")}
        >
          Event types
        </button>
        {/* The writable-calendar hand path (Task 12, review C1): reachable
            whenever no writable local calendar exists, independent of the
            event count — importing first must never strand event creation.
            Hidden once a writable calendar exists; disabled with a reason
            while the seam is unwired. The empty state keeps its own copy of
            the same affordance (calendar-new-calendar) for first-run
            discoverability. */}
        {!calendars.some(
          (calendar) => calendar.kind === "local" && !calendar.read_only,
        ) && (
          <button
            type="button"
            className="calendar-views-toggle"
            data-testid="calendar-new-calendar-toolbar"
            disabled={!onCreateCalendar}
            title={onCreateCalendar ? undefined : SEAM_REASON}
            onClick={() => onCreateCalendar?.()}
          >
            New calendar
          </button>
        )}
        {/* Persistent import action (review fix 7): reachable with events
            on the calendar, not only through the empty state. */}
        <button
          type="button"
          className="calendar-views-toggle"
          data-testid="calendar-import-toggle"
          disabled={!onImport}
          title={onImport ? undefined : SEAM_REASON}
          onClick={() => onImport?.()}
        >
          Import
        </button>
      </div>
      {seamsUnwired && (
        <p className="calendar-seam muted" data-testid="calendar-seam-hint">
          {SEAM_REASON}
        </p>
      )}
      {importOnlyUnwired && (
        <p className="calendar-seam muted" data-testid="calendar-seam-hint">
          Calendar import arrives with the ICS import update
        </p>
      )}
      {(typesError || typesNotice) && panel !== "types" && (
        <p className="notice error" data-testid="calendar-types-hint">
          <span>{typesNotice ?? typesError}</span>
          <button
            type="button"
            data-testid="calendar-types-retry"
            onClick={() => refreshTypes()}
          >
            Retry
          </button>
        </p>
      )}
      {events.length > 0 && filteredEvents.length === 0 && (
        <p
          className="calendar-filter-empty muted"
          data-testid="calendar-filter-empty"
        >
          No events match this view's filters.
        </p>
      )}
      {viewsWired && panel !== "closed" && panel !== "types" && (
        <section className="calendar-viewpanel" data-testid="view-panel">
          {notice ? (
            <div
              className="notice error"
              role="alert"
              data-testid="calendar-views-error"
            >
              <span>{notice.message}</span>
              {notice.kind === "list" && (
                <button
                  type="button"
                  disabled={viewBusy}
                  // A list failure DURING a recovery must retry the whole
                  // recovery for the same target (fix 6), never just the
                  // supporting list fetch that would leave a stale gate.
                  onClick={() =>
                    notice.recovery
                      ? void reloadStoredViews(notice.recovery.targetId)
                      : fetchViews()
                  }
                  data-testid="calendar-views-retry"
                >
                  Retry
                </button>
              )}
              {notice.kind === "conflict" && (
                <>
                  <button
                    type="button"
                    disabled={viewBusy}
                    onClick={() => void reloadStoredViews(notice.targetId)}
                    data-testid="calendar-views-reload"
                  >
                    Reload view (discards edits)
                  </button>
                  <button
                    type="button"
                    disabled={viewBusy}
                    onClick={() => setNotice(null)}
                    data-testid="calendar-views-keep"
                  >
                    Keep editing
                  </button>
                </>
              )}
              {notice.kind === "removed" && (
                <button
                  type="button"
                  disabled={viewBusy}
                  onClick={() => void reloadStoredViews(notice.targetId)}
                  data-testid="calendar-views-reload"
                >
                  Reload saved views
                </button>
              )}
              {notice.kind === "mutation" && (
                <button
                  type="button"
                  disabled={viewBusy}
                  onClick={() => setNotice(null)}
                  data-testid="calendar-views-keep"
                >
                  Dismiss
                </button>
              )}
            </div>
          ) : null}
          {panel === "builder" ? (
            draft ? (
              <ViewBuilder
                draft={draft}
                onDraftChange={onDraftChange!}
                calendars={calendars}
                eventTypes={typeRows}
                eventTypesError={typesError}
                views={views}
                activeView={active}
                dirty={dirty}
                busy={viewBusy}
                onApply={applyView}
                onSaveNew={saveAsView}
                onSaveExisting={saveExisting}
                onDelete={deleteView}
                onOpenHistory={openHistory}
                onResetToApplied={() => active && onApplyView?.(active)}
                onClearActive={() => onActiveChange?.(null)}
              />
            ) : (
              <p className="muted">Preparing the view draft…</p>
            )
          ) : active ? (
            <VersionHistory
              view={active}
              versions={versions}
              busy={viewBusy}
              error={historyError}
              onRestore={restoreVersion}
              onRetry={openHistory}
              onClose={() => setPanel("builder")}
            />
          ) : (
            <p className="muted">
              Save or apply a view to browse its version history.
            </p>
          )}
        </section>
      )}
      {panel === "types" && (
        <section className="calendar-viewpanel" data-testid="type-panel">
          <EventTypeManager
            eventTypes={typeRows}
            busy={typesBusy}
            error={typesNotice ?? typesError ?? undefined}
            onCreate={(input) => createType(input)}
            onDelete={(row) => removeType(row)}
            onRetry={() => refreshTypes()}
          />
        </section>
      )}
      {deadline && deadlineTask && (
        /* Keyed by task identity: switching deadline rows remounts the
           editor on the new task — the draft, its shape and any open
           confirmation belong to the task the panel was opened for, never
           to the selection that follows (Task 10 fix round 1). */
        <DeadlineBadge
          key={deadlineTask.id}
          task={deadlineTask}
          busy={deadlineBusy}
          error={deadlineError}
          onClose={() => {
            setDeadline(null);
            setFreshTask(null);
            setDeadlineError("");
          }}
          onSave={(due) => void saveDeadlineDue(due)}
          onDelete={() => void clearDeadline()}
        />
      )}
      {events.length === 0 ? (
        <div className="calendar-empty">
          <strong>Nothing on the calendar yet</strong>
          <span>
            Import a feed to follow, or create the first event on this
            workspace.
          </span>
          <div className="calendar-empty-actions">
            <button
              type="button"
              disabled={!onImport}
              title={onImport ? undefined : SEAM_REASON}
              onClick={() => onImport?.()}
            >
              Import a calendar
            </button>
            <button
              type="button"
              disabled={!onCreateEvent}
              title={onCreateEvent ? undefined : SEAM_REASON}
              onClick={() => createDayDraft(anchor)}
            >
              Create an event
            </button>
            {/* A fresh workspace has only read-only calendars; the writable
                hand path (Task 12 fix round 1) is a UI affordance, not a
                setup script. Hidden once a writable calendar exists, and
                disabled with a reason while the seam is unwired. */}
            {!calendars.some(
              (calendar) => calendar.kind === "local" && !calendar.read_only,
            ) && (
              <button
                type="button"
                data-testid="calendar-new-calendar"
                disabled={!onCreateCalendar}
                title={onCreateCalendar ? undefined : SEAM_REASON}
                onClick={() => onCreateCalendar?.()}
              >
                New calendar
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {layout === "month" && (
            <MonthView
              anchor={anchor}
              occurrences={occurrences}
              now={now}
              selectEnabled={selectEnabled}
              createEnabled={createEnabled}
              colorOf={colorOf}
              onOpenDay={openDay}
              onCellCreate={(day) => createDayDraft(day)}
              onSelectEvent={selectEvent}
            />
          )}
          {layout === "week" && (
            <WeekView
              start={range.start}
              occurrences={occurrences}
              hours={hours}
              now={now}
              selectEnabled={selectEnabled}
              createEnabled={createEnabled}
              colorOf={colorOf}
              onOpenDay={openDay}
              onSlotCreate={(day, hour) => createDayDraft(day, hour)}
              onSelectEvent={selectEvent}
            />
          )}
          {layout === "day" && (
            <DayView
              day={startOfDay(anchor)}
              occurrences={occurrences}
              hours={hours}
              now={now}
              selectEnabled={selectEnabled}
              createEnabled={createEnabled}
              colorOf={colorOf}
              onOpenDay={openDay}
              onSlotCreate={(day, hour) => createDayDraft(day, hour)}
              onSelectEvent={selectEvent}
            />
          )}
          {layout === "agenda" && (
            <AgendaView
              range={range}
              occurrences={occurrences}
              tasks={tasks}
              calendarOf={calendarOf}
              typeOf={typeOf}
              selectEnabled={selectEnabled}
              onSelectEvent={selectEvent}
            />
          )}
        </>
      )}
    </div>
  );
}

/* ------------------------------- helpers -------------------------------- */

/**
 * The saved-view filters mirror the server's own list semantics exactly
 * (`shared` q match over title/description/location; calendar/type by id;
 * linkedOnly by the task/note links), so applying a view renders what a
 * server-filtered list would return.
 */
function matchesFilters(
  event: Event,
  filters: {
    calendarIds: string[];
    types: string[];
    search: string;
    linkedOnly: boolean;
  },
): boolean {
  if (
    filters.calendarIds.length &&
    !filters.calendarIds.includes(event.calendar_id)
  )
    return false;
  if (filters.types.length && !filters.types.includes(event.type)) return false;
  if (filters.linkedOnly && !event.task_id && !event.note_path) return false;
  const q = filters.search.trim().toLowerCase();
  if (
    q &&
    !(
      event.title.toLowerCase().includes(q) ||
      event.description.toLowerCase().includes(q) ||
      event.location.toLowerCase().includes(q)
    )
  )
    return false;
  return true;
}

function errorMessage(error: unknown, fallback: string): string {
  return (error as Error).message || fallback;
}

const LAYOUT_LABELS: Record<CalendarLayout, string> = {
  month: "Month",
  week: "Week",
  day: "Day",
  agenda: "Agenda",
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function titleFor(layout: CalendarLayout, anchor: Date): string {
  if (layout === "month")
    return `${MONTHS[anchor.getMonth()]} ${anchor.getFullYear()}`;
  if (layout === "day") return dayKey(anchor);
  if (layout === "week") {
    const start = startOfWeek(anchor);
    const end = addDays(start, 6);
    return `${dayKey(start)} – ${dayKey(end)}`;
  }
  return "Next 30 days";
}
