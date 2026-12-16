/**
 * The demo double's saved-view operations (calendar plan Task 4). One focused
 * module over the shared rule engine in `shared/calendar/view-rules.ts`, bound to the
 * demo's own thin adapters — state read/write, the ApiError-shaped `failure`
 * raiser, id/stamp generators — exactly how `src/client/demo-calendar.ts` binds the
 * calendar rules. Every rule lives in `shared/` beside the server's copy
 * (`domain/calendar/views.ts`), so this module can only drift by skipping the shared
 * rules — never by re-declaring them. No `domain/` imports, no node imports.
 *
 * Version immutability mirrors the server: a snapshot row is written once on
 * create (v1) and on every update (next version); nothing rewrites or drops
 * an individual snapshot; removing a whole view cascades its snapshots. A
 * restore is an ordinary update whose payload is an older snapshot.
 */
import type {
  View,
  ViewConfig,
  ViewCreateRequest,
  ViewUpdateRequest,
  ViewVersion,
} from "../../shared/types";
import { makeViewRules } from "../../shared/calendar/view-rules";
import { DEFAULT_VIEW_CONFIG } from "../../shared/calendar/view-rules";

/** The slice of demo state these operations see (older files may omit keys). */
export type DemoViewState = {
  views?: View[];
  viewVersions?: ViewVersion[];
  calendars?: { id: string }[];
};

export function createDemoViewSurface<S extends DemoViewState>(deps: {
  readState: () => S;
  writeState: (state: S) => void;
  fail: (status: number, message: string, code?: string) => never;
  newId: () => string;
  stamp: () => string;
}) {
  const { readState, writeState, newId, stamp } = deps;
  const R = makeViewRules((status, message, code) =>
    deps.fail(status, message, code),
  );
  /** A view config is pure JSON: a round-trip is a deep clone. */
  const cloneConfig = (config: ViewConfig): ViewConfig =>
    JSON.parse(JSON.stringify(config)) as ViewConfig;
  const cloneView = (view: View): View => ({
    ...view,
    config: cloneConfig(view.config),
  });
  const cloneVersion = (snapshot: ViewVersion): ViewVersion => ({
    ...snapshot,
    config: cloneConfig(snapshot.config),
  });
  const rows = (s: DemoViewState): View[] => s.views ?? [];
  const versionsOf = (s: DemoViewState, id: string): ViewVersion[] =>
    (s.viewVersions ?? []).filter((snapshot) => snapshot.view_id === id);
  /**
   * Deleted-calendar filtering, mirroring the server's read: a stored config
   * that names a removed calendar drops the dead id so the applied view keeps
   * showing the remaining calendars. Snapshots stay verbatim.
   */
  const liveCalendarIds = (s: DemoViewState): Set<string> =>
    new Set((s.calendars ?? []).map((calendar) => calendar.id));
  const pruneConfig = (config: ViewConfig, ids: Set<string>): ViewConfig => {
    if (!config.calendars.some((id) => !ids.has(id))) return config;
    return {
      ...config,
      calendars: config.calendars.filter((id) => ids.has(id)),
    };
  };
  const requireView = (s: DemoViewState, id: string): View => {
    const row = rows(s).find((entry) => entry.id === id);
    if (!row) deps.fail(404, "View not found");
    return row;
  };

  return {
    async listViews(): Promise<View[]> {
      const s = readState();
      const ids = liveCalendarIds(s);
      return rows(s).map((view) => {
        const clone = cloneView(view);
        return { ...clone, config: pruneConfig(clone.config, ids) };
      });
    },
    async createView(input: ViewCreateRequest): Promise<View> {
      const s = readState();
      const ids = liveCalendarIds(s);
      const now = stamp();
      const view: View = {
        id: newId(),
        // Surface and version are the store's decisions, never the request's.
        surface: "Kanban",
        name: R.requiredText(input?.name, "name"),
        layout: R.defaultLayout(input?.layout),
        config: pruneConfig(R.config(input?.config, DEFAULT_VIEW_CONFIG), ids),
        version: 1,
        created_at: now,
        updated_at: now,
      };
      s.views = [...rows(s), view];
      s.viewVersions = [
        ...(s.viewVersions ?? []),
        {
          view_id: view.id,
          version: view.version,
          name: view.name,
          layout: view.layout,
          config: view.config,
          created_at: now,
        },
      ];
      writeState(s);
      return cloneView(view);
    },
    /** Same-value writes append too: an explicit save is a save. */
    async updateView(view: View, changes: ViewUpdateRequest): Promise<View> {
      const s = readState();
      const current = requireView(s, view.id);
      if (current.version !== view.version)
        deps.fail(409, "View changed. Reload before retrying.", "view-changed");
      const ids = liveCalendarIds(s);
      const now = stamp();
      const next: View = {
        ...current,
        name:
          changes.name === undefined
            ? current.name
            : R.requiredText(changes.name, "name"),
        layout:
          changes.layout === undefined
            ? current.layout
            : R.layout(changes.layout),
        config: pruneConfig(R.config(changes.config, current.config), ids),
        version: current.version + 1,
        updated_at: now,
      };
      s.views = rows(s).map((entry) => (entry.id === view.id ? next : entry));
      s.viewVersions = [
        ...(s.viewVersions ?? []),
        {
          view_id: next.id,
          version: next.version,
          name: next.name,
          layout: next.layout,
          config: next.config,
          created_at: now,
        },
      ];
      writeState(s);
      return cloneView(next);
    },
    async deleteView(view: View): Promise<{ id: string }> {
      const s = readState();
      const current = requireView(s, view.id);
      if (current.version !== view.version)
        deps.fail(409, "View changed. Reload before retrying.", "view-changed");
      // Cascade: a view's snapshots are meaningless without their view.
      s.views = rows(s).filter((entry) => entry.id !== current.id);
      s.viewVersions = (s.viewVersions ?? []).filter(
        (snapshot) => snapshot.view_id !== current.id,
      );
      writeState(s);
      return { id: current.id };
    },
    async listViewVersions(view: View): Promise<ViewVersion[]> {
      const s = readState();
      requireView(s, view.id);
      return versionsOf(s, view.id)
        .map((snapshot) => cloneVersion(snapshot))
        .sort((a, b) => a.version - b.version);
    },
  };
}
