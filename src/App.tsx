import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { MotionConfig } from "motion/react";
import { ChevronRight } from "lucide-react";
import type { AuthStatus, Note } from "../shared/types";
import { api, ApiError, isDemo } from "./client/api";
import { ShellStrip, type Surface } from "./components/shell/ShellStrip";
import { ShellPanel, PANEL_TRANSITION_MS } from "./components/shell/ShellPanel";
import { ShortcutSheet } from "./components/shell/ShortcutSheet";
import { installKeyboard } from "./app/keyboard";
import { XWorkspace } from "./components/workspace/XWorkspace";
import { TaskBoard } from "./components/kanban/TaskBoard";
import { Chat, type ChatStatePatch } from "./components/chat/Chat";
import { Login } from "./components/shell/Login";
import { registerPermissionsUtility } from "./components/settings/Permissions";
import { registerProposalsUtility } from "./components/settings/Proposals";
import { registerShellUtility } from "./app/navigation";
import ProvidersPanel, {
  clearOpenAiPlanFlag,
  readOpenAiPlanFlag,
} from "./components/settings/Providers";
import RoutesPanel from "./components/settings/RoutesScreen";
import ImportPanel from "./components/settings/Import";
import { registerRecoverySettingsUtility } from "./components/settings/RecoverySettings";
import {
  registerRepositoryUtility,
  type RepositoryDestination,
} from "./components/settings/RepositoryDialog";
import { ConfirmDialog } from "./components/ui/confirm-dialog";
import {
  SurfaceTransition,
  usePrefersReducedMotion,
} from "./components/ui/surface-transition";
import { WorkspaceMenu } from "./components/ui/workspace-menu";
import { UtilityDialog } from "./components/ui/utility-dialog";
import {
  CommandPalette,
  installPaletteShortcuts,
  type PaletteItem,
  type PaletteMode,
} from "./components/shell/CommandPalette";
import {
  isSafeNotePath,
  normalizeLocation,
  readLocation,
  registerPageStripHost,
  registerShellCommand,
  useShellUtilities,
  writeLocation,
  type ShellUtility,
  type WorkspaceLocation,
  PANEL_WIDE_MIN_PX,
  readPanelPreference,
  writePanelPreference,
  SURFACES,
} from "./app/navigation";
import {
  decodeStoredTabs,
  encodeStoredTabs,
  initialTabState,
  tabReducer,
  type PageRef,
  type TabAction,
  type TabState,
} from "./components/tabs/tabState";

/** Markdown workspace paths are note pages; anything else is a file document. */
const NOTE_PATH = /\.(md|markdown)$/i;

/** The surface a tab state projects: its active page, or Notes when tabless. */
function surfaceOfTabState(state: TabState): Surface {
  const tab = state.tabs.find((candidate) => candidate.id === state.activeId);
  return tab && tab.ref.kind === "surface" ? tab.ref.surface : "Notes";
}

/** The page a tab state has focused, or null when no page is open. */
function activePageOf(state: TabState): PageRef | null {
  return (
    state.tabs.find((candidate) => candidate.id === state.activeId)?.ref ?? null
  );
}

/* ------------------------------------------------------------------------- *
 * Tab persistence (task 6 of the 2026-12-11 tab-navigation plan). The open
 * page set is stored as references under a versioned, per-workspace key —
 * `agent-os-tabs:v1:<workspaceId>` — through the same storage path the shell
 * already uses for workspace state (localStorage, always best-effort).
 *
 * Two rules shape everything below. First, failure is an empty boot: an
 * unreadable, older or partly malformed payload (or a workspace identity
 * that never resolves) boots the workspace with no tabs rather than
 * throwing or half-restoring. Second, stored note references are checked
 * against the workspace: resolve once, retry once, then drop the tab with
 * a console note — a renamed or deleted page must never block boot.
 * ----------------------------------------------------------------------- */

const TABS_STORAGE_PREFIX = "agent-os-tabs:";
const TABS_STORAGE_SCHEMA = "v1";

function tabsStorageKey(workspaceId: string): string {
  return `${TABS_STORAGE_PREFIX}${TABS_STORAGE_SCHEMA}:${workspaceId}`;
}

/** Stored set for the workspace, or null when nothing valid is stored. */
function readStoredTabs(
  workspaceId: string,
): { tabs: PageRef[]; activeId: string | null } | null {
  try {
    const raw = window.localStorage.getItem(tabsStorageKey(workspaceId));
    if (raw === null) return null;
    return decodeStoredTabs(JSON.parse(raw));
  } catch {
    // Unreadable payload: the set boots empty, never throws.
    return null;
  }
}

function writeStoredTabs(workspaceId: string, state: TabState): void {
  try {
    window.localStorage.setItem(
      tabsStorageKey(workspaceId),
      JSON.stringify(encodeStoredTabs(state)),
    );
  } catch {
    /* Private mode or quota: the session works without storage. */
  }
}

/** Light canonical existence check for a stored note reference. */
async function noteRefResolves(path: string): Promise<boolean> {
  try {
    await api.noteMetadata(path);
    return true;
  } catch {
    return false;
  }
}

