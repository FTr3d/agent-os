import { randomUUID } from "node:crypto";
import type { View, ViewVersion } from "../../shared/types.js";
import {
  DEFAULT_VIEW_CONFIG,
  makeViewRules,
  type Raise,
} from "../../shared/calendar/view-rules.js";
import { ApiError, Store } from "../core/store.js";
import type { Calendars } from "./calendar.js";
import { withLock } from "../workspace/locks.js";

const raise: Raise = (status, message, code) => {
  throw new ApiError(status, message, code);
};
const R = makeViewRules(raise);
const stamp = () => new Date().toISOString();

/**
 * Distinguishes an absent `views`/`view-versions` file from stored JSON
 * `null` (fix N1): `Store.json` returns the fallback both when the file is
 * missing and — by parse — when it holds `null`, so the sentinel makes a
 * stored `null` a corruption case instead of an empty store.
 */
const ABSENT_VIEWS_STATE = Symbol("agent-os.views.state-absent");

/**
 * One persistent unit: the saved views and every version snapshot they own.
 * The store keeps them in a single JSON document, so a mutation lands as one
 * atomic file replacement — a failed write can leave the previous round of
 * rows and snapshots in place, but never a live revision whose snapshot is
 * missing (review fix 1: two per-file writes were not a transaction).
 */
type ViewPersistence = {
  views: View[];
  versions: ViewVersion[];
};

/**
 * Saved views (calendar plan Task 4) with their append-only version store.
 *
 * Immutability: a snapshot row is written exactly once — on create (v1) and
 * on every update (next version), inside the same persisted document as the
 * live row. Nothing rewrites, drops or edits a single snapshot; only
 * removing a whole view removes its snapshots with it, in the same write. A
 * restore is not a special route: the client updates the view with an older
 * snapshot's values, which appends the next version carrying them.
 *
 * Deleted-calendar filtering: a stored `config.calendars` that names a
 * calendar that no longer exists is pruned on read — against the live
 * calendar store — so an applied view keeps showing the remaining calendars
 * instead of filtering the whole board away. Snapshots stay verbatim, so
 * history records exactly what was saved and the next save records the
 * prune. Writes prune too, which keeps the stored row's calendar ids a
 * subset of the calendars that exist at save time.
 */
export class Views {
  constructor(
    private store: Store,
    private calendars: Calendars,
  ) {}

  async list(): Promise<View[]> {
    const [state, calendars] = await Promise.all([
      this.readState(),
      this.calendars.list(),
    ]);
    const ids = new Set(calendars.map((calendar) => calendar.id));
    return state.views.map((row) => Views.prune(row, ids));
  }

  async require(id: string): Promise<View> {
    const row = (await this.readState()).views.find((entry) => entry.id === id);
    if (!row) throw new ApiError(404, "View not found");
    return row;
  }

  async create(body: Record<string, unknown>): Promise<View> {
    return withLock(this.store.root, () => this.createLocked(body));
  }
  private async createLocked(body: Record<string, unknown>): Promise<View> {
    const now = stamp();
    const calendars = await this.calendars.list();
    const ids = new Set(calendars.map((calendar) => calendar.id));
    const state = await this.readState();
    const view: View = {
      id: randomUUID(),
      // Surface and version are the store's decisions, never the request's.
      surface: "Kanban",
      name: R.requiredText(body.name, "name"),
      layout: R.defaultLayout(body.layout),
      config: Views.pruneConfig(
        R.config(body.config, DEFAULT_VIEW_CONFIG),
        ids,
      ),
      version: 1,
      created_at: now,
      updated_at: now,
    };
    // Row and v1 snapshot commit together or not at all.
    await this.writeState({
      views: [...state.views, view],
      versions: [...state.versions, Views.snapshotOf(view, now)],
    });
    return view;
  }

  /**
   * Revision-checked patch (the gate field is `version`). Each provided
   * field replaces the stored one; the merged row becomes the next version
   * snapshot, committed in the same document as the row. Same-value writes
   * append too: an explicit save is a save.
   */
  async update(id: string, body: Record<string, unknown>): Promise<View> {
    // The version check and the publishing write are one sequence: a
    // concurrent save of the same view must answer 409, not overwrite.
    return withLock(this.store.root, () => this.updateLocked(id, body));
  }
  private async updateLocked(
    id: string,
    body: Record<string, unknown>,
  ): Promise<View> {
    const view = await this.require(id);
    if (view.version !== body.version)
      throw new ApiError(
        409,
        "View changed. Reload before retrying.",
        "view-changed",
      );
    const now = stamp();
    const calendars = await this.calendars.list();
    const ids = new Set(calendars.map((calendar) => calendar.id));
    const next: View = {
      ...view,
      name:
        body.name === undefined ? view.name : R.requiredText(body.name, "name"),
      layout: body.layout === undefined ? view.layout : R.layout(body.layout),
      config: Views.pruneConfig(R.config(body.config, view.config), ids),
      version: view.version + 1,
      updated_at: now,
    };
    await this.writeState({
      views: (await this.rows()).map((entry) =>
        entry.id === id ? next : entry,
      ),
      versions: [...(await this.snapshots()), Views.snapshotOf(next, now)],
    });
    return next;
  }

