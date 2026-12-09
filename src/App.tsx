import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { MotionConfig } from "motion/react";
import { ChevronRight } from "lucide-react";
import type { AuthStatus, Note, Task } from "../shared/types";
import { api, ApiError, isDemo } from "./api";
import { DraftStore } from "./drafts";
import { ShellStrip, type Surface } from "./components/ShellStrip";
import { ShellPanel, PANEL_TRANSITION_MS } from "./components/ShellPanel";
import { ShortcutSheet } from "./components/ShortcutSheet";
import { installKeyboard } from "./keyboard";
import { XWorkspace } from "./components/XWorkspace";
import { Review, type ReviewStatePatch } from "./components/Review";
import { TaskBoard } from "./components/TaskBoard";
import { Projects } from "./components/Projects";
import { Today } from "./components/Today";
import { Work } from "./components/Work";
import { Agents, type AgentsStatePatch } from "./components/Agents";
import { Chat, type ChatStatePatch } from "./components/Chat";
import { Login } from "./components/Login";
import { registerPermissionsUtility } from "./components/Permissions";
import { registerRecoverySettingsUtility } from "./components/RecoverySettings";
import {
  registerRepositoryUtility,
  type RepositoryDestination,
} from "./components/RepositoryDialog";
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
} from "./components/CommandPalette";
import {
  normalizeLocation,
  readLocation,
  registerShellCommand,
  useShellUtilities,
  writeLocation,
  type ShellUtility,
  type WorkspaceLocation,
  PANEL_WIDE_MIN_PX, readPanelPreference, writePanelPreference, SURFACES,
} from "./navigation";

const copy: Record<
  Exclude<Surface, "Notes">,
  { eyebrow: string; title: string; subtitle: string }