const copy: Record<
  Exclude<Surface, "Notes">,
  { eyebrow: string; title: string; subtitle: string }
> = {
  Kanban: {
    eyebrow: "INTENTION → OUTCOME",
    title: "Kanban",
    subtitle: "Prepare the work, move it deliberately, leave an outcome.",
  },
  Chat: {
    eyebrow: "CONVERSATIONS WITH YOUR AGENTS",
    title: "Chat",
    subtitle: "Ask, review what ran, keep every transcript yours.",
  },
};

function currentLocation(): WorkspaceLocation {
  return readLocation(new URL(window.location.href));
}

function sameLocation(a: WorkspaceLocation, b: WorkspaceLocation): boolean {
  return (
    a.surface === b.surface &&
    a.workspaceId === b.workspaceId &&
    a.path === b.path &&
    a.entityId === b.entityId &&
    a.sessionId === b.sessionId &&
    a.view === b.view
  );
}

/** Palette "New note": create a fresh untitled note (never overwrite). */
async function createUntitledNote(): Promise<Note> {
  for (let n = 1; n <= 50; n++) {
    const path = n === 1 ? "Untitled.md" : `Untitled-${n}.md`;
    try {
      return await api.create(path);
    } catch (error) {
      // create refuses to overwrite, so only a name conflict retries.
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
    }
  }
  throw new Error("Could not create an untitled note.");
}

/**
 * Palette "Toggle preview": the Notes toolbar's Edit/Preview segmented
 * control is the stable note-mode contract (tests already drive it by role
 * and name), so the command activates it in place. No-op when no note is
 * open. Exported for the command regression tests.
 */
export function toggleNotesPreview(): void {
  const group = document.querySelector(
    '[role="group"][aria-label="Note mode"]',
  );
  if (!group) return;
  const buttons = Array.from(group.querySelectorAll("button"));
  const preview = buttons.find(
    (button) => button.textContent?.trim() === "Preview",
  );
  const edit = buttons.find((button) => button.textContent?.trim() === "Edit");
  if (!preview || !edit) return;
  (preview.getAttribute("aria-pressed") === "true" ? edit : preview).click();
}