  async remove(id: string, expected: unknown): Promise<{ id: string }> {
    return withLock(this.store.root, () => this.removeLocked(id, expected));
  }
  private async removeLocked(
    id: string,
    expected: unknown,
  ): Promise<{ id: string }> {
    const view = await this.require(id);
    if (view.version !== expected)
      throw new ApiError(
        409,
        "View changed. Reload before retrying.",
        "view-changed",
      );
    const state = await this.readState();
    // Cascade in the same atomic write, mirroring calendar deletion: a
    // view's snapshots are meaningless without their view, and a new view
    // may reuse the version numbering from 1. Removing a single version is
    // never possible, so history can never be orphaned by a failed delete.
    await this.writeState({
      views: state.views.filter((entry) => entry.id !== id),
      versions: state.versions.filter((snapshot) => snapshot.view_id !== id),
    });
    return { id };
  }

  async versions(id: string): Promise<ViewVersion[]> {
    await this.require(id);
    return (await this.snapshots())
      .filter((snapshot) => snapshot.view_id === id)
      .sort((a, b) => a.version - b.version);
  }

  private rows(): Promise<View[]> {
    return this.readState().then((state) => state.views);
  }

  private snapshots(): Promise<ViewVersion[]> {
    return this.readState().then((state) => state.versions);
  }

  /**
   * Reads views + snapshots as one unit. Three stored layouts are honoured:
   * an absent file (fresh store), the current single document behind
   * `views`, and the first Task 4 commit's pair of `views` +
   * `view-versions` files, which is adopted read-only — the next write
   * persists the combined document, so no deployment loses snapshots it
   * already recorded. Any other parsed top-level value — a primitive, a
   * stored `null`, or a combined document whose arrays are malformed — is
   * state corruption and fails closed (fix N1): list and every mutation
   * refuse before any byte changes, so a damaged file can never be
   * normalized into an apparently healthy empty store and overwritten.
   */
  private async readState(): Promise<ViewPersistence> {
    const raw = await this.store.json<unknown>("views", ABSENT_VIEWS_STATE);
    if (raw === ABSENT_VIEWS_STATE) return this.readLegacyPair(undefined);
    if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
      const doc = raw as Partial<ViewPersistence>;
      if (
        !Array.isArray(doc.views) ||
        !Array.isArray(doc.versions) ||
        doc.views.some((row) => !row || typeof row !== "object") ||
        doc.versions.some(
          (snapshot) => !snapshot || typeof snapshot !== "object",
        )
      )
        throw Views.corrupted();
      return { views: doc.views, versions: doc.versions };
    }
    // `views` holding the row array itself is the legacy layout; a stored
    // `null` or any other primitive is corruption and must fail closed.
    if (Array.isArray(raw)) return this.readLegacyPair(raw);
    throw Views.corrupted();
  }

  /**
   * The legacy pair reader: `viewsRaw` is the stored `views` value (an array
   * when the file exists in the first Task 4 layout, undefined when there
   * is no `views` file); `view-versions` is optional and must be an array
   * when present. Every element must be an object.
   */
  private async readLegacyPair(viewsRaw: unknown): Promise<ViewPersistence> {
    let versionsRaw: unknown;
    try {
      versionsRaw = await this.store.json<unknown>(
        "view-versions",
        ABSENT_VIEWS_STATE,
      );
    } catch (error) {
      // A malformed `view-versions` file is corruption of the same unit.
      if ((error as ApiError).code === "state-corrupted")
        throw Views.corrupted();
      throw error;
    }
    const rows = viewsRaw === undefined ? [] : viewsRaw;
    const snapshots = versionsRaw === ABSENT_VIEWS_STATE ? [] : versionsRaw;
    if (
      !Array.isArray(rows) ||
      !Array.isArray(snapshots) ||
      rows.some((row) => !row || typeof row !== "object") ||
      snapshots.some((snapshot) => !snapshot || typeof snapshot !== "object")
    )
      throw Views.corrupted();
    return { views: rows, versions: snapshots as ViewVersion[] };
  }

  private static corrupted(): ApiError {
    return new ApiError(
      500,
      "Stored state views is corrupted",
      "state-corrupted",
    );
  }

  /** One atomic replacement carries the rows and their snapshots. */
  private writeState(next: ViewPersistence): Promise<void> {
    return this.store.putJson("views", next);
  }

  private static snapshotOf(view: View, at: string): ViewVersion {
    return {
      view_id: view.id,
      version: view.version,
      name: view.name,
      layout: view.layout,
      config: view.config,
      created_at: at,
    };
  }

  private static pruneConfig(
    config: View["config"],
    ids: Set<string>,
  ): View["config"] {
    if (!config.calendars.some((id) => !ids.has(id))) return config;
    return {
      ...config,
      calendars: config.calendars.filter((id) => ids.has(id)),
    };
  }

  private static prune(view: View, ids: Set<string>): View {
    if (!view.config.calendars.some((id) => !ids.has(id))) return view;
    return { ...view, config: Views.pruneConfig(view.config, ids) };
  }
}