> = {
  Today: {
    eyebrow: "MAKE SPACE FOR WHAT MATTERS",
    title: "A little clarity. Then, forward.",
    subtitle: "One place to choose the next useful thing.",
  },
  Review: {
    eyebrow: "RECORDED SESSIONS → REVIEWED NOTES",
    title: "Review",
    subtitle: "What your agents did, extracted and waiting for your decision.",
  },
  Projects: {
    eyebrow: "OUTCOMES, NOT ISOLATED TASKS",
    title: "Projects",
    subtitle: "Link the work that already exists to the result it serves.",
  },
  Kanban: {
    eyebrow: "INTENTION → OUTCOME",
    title: "Kanban",
    subtitle: "Prepare the work, move it deliberately, leave an outcome.",
  },
  Work: {
    eyebrow: "FOCUSED EXECUTION",
    title: "Work",
    subtitle: "Carry a prepared task into a bounded workspace.",
  },
  Chat: {
    eyebrow: "CONVERSATIONS WITH YOUR AGENTS",
    title: "Chat",
    subtitle: "Ask, review what ran, keep every transcript yours.",
  },
  Agents: {
    eyebrow: "WHO WORKS, AND HOW",
    title: "Agents",
    subtitle: "Drivers, models, prompts and tools in one place.",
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
    a.agentId === b.agentId &&
    a.filter === b.filter &&
    a.source === b.source &&
    a.query === b.query &&
    a.archived === b.archived &&
    a.origin === b.origin &&
    a.originId === b.originId &&
    a.originFilter === b.originFilter &&
    a.originQuery === b.originQuery &&
    a.originArchived === b.originArchived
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
    [dirty, setDirty] = useState(false),
    [selectedTask, setSelectedTask] = useState<Task | null>(null),
    [noteRequest, setNoteRequest] = useState<string | null>(() => {
      const initial = currentLocation();
      return initial.surface === "Notes" ? (initial.path ?? null) : null;
    }),
    [auth, setAuth] = useState<AuthStatus | null>(null),
    [sessionEpoch, setSessionEpoch] = useState(0),
    [pendingLocation, setPendingLocation] = useState<WorkspaceLocation | null>(
      null,
    ),
    [pendingSignOut, setPendingSignOut] = useState(false),
    [dialogReturnFocus, setDialogReturnFocus] = useState<HTMLElement | null>(
      null,
    ),
    [openUtilityId, setOpenUtilityId] = useState<string | null>(null),
    [utilityReturnFocus, setUtilityReturnFocus] = useState<HTMLElement | null>(
      null,
    ),
    [noteReveal, setNoteReveal] = useState<string | null>(null),
    [pendingReveal, setPendingReveal] = useState<string | null>(null),
    [confirmRestoreFocus, setConfirmRestoreFocus] = useState(true),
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
  const surface = location.surface;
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
    for (const key of SURFACES) initial[key] = readPanelPreference(key) ?? wideNow;
    return initial;
  });
  const [panelPeeking, setPanelPeeking] = useState(false);

  const locationRef = useRef(location);
  locationRef.current = location;
  const surfaceMemory = useRef<Partial<Record<Surface, WorkspaceLocation>>>({});
  const surfaceEpochs = useRef<Record<Surface, number>>({
    Today: 0,
    Notes: 0,
    Review: 0,
    Projects: 0,
    Kanban: 0,
    Work: 0,
    Chat: 0,
    Agents: 0,
  });
  const unsavedDrafts = useSyncExternalStore(
    DraftStore.subscribe,
    DraftStore.hasUnsaved,
    () => false,
  );
  const authResolved = auth !== null;
  const canMount = authResolved && (!auth?.required || !!auth.authenticated);
  const loginOpen = authResolved && !!auth?.required && !auth.authenticated;
  const dirtyRef = useRef(false);
  const loginRef = useRef<HTMLDivElement>(null);
  const anyDirty = dirty || unsavedDrafts;
  const activeUtility =
    utilities.find((utility) => utility.id === openUtilityId) ?? null;

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  useEffect(() => {
    if (openUtilityId && !activeUtility) setOpenUtilityId(null);
  }, [openUtilityId, activeUtility]);
  useEffect(() => {
    if (canMount) return;
    setOpenUtilityId(null);
    setUtilityReturnFocus(null);
    setConfirmRestoreFocus(false);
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

  useEffect(() => {
    api
      .authStatus()
      .then(setAuth)
      .catch(() =>
        setAuth({ required: false, authenticated: false, user: null }),
      );
  }, []);
  // The shell owns the Permissions utility registration. Importing the panel
  // must not publish anything; only a live App mount may expose it to the
  // sidebar and workspace menu, and unmount removes it again.
  useEffect(() => registerPermissionsUtility(), []);
  // Recovery settings owns the review the capture gate requires, so the shell
  // publishes it with the same mount/unmount lifecycle as Permissions. Closing
  // on auth loss and focus return are handled by the shared utility dialog.
  useEffect(() => registerRecoverySettingsUtility(), []);
  // Same lifecycle for the repository utility. The destination callback reads
  // the latest navigation state through a ref so registration stays stable
  // while a ready clone still routes to its actual workspace and folder.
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
    if (dirty || unsavedDrafts) {
      setDialogReturnFocus(
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null,
      );
      setConfirmRestoreFocus(true);
      setPendingReveal(destination.path);
      setPendingLocation(target);
      return;
    }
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
  // Today/Projects deep links use; unmount removes every registration.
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
    navigate: (surface: Surface) => navigate(surface),
    openSheet: () => setSheetOpen((current) => !current),
    closeSheet: () => setSheetOpen(false),
  });
  keyboardHandlers.current = {
    navigate,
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
      setPendingLocation(null);
      setPendingReveal(null);
      setPendingSignOut(false);
      setConfirmRestoreFocus(false);
      setAuth({ required: true, authenticated: false, user: null });
      setPalette(null);
      if (!dirtyRef.current) {
        setNotesMounted(false);
        setSelectedTask(null);
      }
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
    const guard = (e: BeforeUnloadEvent) => {
      if (anyDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [anyDirty]);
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
      } else if (next.surface === "Work" && !next.entityId) {
        setSelectedTask(null);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  useEffect(() => {
    if (!canMount || surface !== "Work" || !location.entityId) return;
    if (selectedTask?.id === location.entityId) return;
    let live = true;
    api
      .tasks()
      .then((tasks) => {
        if (!live) return;
        const found = tasks.find((task) => task.id === location.entityId);
        if (found) {
          setShellError("");
          setSelectedTask(found);
          return;
        }
        setShellError("That task is no longer available.");
        const next = { ...location };
        delete next.entityId;
        setLocation(next);
        writeLocation(next, true);
      })
      .catch((error) => {
        if (live) setShellError((error as Error).message);
      });
    return () => {
      live = false;
    };
  }, [canMount, surface, location, selectedTask?.id]);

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
    if (
      dirty &&
      current.surface === "Notes" &&
      normalized.surface !== "Notes"
    ) {
      setDialogReturnFocus(
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null,
      );
      setConfirmRestoreFocus(true);
      setPendingReveal(null);
      setPendingLocation(normalized);
      return;
    }
    applyLocation(normalized);
  }


  const panelOpen = panelOpenBySurface[surface] ?? true;
  const reducedMotion = usePrefersReducedMotion();
  const peekingRef = useRef(panelPeeking);
  peekingRef.current = panelPeeking;
  const wideRef = useRef(wide);
  wideRef.current = wide;
  const peekTimers = useRef<{ enter?: number; leave?: number }>({});
  const explicitPanelChoicesRef = useRef<Partial<Record<Surface, boolean>> | null>(
    null,
  );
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
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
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

  function navigate(next: Surface) {
    if (next === surface) return;
    const remembered = surfaceMemory.current[next];
    requestLocation(
      remembered ?? {
        surface: next,
        workspaceId: locationRef.current.workspaceId,
      },
    );
  }
  function openWork(task: Task) {
    setSelectedTask(task);
    const current = locationRef.current;
    const origin =
      current.surface === "Projects" ||
      current.surface === "Kanban" ||
      current.surface === "Today"
        ? current.surface
        : (current.origin ?? undefined);
    requestLocation({
      surface: "Work",
      workspaceId: current.workspaceId,
      entityId: task.id,
      ...(origin ? { origin } : {}),
      ...(origin === "Projects" && current.entityId
        ? { originId: current.entityId }
        : origin === "Kanban"
          ? { originId: current.entityId ?? task.id }
          : {}),
      ...(origin === "Projects"
        ? {
            ...(current.filter ? { originFilter: current.filter } : {}),
            ...(current.query ? { originQuery: current.query } : {}),
            ...(current.archived ? { originArchived: true } : {}),
          }
        : {}),
    });
  }
  function openNote(path: string) {
    // Note links from Review/Projects/Today target the canonical Markdown
    // workspace. They must not inherit a foreign repository-browse workspace
    // that happens to be selected in the URL.
    requestLocation({
      surface: "Notes",
      path,
    });
  }
  /** "New session" on an agent card opens Chat on the newly created session. */
  function openChatSession(sessionId: string) {
    requestLocation({
      surface: "Chat",
      workspaceId: locationRef.current.workspaceId,
      sessionId,
    });
  }
  function updateSelectedTask(task: Task) {
    const current = locationRef.current;
    // A background response may outlive the surface that started it; only a
    // still-active Work surface may publish selection/navigation.
    if (current.surface !== "Work") return;
    setSelectedTask(task);
    if (current.entityId !== task.id) {
      const next = { ...current, entityId: task.id };
      locationRef.current = next;
      surfaceMemory.current.Work = next;
      setLocation(next);
      writeLocation(next, true);
    }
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
    setPendingSignOut(false);
    setConfirmRestoreFocus(false);
    try {
      setAuth(await api.logout());
      if (!dirtyRef.current) {
        setNotesMounted(false);
        setSelectedTask(null);
      }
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
    if (dirty) {
      setDialogReturnFocus(
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null,
      );
      setConfirmRestoreFocus(true);
      setPendingSignOut(true);
      return;
    }
    void signOut();
  }

  function handlePalettePick(item: PaletteItem) {
    setPalette(null);
    if (item.kind === "note") {
      // Same request-state flow Today/Projects use to deep-link into Notes.
      openNote(item.path);
      return;
    }
    void Promise.resolve()
      .then(() => item.command.run())
      .catch((error) => setShellError((error as Error).message));
  }

  // Capture the activation when the callback is created. A callback retained
  // by an old mount must not read the current epoch when it finally fires.
  const projectsActivation = surfaceEpochs.current.Projects;
  const kanbanActivation = surfaceEpochs.current.Kanban;
  const reviewActivation = surfaceEpochs.current.Review;
  const chatActivation = surfaceEpochs.current.Chat;
  const agentsActivation = surfaceEpochs.current.Agents;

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
          onNavigate={navigate}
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
          {isDemo && (
            <div className="notice demo-banner" role="note">
              <strong>DEMO — sample data only.</strong> Changes stay in this
              browser, not your filesystem or real X. No sync, backup,
              credentials or agent connection. Do not enter private data.
            </div>
          )}
          {shellError && (
            <div className="notice error shell-alert" role="alert">
              {shellError}
            </div>
          )}
          <div className="content">
              <div className="surface-stack">
              {!canMount && !(notesMounted && dirty) && (
                <div className="surface-loading" role="status">
                  {authResolved
                    ? "Sign in to load this workspace."
                    : "Checking session…"}
                </div>
              )}
              {canMount && surface === "Today" && (
                <section className="surface-panel" aria-label="Today workspace">
                  <Today
                    key={`today-${sessionEpoch}`}
                    navigate={navigate}
                    openWork={openWork}
                    openNote={openNote}
                  />
                </section>
              )}
              {notesMounted && (canMount || dirty) && (
                <section
                  className="surface-panel"
                  aria-label="Notes workspace"
                  hidden={surface !== "Notes"}
                  inert={surface !== "Notes" ? true : undefined}
                >
                  <XWorkspace
                    reportDirty={setDirty}
                    requestedPath={noteRequest}
                    active={surface === "Notes"}
                    selectedWorkspaceId={location.workspaceId}
                    revealPath={noteReveal}
                    onOpened={() => {
                      setNoteRequest(null);
                      setNoteReveal(null);
                    }}
                  />
                </section>
              )}
              {canMount && surface === "Review" && (
                <section
                  className="surface-panel"
                  aria-label="Review workspace"
                >
                  <Review
                    key={`review-${sessionEpoch}`}
                    openNote={openNote}
                    initialProposalId={location.entityId}
                    initialFilter={location.filter}
                    initialSource={location.source}
                    onStateChange={(patch: ReviewStatePatch) =>
                      syncSurfaceState("Review", patch, reviewActivation)
                    }
                  />
                </section>
              )}
              {canMount && surface === "Projects" && (
                <section
                  className="surface-panel"
                  aria-label="Projects workspace"
                >
                  <Projects
                    key={`projects-${sessionEpoch}`}
                    openWork={openWork}
                    openNote={openNote}
                    initialProjectId={location.entityId}
                    initialFilter={location.filter}
                    initialQuery={location.query}
                    initialArchived={location.archived}
                    onStateChange={(patch) =>
                      syncSurfaceState("Projects", patch, projectsActivation)
                    }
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
                    openWork={openWork}
                    initialTaskId={location.entityId}
                    onSelectionChange={(entityId) =>
                      syncSurfaceState("Kanban", { entityId }, kanbanActivation)
                    }
                  />
                </section>
              )}
              {canMount && surface === "Work" && (
                <section className="surface-panel" aria-label="Work workspace">
                  <Work
                    key={`work-${sessionEpoch}`}
                    initialTask={selectedTask}
                    onTaskChange={updateSelectedTask}
                    origin={location.origin}
                    originId={location.originId}
                    originFilter={location.originFilter}
                    originQuery={location.originQuery}
                    originArchived={location.originArchived}
                    workspaceId={location.workspaceId}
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
              {canMount && surface === "Agents" && (
                <section
                  className="surface-panel"
                  aria-label="Agents workspace"
                >
                  <Agents
                    key={`agents-${sessionEpoch}`}
                    initialAgentId={location.agentId}
                    onStateChange={(patch: AgentsStatePatch) =>
                      syncSurfaceState("Agents", patch, agentsActivation)
                    }
                    onOpenChatSession={openChatSession}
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
      <ConfirmDialog
        open={!!pendingLocation}
        returnFocusTo={dialogReturnFocus}
        restoreFocus={confirmRestoreFocus}
        title="Leave Notes with unsaved changes?"
        description="Your draft stays in this tab while it remains open. Reloading, closing the tab or signing out will discard it unless you save."
        confirmLabel="Leave Notes"
        cancelLabel="Stay"
        onCancel={() => {
          setPendingLocation(null);
          setPendingReveal(null);
        }}
        onConfirm={() => {
          const next = pendingLocation;
          const revealPath = pendingReveal;
          setPendingLocation(null);
          setPendingReveal(null);
          if (next) {
            applyLocation(next, false, { reveal: revealPath !== null });
            if (revealPath === ".") setNoteReveal(".");
          }
        }}
      />
      <ConfirmDialog
        open={pendingSignOut}
        returnFocusTo={dialogReturnFocus}
        restoreFocus={confirmRestoreFocus}
        title="Sign out with unsaved changes?"
        description="Your unsaved note stays in this tab while it remains open, but signing out does not save it. Save first to keep the change on disk."
        confirmLabel="Sign out anyway"
        cancelLabel="Cancel"
        destructive
        onCancel={() => setPendingSignOut(false)}
        onConfirm={() => void signOut()}
      />
      <UtilityDialog
        utility={canMount ? activeUtility : null}
        onClose={closeUtility}
        returnFocusTo={utilityReturnFocus}
        restoreFocus={canMount}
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