export default function App() {
  const [location, setLocation] = useState<WorkspaceLocation>(currentLocation),
    [notesMounted, setNotesMounted] = useState(
      () => currentLocation().surface === "Notes",
    ),
    [light, setLight] = useState(() => {
      try {
        return localStorage.getItem("agent-os-theme") === "light";
      } catch {
        return false;
      }
    }),
    [noteRequest, setNoteRequest] = useState<string | null>(() => {
      const initial = currentLocation();
      return initial.surface === "Notes" ? (initial.path ?? null) : null;
    }),
    [auth, setAuth] = useState<AuthStatus | null>(null),
    [sessionEpoch, setSessionEpoch] = useState(0),
    [openUtilityId, setOpenUtilityId] = useState<string | null>(null),
    [utilityReturnFocus, setUtilityReturnFocus] = useState<HTMLElement | null>(
      null,
    ),
    [noteReveal, setNoteReveal] = useState<string | null>(null),
    [shellError, setShellError] = useState(""),
    [palette, setPalette] = useState<PaletteMode | null>(null),
    [sheetOpen, setSheetOpen] = useState(false),
    [explorerOpen, setExplorerOpen] = useState(() => {
      try {
        return localStorage.getItem("agent-os-explorer") !== "closed";
      } catch {
        return true;
      }
    });
  /* The open page set (the universal strip). App owns it: every opener —
     rail rows, wikilinks, palette commands, deep links and the strip icons
     themselves — resolves to a tab here, and the active tab is the only
     notion of where the user is: the URL and the visible content follow the
     active tab. The notes workspace keeps the page machinery; App passes the
     state down and projects it. */
  const [tabState, dispatchTab] = useReducer(
    tabReducer,
    undefined,
    initialTabState,
  );
  const activeTab = tabState.tabs.find((tab) => tab.id === tabState.activeId);
  // Which page the shell shows. A note tab, a session tab or no tab at all
  // shows Notes (the empty state until an opener lands a page); a surface
  // page shows that surface. This is the projection of the tab, not a
  // separate "current surface" the strip can switch behind it.
  const surface: Surface =
    activeTab && activeTab.ref.kind === "surface"
      ? activeTab.ref.surface
      : "Notes";
  const utilities = useShellUtilities();

  /* Panel collapse + peek. Pinned state is per surface and mirrored to
     localStorage; peek is a transient <1100px overlay that never writes. */
  const [wide, setWide] = useState(() =>
    typeof window === "undefined"
      ? true
      : window.matchMedia(`(min-width: ${PANEL_WIDE_MIN_PX}px)`).matches,
  );
  const [panelOpenBySurface, setPanelOpenBySurface] = useState<
    Record<Surface, boolean>
  >(() => {
    const wideNow =
      typeof window === "undefined"
        ? true
        : window.matchMedia(`(min-width: ${PANEL_WIDE_MIN_PX}px)`).matches;
    const initial = {} as Record<Surface, boolean>;
    for (const key of SURFACES)
      initial[key] = readPanelPreference(key) ?? wideNow;
    return initial;
  });
  const [panelPeeking, setPanelPeeking] = useState(false);

  const locationRef = useRef(location);
  locationRef.current = location;
  const surfaceMemory = useRef<Partial<Record<Surface, WorkspaceLocation>>>({});
  const surfaceEpochs = useRef<Record<Surface, number>>({
    Notes: 0,
    Kanban: 0,
    Chat: 0,
  });
  const authResolved = auth !== null;
  const canMount = authResolved && (!auth?.required || !!auth.authenticated);
  const loginOpen = authResolved && !!auth?.required && !auth.authenticated;
  const loginRef = useRef<HTMLDivElement>(null);
  const activeUtility =
    utilities.find((utility) => utility.id === openUtilityId) ?? null;

  useEffect(() => {
    if (openUtilityId && !activeUtility) setOpenUtilityId(null);
  }, [openUtilityId, activeUtility]);
  useEffect(() => {
    if (canMount) return;
    setOpenUtilityId(null);
    setUtilityReturnFocus(null);
  }, [canMount]);
  // T8: an OAuth callback lands back on the app with a result flag. Open the
  // Providers panel so the person sees where their sign-in ended, and clean
  // the URL; the panel turns the flag into a plain sentence. Fires after a
  // required login too, since the session cookie (SameSite=Strict) does not
  // ride the redirect back from OpenAI.
  useEffect(() => {
    if (!canMount) return;
    if (!readOpenAiPlanFlag()) return;
    setOpenUtilityId("providers");
    clearOpenAiPlanFlag();
  }, [canMount]);
  useEffect(() => {
    if (!loginOpen) return;
    const focusLogin = () => {
      loginRef.current?.querySelector<HTMLElement>("input")?.focus();
    };
    // Radix restores focus while unmounting modal layers. Reassert the login
    // target after that cleanup so focus cannot land in the inert shell.
    const first = window.setTimeout(focusLogin, 0);
    const second = window.setTimeout(focusLogin, 60);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(second);
    };
  }, [loginOpen]);
  useEffect(() => {
    if (canMount && surface === "Notes") setNotesMounted(true);
  }, [canMount, surface]);
  // The explorer is shell furniture: the tree mounts with the session so
  // every surface shows the same files, not just after visiting Notes.
  useEffect(() => {
    if (canMount) setNotesMounted(true);
  }, [canMount]);

  // The shell publishes the page-strip host slot once the content actually
  // mounts. A callback ref (not an effect) keeps the registration true to the
  // element's real lifetime: the auth-gated boot render has an early return,
  // so a mount effect would capture null and never re-run.
  const publishPageStripHost = useCallback((el: HTMLDivElement | null) => {
    registerPageStripHost(el);
  }, []);

  useEffect(() => {
    api
      .authStatus()
      .then(setAuth)
      .catch(() =>
        setAuth({ required: false, authenticated: false, user: null }),
      );
  }, []);

  /* Restore the stored tab set after auth resolves (task 6). The set is
     scoped to the canonical workspace — notes tabs are workspace-relative
     paths under it — so the key needs the workspace id first. Each stored
     note reference resolves once against the workspace, retries once, and
     only then is dropped (with a console note); surface and session
     references need no disk lookup. The restore merges into whatever boot
     navigation (a deep link) already opened, then the stored active page
     takes the focus. Nothing here can throw: an unreadable payload, an
     unknown workspace id, or a failed resolution all end in the same empty
     or reduced set. */
  const [tabsPersistReady, setTabsPersistReady] = useState(false);
  const tabsWorkspaceIdRef = useRef<string | null>(null);
  const tabsRestoreRanRef = useRef(false);
  useEffect(() => {
    if (!canMount || tabsRestoreRanRef.current) return;
    tabsRestoreRanRef.current = true;
    let cancelled = false;
    void (async () => {
      let workspaceId: string | null = null;
      try {
        workspaceId = (await api.workspace()).id;
      } catch {
        console.warn(
          "[tabs] workspace identity did not resolve; the tab set boots empty this session",
        );
      }
      if (cancelled) return;
      let stored: { tabs: PageRef[]; activeId: string | null } | null = null;
      if (workspaceId !== null) stored = readStoredTabs(workspaceId);
      const kept: PageRef[] = [];
      for (const ref of stored?.tabs ?? []) {
        if (ref.kind !== "note") {
          kept.push(ref);
          continue;
        }
        if (await noteRefResolves(ref.path)) {
          kept.push(ref);
          continue;
        }
        if (await noteRefResolves(ref.path)) {
          kept.push(ref);
          continue;
        }
        console.warn(
          `[tabs] dropped unresolvable page "${ref.path}" after one retry`,
        );
      }
      if (cancelled) return;
      if (workspaceId !== null) tabsWorkspaceIdRef.current = workspaceId;
      // From here the reducer's truth is the page truth: every later change
      // — open, close, reorder, closing the last tab's empty set — persists.
      setTabsPersistReady(true);
      dispatchTab({
        type: "restore",
        refs: kept,
        activeId: stored?.activeId ?? null,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [canMount]);
  // Write-back runs only once the restore pass has read storage: the boot's
  // transient empty state can never clobber the stored set. It persists on
  // every change after that, including the empty set (closing the last tab
  // stores exactly that).
  useEffect(() => {
    if (!tabsPersistReady) return;
    const workspaceId = tabsWorkspaceIdRef.current;
    // Without the workspace identity there is no key to scope to: write
    // nothing rather than guess a scope.
    if (workspaceId === null) return;
    writeStoredTabs(workspaceId, tabState);
  }, [tabsPersistReady, tabState]);
  // The shell owns the Permissions utility registration. Importing the panel
  // must not publish anything; only a live App mount may expose it to the
  // sidebar and workspace menu, and unmount removes it again.
  useEffect(() => registerPermissionsUtility(), []);
  // Recovery settings owns the review the capture gate requires, so the shell
  // publishes it with the same mount/unmount lifecycle as Permissions. Closing
  // on auth loss and focus return are handled by the shared utility dialog.
  useEffect(() => registerRecoverySettingsUtility(), []);
  // Approvals re-hosts the proposal review the four-surface cleanup deleted,
  // together with the agent write tiers that decide what reaches it.
  useEffect(() => registerProposalsUtility(), []);
  // Same lifecycle for the repository utility. The destination callback reads
  // the latest navigation state through a ref so registration stays stable
  // while a ready clone still routes to its actual workspace and folder.
  // The agent-wiring screens (T7) register here with the same lifecycle:
  // Providers (credentials), Routes (route table) and Import (Hermes config).
  useEffect(() => {
    const unregisterProviders = registerShellUtility({
      id: "providers",
      label: "Providers",
      description:
        "Add, rotate and revoke provider credentials; cached model lists.",
      status: "available",
      render: (close) => <ProvidersPanel onClose={close} />,
    });
    const unregisterRoutes = registerShellUtility({
      id: "routes",
      label: "Routes",
      description: "The route table: models, credentials and fallback order.",
      status: "available",
      render: (close) => <RoutesPanel onClose={close} />,
    });
    const unregisterImport = registerShellUtility({
      id: "import",
      label: "Import Hermes config",
      description:
        "Preview a Hermes config.yaml as a diff and apply the ticked items.",
      status: "available",
      render: (close) => <ImportPanel onClose={close} />,
    });
    return () => {
      unregisterProviders();
      unregisterRoutes();
      unregisterImport();
    };
  }, []);
  const browseRepositoryRef = useRef<
    ((destination: RepositoryDestination) => void) | null
  >(null);
  // Palette commands read the latest navigation through refs so their
  // registration stays stable across renders.
  const openNoteRef = useRef(openNote);
  openNoteRef.current = openNote;
  const canMountRef = useRef(canMount);
  canMountRef.current = canMount;
  browseRepositoryRef.current = (destination: RepositoryDestination) => {
    const target = normalizeLocation({
      surface: "Notes",
      workspaceId: destination.workspaceId,
      path: destination.path,
    });
    applyLocation(target, false, { reveal: true });
    // "." is the workspace root, which is not a legal note path in the URL
    // normalizer; still reveal the root listing the host job actually published.
    if (destination.path === ".") setNoteReveal(".");
  };
  useEffect(
    () =>
      registerRepositoryUtility({
        onBrowseDestination: (destination: RepositoryDestination) =>
          browseRepositoryRef.current?.(destination),
      }),
    [],
  );
  // The palette consumes commands registered in the navigation.ts command
  // slot. The Notes actions route through the same openNote request state the
  // note deep links use; unmount removes every registration.
  useEffect(() => {
    const commands = [
      registerShellCommand({
        id: "notes.open-daily",
        title: "Open daily note",
        hint: "Notes",
        run: async () => {
          const note = await api.daily();
          openNoteRef.current(note.path);
        },
      }),
      registerShellCommand({
        id: "notes.new",
        title: "New note",
        hint: "Notes",
        run: async () => {
          const note = await createUntitledNote();
          openNoteRef.current(note.path);
        },
      }),
      registerShellCommand({
        id: "notes.toggle-preview",
        title: "Toggle preview",
        hint: "Notes",
        run: () => toggleNotesPreview(),
      }),
      // Import/export is the only place Obsidian and this app meet. The
      // transfer engine already refuses rather than overwrites; this is the
      // smallest reachable trigger — a path prompt, then the result. A folder
      // picker belongs with multi-workspace, which is deferred.
      registerShellCommand({
        id: "workspaces.import",
        title: "Import a folder into this workspace",
        hint: "Workspace",
        run: async () => {
          const path = window.prompt(
            "Absolute path of the folder to import into this workspace:",
          );
          if (!path) return;
          const [target] = await api.workspaces();
          const result = await api.importWorkspace(target.id, path.trim());
          const first = result.written.find((p) => p.endsWith(".md"));
          if (first) openNoteRef.current(first);
        },
      }),
    ];
    return () => {
      for (const unregister of commands) unregister();
    };
  }, []);
  // App-wide palette shortcuts: Ctrl/Cmd+K opens commands, Ctrl/Cmd+O opens
  // the note quick switcher. The gate is evaluated before preventDefault so
  // the login gate never swallows the browser's own key handling.
  useEffect(
    () =>
      installPaletteShortcuts(
        (next) => setPalette(next),
        () => canMountRef.current,
      ),
    [],
  );
  // The keyboard registry (g-chords, j/k, ?, Esc) reads the latest handlers
  // through a ref at invocation time: installing the initial object itself
  // would freeze the first render's navigate and leave later navigations
  // dead. ⌘B stays App-owned here; the registry ignores modifier chords, so
  // it never fights the palette's ⌘K/⌘O.
  const keyboardHandlers = useRef({
    navigate: (surface: Surface) => launchPage(surface),
    openSheet: () => setSheetOpen((current) => !current),
    closeSheet: () => setSheetOpen(false),
  });
  keyboardHandlers.current = {
    navigate: launchPage,
    openSheet: () => setSheetOpen((current) => !current),
    closeSheet: () => setSheetOpen(false),
  };
  useEffect(
    () =>
      installKeyboard({
        navigate: (surface) => keyboardHandlers.current.navigate(surface),
        openSheet: () => keyboardHandlers.current.openSheet(),
        closeSheet: () => keyboardHandlers.current.closeSheet(),
      }),
    [],
  );
  useEffect(() => {
    const expired = () => {
      setAuth({ required: true, authenticated: false, user: null });
      setPalette(null);
      setNotesMounted(false);
    };
    window.addEventListener("agent-os-auth-required", expired);
    return () => window.removeEventListener("agent-os-auth-required", expired);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = light ? "light" : "dark";
    try {
      localStorage.setItem("agent-os-theme", light ? "light" : "dark");
    } catch {
      /* Theme still works without storage. */
    }
  }, [light]);
  useEffect(() => {
    const onPopState = () => {
      const next = currentLocation();
      const previous = locationRef.current;
      if (next.surface !== previous.surface) {
        surfaceMemory.current[previous.surface] = previous;
        surfaceEpochs.current[next.surface] += 1;
      }
      locationRef.current = next;
      setLocation(next);
      if (next.surface === "Notes") {
        setNotesMounted(true);
        setNoteRequest(next.path ?? null);
        setNoteReveal(null);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  /* The URL is the active tab's address. Every location change — a boot deep
     link, Back/Forward, openNote from another surface — resolves to a page
     reference and focuses or opens its tab, so `?surface=Notes&path=…` (and
     Kanban/Chat links) land on the same tab the opener made instead of a
     second one. Payload syncs (the Kanban task selection, session ids) never
     change surface/path, so they cannot re-run this.

     A bare Notes URL addresses no note. If the notes-home tab is open it is
     refocused (Back into the list page relands on its tab); if Back/Forward
     just arrived while a surface page's tab was active, the notes home takes
     over the way surface navigation always did — open, when no home tab
     exists yet. A tabless workspace (boot, after closing the last tab) owns
     no page and stays untouched. Non-Markdown paths are machinery documents
     (files), not modeled pages, and get no tab. */
  const locationKey = `${location.surface}\u0000${location.path ?? ""}`;
  const tabStateRef = useRef(tabState);
  tabStateRef.current = tabState;
  /* The leave guard. Notes stays mounted behind other surfaces, so the only
   * way a draft is lost is a page departure inside the window before the
   * debounce writes it. Every tab action is replayed through the reducer
   * first: if it would take the active page off the open note — a surface
   * switch, the Notes home tab, or closing the last note tab — while the
   * editor holds unsaved text, the action waits for one confirmation and then
   * runs unchanged. One funnel, so the guard fires once per departure no
   * matter which affordance (strip icon, g-chord, palette, tab close) started
   * it. Note-to-note tab switches are not guarded: the workspace flushes the
   * leaving draft before it reads the next page. */
  const [notesDirty, setNotesDirty] = useState(false);
  const notesDirtyRef = useRef(false);
  notesDirtyRef.current = notesDirty;
  /** The workspace's save-before-leave hook (registered on mount). */
  const notesLeaveFlushRef = useRef<(() => Promise<void>) | null>(null);
  const [pendingTabAction, setPendingTabAction] = useState<TabAction | null>(
    null,
  );
  const guardedDispatchTab = useCallback((action: TabAction) => {
    const current = tabStateRef.current;
    if (!notesDirtyRef.current || surfaceOfTabState(current) !== "Notes") {
      dispatchTab(action);
      return;
    }
    const next = tabReducer(current, action);
    const currentPage = activePageOf(current);
    const nextPage = activePageOf(next);
    const leavesSurface = surfaceOfTabState(next) !== "Notes";
    // Closing the last note tab (or activating the Notes home) keeps the
    // surface, but detaches the document — the page is what is leaving.
    const detachesPage =
      currentPage?.kind === "note" &&
      (nextPage === null || nextPage.kind !== "note");
    if (leavesSurface || detachesPage) {
      setPendingTabAction(action);
      return;
    }
    dispatchTab(action);
  }, []);
  useEffect(() => {
    const state = tabStateRef.current;
    if (location.surface === "Notes" && !location.path) {
      const home = state.tabs.find(
        (tab) => tab.ref.kind === "surface" && tab.ref.surface === "Notes",
      );
      const activeForeign =
        state.activeId !== null &&
        state.tabs.some(
          (tab) =>
            tab.id === state.activeId &&
            tab.ref.kind === "surface" &&
            tab.ref.surface !== "Notes",
        );
      if (home || activeForeign) {
        dispatchTab({
          type: "openOrFocus",
          ref: { kind: "surface", surface: "Notes" },
        });
      }
      return;
    }
    if (
      location.surface === "Notes" &&
      !(
        location.path &&
        isSafeNotePath(location.path) &&
        NOTE_PATH.test(location.path)
      )
    ) {
      // A file deep link (a workspace document, not a note): the machinery
      // handles it without a tab until the model grows a file-page kind.
      return;
    }
    const ref: PageRef =
      location.surface === "Notes"
        ? { kind: "note", path: location.path ?? "" }
        : { kind: "surface", surface: location.surface };
    dispatchTab({ type: "openOrFocus", ref });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationKey]);

  /* The active tab decides what is visible, and for surface pages the URL
     must follow it too — the tab model is the only navigation. Note pages
     sync their own URL through the workspace (openPath), so only surface
     pages need this projection. The notes home never borrows a note path
     from the URL or the memory; the other surface pages restore their last
     selection, exactly the memory the old navigate() used. */
  const projectedTabRef = useRef(activeTab);
  projectedTabRef.current = activeTab;
  const projectedTabId = activeTab?.id ?? "none";
  useEffect(() => {
    const tab = projectedTabRef.current;
    const current = locationRef.current;
    let target: WorkspaceLocation | null = null;
    if (tab && tab.ref.kind === "surface") {
      if (tab.ref.surface === "Notes") {
        target = current.workspaceId
          ? { surface: "Notes", workspaceId: current.workspaceId }
          : { surface: "Notes" };
      } else if (current.surface !== tab.ref.surface) {
        target = surfaceMemory.current[tab.ref.surface] ?? {
          surface: tab.ref.surface,
          workspaceId: current.workspaceId,
        };
      }
    } else if (
      tab &&
      tab.ref.kind === "session" &&
      current.surface !== "Notes"
    ) {
      target = current.workspaceId
        ? { surface: "Notes", workspaceId: current.workspaceId }
        : { surface: "Notes" };
    }
    if (!target) return;
    const normalized = normalizeLocation(target);
    if (sameLocation(normalized, current)) return;
    applyLocation(normalized);
  }, [projectedTabId]);

  function applyLocation(
    next: WorkspaceLocation,
    replace = false,
    options?: { reveal?: boolean },
  ) {
    const normalized = normalizeLocation(next);
    const previous = locationRef.current;
    if (normalized.surface !== previous.surface) {
      surfaceMemory.current[previous.surface] = previous;
      surfaceEpochs.current[normalized.surface] += 1;
    }
    locationRef.current = normalized;
    setLocation(normalized);
    writeLocation(normalized, replace);
    if (normalized.surface === "Notes") {
      setNotesMounted(true);
      if (options?.reveal) {
        // A repository destination is a folder to reveal, not a file to read.
        // Do not send it through the note/file open path.
        setNoteRequest(null);
        setNoteReveal(normalized.path ?? null);
      } else {
        setNoteRequest(normalized.path ?? null);
        setNoteReveal(null);
      }
    }
  }

  function requestLocation(next: WorkspaceLocation) {
    const normalized = normalizeLocation(next);
    const current = locationRef.current;
    if (sameLocation(normalized, current)) return;
    applyLocation(normalized);
  }

  const panelOpen = panelOpenBySurface[surface] ?? true;
  const reducedMotion = usePrefersReducedMotion();
  const peekingRef = useRef(panelPeeking);
  peekingRef.current = panelPeeking;
  const wideRef = useRef(wide);
  wideRef.current = wide;
  const peekTimers = useRef<{ enter?: number; leave?: number }>({});
  const explicitPanelChoicesRef = useRef<Partial<
    Record<Surface, boolean>
  > | null>(null);
  if (explicitPanelChoicesRef.current === null) {
    const seeded: Partial<Record<Surface, boolean>> = {};
    for (const key of SURFACES) {
      const stored = readPanelPreference(key);
      if (stored !== null) seeded[key] = stored;
    }
    explicitPanelChoicesRef.current = seeded;
  }

  function schedulePeek() {
    if (wideRef.current) return;
    window.clearTimeout(peekTimers.current.leave);
    if (peekingRef.current) return;
    peekTimers.current.enter = window.setTimeout(() => {
      if (!wideRef.current) setPanelPeeking(true);
    }, 200);
  }
  function schedulePeekHide() {
    window.clearTimeout(peekTimers.current.enter);
    peekTimers.current.leave = window.setTimeout(() => {
      setPanelPeeking(false);
    }, 300);
  }
  function cancelPeekHide() {
    window.clearTimeout(peekTimers.current.leave);
  }
  function hidePeekNow() {
    window.clearTimeout(peekTimers.current.enter);
    window.clearTimeout(peekTimers.current.leave);
    setPanelPeeking(false);
  }
  function togglePanel() {
    const next = !panelOpenBySurface[surface];
    if (explicitPanelChoicesRef.current) {
      explicitPanelChoicesRef.current[surface] = next;
    }
    setPanelOpenBySurface((current) => ({ ...current, [surface]: next }));
    writePanelPreference(surface, next);
  }
  useEffect(() => {
    if (wide) setPanelPeeking(false);
  }, [wide]);
  useEffect(() => {
    const media = window.matchMedia(`(min-width: ${PANEL_WIDE_MIN_PX}px)`);
    const update = () => setWide(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  useEffect(() => {
    setPanelOpenBySurface((current) => {
      const next = { ...current };
      let changed = false;
      for (const key of SURFACES) {
        if (
          explicitPanelChoicesRef.current?.[key] === undefined &&
          next[key] !== wide
        ) {
          next[key] = wide;
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [wide]);
  useEffect(() => {
    if (panelOpen) hidePeekNow();
  }, [panelOpen]);
  useEffect(
    () => () => {
      window.clearTimeout(peekTimers.current.enter);
      window.clearTimeout(peekTimers.current.leave);
    },
    [],
  );
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey
      ) {
        if (event.key.toLowerCase() === "b") {
          event.preventDefault();
          togglePanel();
          return;
        }
      }
      if (event.key === "Escape" && peekingRef.current) hidePeekNow();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  /**
   * The strip icons (and the g-chords) LAUNCH a page: open-or-focus its
   * surface home as a tab. The strip never switches a hidden "current
   * surface" — the active tab is the only notion of where you are — so
   * pressing the same icon twice focuses the tab it already made, and the
   * content area follows the active tab's page.
   */
  function launchPage(next: Surface) {
    guardedDispatchTab({
      type: "openOrFocus",
      ref: { kind: "surface", surface: next },
    });
  }
  function openNote(path: string) {
    // Note links from a surface target the canonical Markdown
    // workspace. They must not inherit a foreign repository-browse workspace
    // that happens to be selected in the URL.
    requestLocation({
      surface: "Notes",
      path,
    });
  }
  /**
   * Owned surfaces publish selection/filter state through the shared URL so
   * Back/Forward and deep links can restore it. These replace the current
   * entry instead of growing history on every interaction. Patches merge
   * against the live ref so rapid query/selection publishes cannot clobber
   * one another.
   */
  function syncSurfaceState(
    source: Surface,
    patch: Partial<WorkspaceLocation>,
    activation: number,
  ) {
    const current = locationRef.current;
    // A mutation callback belongs to one surface activation. Late responses
    // from an unmounted/ replaced surface must not edit the live URL or the
    // new activation's selection.
    if (current.surface !== source) return;
    if (surfaceEpochs.current[source] !== activation) return;
    const next = normalizeLocation({ ...current, ...patch });
    if (sameLocation(next, current)) return;
    locationRef.current = next;
    surfaceMemory.current[next.surface] = next;
    setLocation(next);
    writeLocation(next, true);
  }
  async function signOut() {
    try {
      setAuth(await api.logout());
      setNotesMounted(false);
    } catch (error) {
      setShellError((error as Error).message);
    }
  }
  function handleAuth(status: AuthStatus) {
    setAuth(status);
    if (status.authenticated) setSessionEpoch((current) => current + 1);
  }
  function openUtility(utility: ShellUtility, returnFocus?: HTMLElement) {
    if (!canMount) return;
    setUtilityReturnFocus(
      returnFocus ??
        (document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null),
    );
    setOpenUtilityId(utility.id);
  }
  function closeUtility() {
    setOpenUtilityId(null);
  }
  function toggleExplorer() {
    setExplorerOpen((current) => {
      const next = !current;
      try {
        localStorage.setItem("agent-os-explorer", next ? "open" : "closed");
      } catch {
        /* The toggle still works without storage. */
      }
      return next;
    });
  }
  function requestSignOut() {
    void signOut();
  }

  function handlePalettePick(item: PaletteItem) {
    setPalette(null);
    if (item.kind === "note") {
      // Same request-state flow the note deep links use.
      openNote(item.path);
      return;
    }
    void Promise.resolve()
      .then(() => item.command.run())
      .catch((error) => setShellError((error as Error).message));
  }

  // Capture the activation when the callback is created. A callback retained
  // by an old mount must not read the current epoch when it finally fires.
  const kanbanActivation = surfaceEpochs.current.Kanban;
  const chatActivation = surfaceEpochs.current.Chat;

  if (!authResolved) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="shell-boot" role="status">
          Checking session…
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={"app-shell" + (panelOpen ? "" : " panel-collapsed")}
        data-explorer={explorerOpen ? "open" : "closed"}
        inert={loginOpen ? true : undefined}
      >
        <ShellStrip
          active={surface}
          onNavigate={launchPage}
          menu={
            <WorkspaceMenu
              light={light}
              toggleTheme={() => setLight((current) => !current)}
              authRequired={auth?.required ?? false}
              authenticated={auth?.authenticated ?? false}
              onSignOut={requestSignOut}
              onOpenUtility={openUtility}
              available={canMount}
              utilities={utilities}
              triggerLabel="Utilities"
              triggerClassName="strip-item menu-trigger"
            />
          }
        />
        <ShellPanel
          open={panelOpen}
          peeking={panelPeeking}
          onToggle={togglePanel}
          onPeekEnter={cancelPeekHide}
          onPeekLeave={schedulePeekHide}
        />
        {!panelOpen && !panelPeeking && !wide && (
          <div
            className="panel-peek-edge"
            aria-hidden="true"
            onMouseEnter={schedulePeek}
            onMouseLeave={schedulePeekHide}
          />
        )}
        {!panelOpen && (
          <button
            type="button"
            className="panel-expand"
            aria-label="Show panel"
            title="Show panel"
            aria-expanded={panelOpen}
            aria-controls="shell-panel"
            onClick={togglePanel}
          >
            <ChevronRight aria-hidden="true" />
          </button>
        )}
        <main data-surface={surface}>
          {shellError && (
            <div className="notice error shell-alert" role="alert">
              {shellError}
            </div>
          )}
          <div className="content">
            <div className="page-strip-host" ref={publishPageStripHost} />
            <div className="surface-stack">
              {!canMount && (
                <div className="surface-loading" role="status">
                  {authResolved
                    ? "Sign in to load this workspace."
                    : "Checking session…"}
                </div>
              )}
              {notesMounted && canMount && (
                <section
                  className="surface-panel"
                  aria-label="Notes workspace"
                  hidden={surface !== "Notes"}
                  inert={surface !== "Notes" ? true : undefined}
                >
                  <XWorkspace
                    requestedPath={noteRequest}
                    active={surface === "Notes"}
                    tabState={tabState}
                    dispatchTab={guardedDispatchTab}
                    reportDirty={setNotesDirty}
                    registerLeaveFlush={(flush) => {
                      notesLeaveFlushRef.current = flush;
                    }}
                    onTogglePanel={togglePanel}
                    selectedWorkspaceId={location.workspaceId}
                    revealPath={noteReveal}
                    onOpened={() => {
                      setNoteRequest(null);
                      setNoteReveal(null);
                    }}
                  />
                </section>
              )}
              {canMount && surface === "Kanban" && (
                <section
                  className="surface-panel"
                  aria-label="Kanban workspace"
                >
                  <TaskBoard
                    key={`kanban-${sessionEpoch}`}
                    view={location.view ?? "board"}
                    initialTaskId={location.entityId}
                    onSelectionChange={(entityId) =>
                      syncSurfaceState("Kanban", { entityId }, kanbanActivation)
                    }
                    onViewChange={(view) =>
                      syncSurfaceState("Kanban", { view }, kanbanActivation)
                    }
                  />
                </section>
              )}
              {canMount && surface === "Chat" && (
                <section className="surface-panel" aria-label="Chat workspace">
                  <Chat
                    key={`chat-${sessionEpoch}`}
                    initialSessionId={location.sessionId}
                    onStateChange={(patch: ChatStatePatch) =>
                      syncSurfaceState("Chat", patch, chatActivation)
                    }
                    openNote={openNote}
                  />
                </section>
              )}
            </div>
          </div>
        </main>
      </div>
      {loginOpen && (
        <div
          className="login-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Sign in"
          ref={loginRef}
        >
          <Login onSuccess={handleAuth} />
        </div>
      )}
      <UtilityDialog
        utility={canMount ? activeUtility : null}
        onClose={closeUtility}
        returnFocusTo={utilityReturnFocus}
        restoreFocus={canMount}
      />
      {/* One confirmation per departure: the guarded tab action is replayed
          unchanged once the user decides, so the navigation itself is never
          queued twice. */}
      <ConfirmDialog
        open={pendingTabAction !== null}
        title="Leave Notes with unsaved changes?"
        description="Your pending edit will be written to disk before Notes closes. The draft stays in this tab until the write lands."
        confirmLabel="Leave Notes"
        cancelLabel="Stay"
        onCancel={() => setPendingTabAction(null)}
        onConfirm={() => {
          const action = pendingTabAction;
          setPendingTabAction(null);
          if (!action) return;
          const flush = notesLeaveFlushRef.current;
          void (async () => {
            try {
              await flush?.();
            } finally {
              // Replay the unchanged action through the raw reducer: the
              // confirmation already happened, so the guard must not reopen
              // its own dialog.
              dispatchTab(action);
            }
          })();
        }}
      />
      <ShortcutSheet open={sheetOpen} onOpenChange={setSheetOpen} />
      <CommandPalette
        open={palette !== null && canMount}
        mode={palette ?? "commands"}
        onClose={() => setPalette(null)}
        onPick={handlePalettePick}
      />
    </MotionConfig>
  );
}
