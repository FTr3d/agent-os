import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronRight, Settings } from "lucide-react";
import { MotionConfig } from "motion/react";
import type { AuthStatus, Task } from "../shared/types";
import { api, isDemo, ApiError } from "./api";
import { DraftStore } from "./drafts";
import { installKeyboard } from "./keyboard";
import { CommandPalette } from "./components/CommandPalette";
import {
  ShellStrip,
  type Surface,
} from "./components/ShellStrip";
import {
  ShellPanel,
  PANEL_TRANSITION_MS,
} from "./components/ShellPanel";
import { ShortcutSheet } from "./components/ShortcutSheet";
import { XWorkspace } from "./components/XWorkspace";
import { Review, type ReviewStatePatch } from "./components/Review";
import { TaskBoard } from "./components/TaskBoard";
import { Projects } from "./components/Projects";
import { Today } from "./components/Today";
import { Work } from "./components/Work";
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
  normalizeLocation,
  readLocation,
  readPanelPreference,
  PANEL_WIDE_MIN_PX,
  SURFACES,
  registerShellCommand,
  useShellUtilities,
  writeLocation,
  writePanelPreference,
  type ShellUtility,
  type WorkspaceLocation,
} from "./navigation";
import type { Note, Proposal, ProposalReview } from "../shared/types";

const copy: Record<Exclude<Surface, "Notes">, { title: string; subtitle?: string }> = {
  Today: {
    title: "Today",
    subtitle: "One place to choose the next useful thing.",
  },
  Review: {
    title: "Review",
  },
  Projects: {
    title: "Projects",
  },
  Kanban: {
    title: "Kanban",
  },
  Work: {
    title: "Work",
  },
};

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

/** Palette "New folder": a fresh untitled folder at the workspace root. */
async function createUntitledFolder(): Promise<string> {
  for (let n = 1; n <= 50; n++) {
    const path = n === 1 ? "Untitled folder" : `Untitled folder-${n}`;
    try {
      await api.folder(path);
      return path;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
    }
  }
  throw new Error("Could not create an untitled folder.");
}

/**
 * Destructive palette actions. Each one opens the shell ConfirmDialog first
 * (the same confirm-then-write flow the surfaces use); nothing is written
 * until the dialog is confirmed, and the palette itself never calls the API.
 */
type PendingPaletteAction =
  | { kind: "approve"; proposal: Proposal; review: ProposalReview }
  | { kind: "reject"; proposal: Proposal }
  | { kind: "trash"; note: Note };

function currentLocation(): WorkspaceLocation {
  return readLocation(new URL(window.location.href));
}

function sameLocation(a: WorkspaceLocation, b: WorkspaceLocation): boolean {
  return (
    a.surface === b.surface &&
    a.workspaceId === b.workspaceId &&
    a.path === b.path &&
    a.entityId === b.entityId &&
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
    [sheetOpen, setSheetOpen] = useState(false),
    [paletteOpen, setPaletteOpen] = useState(false),
    [pendingPaletteAction, setPendingPaletteAction] =
      useState<PendingPaletteAction | null>(null),
    [shellError, setShellError] = useState(""),
    /* Task 4: panel collapse + peek. `wide` mirrors the ≥1100px media query
       and provides the default (open wide, closed narrow) when a surface has
       no stored panel preference. */
    [wide, setWide] = useState(() =>
      typeof window === "undefined"
        ? true
        : window.matchMedia(`(min-width: ${PANEL_WIDE_MIN_PX}px)`).matches,
    ),
    [panelOpenBySurface, setPanelOpenBySurface] = useState<
      Record<Surface, boolean>
    >(() => {
      const wideNow =
        typeof window === "undefined"
          ? true
          : window.matchMedia(`(min-width: ${PANEL_WIDE_MIN_PX}px)`).matches;
      const initial = {} as Record<Surface, boolean>;
      for (const surface of SURFACES) {
        initial[surface] = readPanelPreference(surface) ?? wideNow;
      }
      return initial;
    }),
    [panelPeeking, setPanelPeeking] = useState(false);
  const surface = location.surface;
  const utilities = useShellUtilities();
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
  });
  const unsavedDrafts = useSyncExternalStore(
    DraftStore.subscribe,
    DraftStore.hasUnsaved,
    () => false,
  );
  const authResolved = auth !== null;
  const canMount = authResolved && (!auth?.required || !!auth.authenticated);
  const canMountRef = useRef(false);
  canMountRef.current = canMount;
  const loginOpen = authResolved && !!auth?.required && !auth.authenticated;
  const dirtyRef = useRef(false);
  const loginRef = useRef<HTMLDivElement>(null);
  const anyDirty = dirty || unsavedDrafts;
  const activeUtility =
    utilities.find((utility) => utility.id === openUtilityId) ?? null;

  /* --- Panel collapse + peek (Task 4) -----------------------------------
   * The pinned state lives per surface in `panelOpenBySurface` (mirrored to
   * localStorage). Peek is a transient <1100px overlay: hovering the strip's
   * right edge for 200ms shows it, leaving for 300ms (or Escape) hides it,
   * and it never touches the stored preference. */
  const panelOpen = panelOpenBySurface[surface] ?? true;
  const reducedMotion = usePrefersReducedMotion();
  const peekingRef = useRef(panelPeeking);
  peekingRef.current = panelPeeking;
  const wideRef = useRef(wide);
  wideRef.current = wide;
  const peekTimers = useRef<{ enter?: number; leave?: number }>({});
  // Explicit choices are tracked in memory independently of storage success:
  // in private mode the write throws, but the choice must still survive
  // breakpoint crossings for the rest of the session. Seeded once from
  // storage so a choice persisted by a previous session counts too.
  const explicitPanelChoicesRef = useRef<
    Partial<Record<Surface, boolean>> | null
  >(null);
  if (explicitPanelChoicesRef.current === null) {
    const seeded: Partial<Record<Surface, boolean>> = {};
    for (const surfaceKey of SURFACES) {
      const stored = readPanelPreference(surfaceKey);
      if (stored !== null) seeded[surfaceKey] = stored;
    }
    explicitPanelChoicesRef.current = seeded;
  }
  const explicitPanelChoices = explicitPanelChoicesRef.current;

  function schedulePeek() {
    if (wideRef.current) return; // peek exists only below the breakpoint
    window.clearTimeout(peekTimers.current.leave);
    if (peekingRef.current) return;
    window.clearTimeout(peekTimers.current.enter);
    peekTimers.current.enter = window.setTimeout(() => {
      // The breakpoint may have been crossed while the timer was armed.
      if (!wideRef.current) setPanelPeeking(true);
    }, 200);
  }
  function schedulePeekHide() {
    window.clearTimeout(peekTimers.current.enter);
    window.clearTimeout(peekTimers.current.leave);
    peekTimers.current.leave = window.setTimeout(() => setPanelPeeking(false), 300);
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
    const surfaceNow = locationRef.current.surface;
    const next = !panelOpenBySurface[surfaceNow];
    // Record the choice before (and regardless of) the storage write.
    explicitPanelChoices[surfaceNow] = next;
    writePanelPreference(surfaceNow, next);
    setPanelOpenBySurface((current) => ({ ...current, [surfaceNow]: next }));
  }

  // Track the ≥1100px breakpoint; crossing it applies the width default to
  // surfaces the user has never explicitly collapsed or expanded.
  useEffect(() => {
    const media = window.matchMedia(`(min-width: ${PANEL_WIDE_MIN_PX}px)`);
    const update = () => setWide(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  // The peek is a sub-breakpoint affordance: entering wide mode dismisses it
  // and disarms any pending enter/hide timers.
  useEffect(() => {
    if (wide) hidePeekNow();
  }, [wide]);
  useEffect(() => {
    setPanelOpenBySurface((current) => {
      let changed = false;
      const next = { ...current };
      for (const surfaceKey of SURFACES) {
        if (
          explicitPanelChoices[surfaceKey] === undefined &&
          next[surfaceKey] !== wide
        ) {
          next[surfaceKey] = wide;
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [wide]);
  // A peek never outlives a pinned panel, and unmount drops pending timers.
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
  // ⌘B / Ctrl+B toggles the panel. The shared keyboard registry ignores every
  // modifier combo by design (browser chords stay untouched), so this is a
  // separate window listener with the same ref-driven freshness and cleanup.
  // ⌘K / Ctrl+K toggles the command palette the same way (Task 5). Escape also
  // dismisses an active peek without closing the shortcut sheet's business —
  // the registry keeps owning pinned-state Escape.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey
      ) {
        const key = event.key.toLowerCase();
        if (key === "b") {
          event.preventDefault();
          keyboardHandlers.current.togglePanel();
          return;
        }
        if (key === "k") {
          event.preventDefault();
          if (canMountRef.current) {
            setPaletteOpen((current) => !current);
          }
          return;
        }
      }
      if (event.key === "Escape" && peekingRef.current) hidePeekNow();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
  // The keyboard registry installs once and reads its handlers at event time
  // through this ref, so navigation always sees fresh state without the
  // effect re-running on every render.
  const keyboardHandlers = useRef<{
    navigate: (surface: Surface) => void;
    openSheet: () => void;
    closeSheet: () => void;
    /** Toggle the workspace panel (`⌘B`, owned by App's own listener). */
    togglePanel: () => void;
  }>({
    navigate: () => {},
    openSheet: () => {},
    closeSheet: () => {},
    togglePanel: () => {},
  });
  keyboardHandlers.current = {
    navigate,
    openSheet: () => setSheetOpen((current) => !current),
    closeSheet: () => setSheetOpen(false),
    togglePanel,
  };
  // Forwarding callbacks dereference the ref at invocation time: installing
  // the initial object itself would freeze the first render's navigate/guards
  // and leave later navigations dead.
  useEffect(
    () =>
      installKeyboard({
        navigate: (surface) => keyboardHandlers.current.navigate(surface),
        openSheet: () => keyboardHandlers.current.openSheet(),
        closeSheet: () => keyboardHandlers.current.closeSheet(),
      }),
    [],
  );
  // Same lifecycle for the repository utility. The destination callback reads
  // the latest navigation state through a ref so registration stays stable
  // while a ready clone still routes to its actual workspace and folder.
  const browseRepositoryRef = useRef<
    ((destination: RepositoryDestination) => void) | null
  >(null);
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
  /* --- Command palette (Task 5) ------------------------------------------
   * The palette consumes commands from the navigation.ts command slot; App
   * registers the shell actions. The ref keeps every run() reading fresh
   * navigation state (same pattern as keyboardHandlers). Destructive
   * commands only stage a PendingPaletteAction: the ConfirmDialog below is
   * the single write gate, so the palette never touches the API. */
  const paletteHandlers = useRef<{
    navigate: (surface: Surface) => void;
    openNote: (path: string) => void;
    openWork: (task: Task) => void;
  }>({
    navigate: () => {},
    openNote: () => {},
    openWork: () => {},
  });
  paletteHandlers.current = { navigate, openNote, openWork };
  useEffect(() => {
    const registrations = [
      registerShellCommand({
        id: "notes.new",
        title: "New note",
        hint: "Notes",
        run: async () => {
          try {
            const note = await createUntitledNote();
            paletteHandlers.current.openNote(note.path);
          } catch (error) {
            setShellError((error as Error).message);
          }
        },
      }),
      registerShellCommand({
        id: "notes.new-folder",
        title: "New folder",
        hint: "Notes",
        run: async () => {
          try {
            const path = await createUntitledFolder();
            applyLocation(
              {
                surface: "Notes",
                workspaceId: locationRef.current.workspaceId,
                path,
              },
              false,
              { reveal: true },
            );
          } catch (error) {
            setShellError((error as Error).message);
          }
        },
      }),
      registerShellCommand({
        id: "notes.open-daily",
        title: "Open today's note",
        hint: "Notes",
        run: async () => {
          try {
            const note = await api.daily();
            paletteHandlers.current.openNote(note.path);
          } catch (error) {
            setShellError((error as Error).message);
          }
        },
      }),
      registerShellCommand({
        id: "tasks.new",
        title: "New task",
        hint: "Work",
        run: async () => {
          try {
            const task = await api.createTask("Untitled task", "");
            paletteHandlers.current.openWork(task);
          } catch (error) {
            setShellError((error as Error).message);
          }
        },
      }),
      registerShellCommand({
        id: "sources.sync",
        title: "Sync sources",
        run: async () => {
          try {
            await api.sync("all");
            setShellError("");
          } catch (error) {
            setShellError((error as Error).message);
          }
        },
      }),
      registerShellCommand({
        id: "proposals.approve",
        title: "Approve pending proposal",
        destructive: true,
        run: async () => {
          try {
            const pending = await api.proposals("pending");
            if (pending.length === 0) {
              setShellError(
                "There is no pending proposal to approve. Sync sources or check Review.",
              );
              return;
            }
            if (pending.length > 1) {
              setShellError(
                `${pending.length} proposals are pending. Approve them from Review, one review at a time.`,
              );
              return;
            }
            const review = await api.reviewProposal(pending[0].id);
            setPendingPaletteAction({
              kind: "approve",
              proposal: review.proposal,
              review,
            });
          } catch (error) {
            setShellError((error as Error).message);
          }
        },
      }),
      registerShellCommand({
        id: "proposals.reject",
        title: "Reject pending proposal",
        destructive: true,
        run: async () => {
          try {
            const pending = await api.proposals("pending");
            if (pending.length === 0) {
              setShellError(
                "There is no pending proposal to reject. Sync sources or check Review.",
              );
              return;
            }
            if (pending.length > 1) {
              setShellError(
                `${pending.length} proposals are pending. Reject them from Review, one at a time.`,
              );
              return;
            }
            setPendingPaletteAction({ kind: "reject", proposal: pending[0] });
          } catch (error) {
            setShellError((error as Error).message);
          }
        },
      }),
      registerShellCommand({
        id: "notes.trash",
        title: "Trash note",
        destructive: true,
        run: async () => {
          const current = locationRef.current;
          if (current.surface !== "Notes" || !current.path) {
            setShellError("Open a note first, then trash it from the palette.");
            return;
          }
          try {
            const note = await api.note(current.path);
            setPendingPaletteAction({ kind: "trash", note });
          } catch (error) {
            setShellError((error as Error).message);
          }
        },
      }),
    ];
    return () => {
      for (const unregister of registrations) unregister();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function runPendingPaletteAction(action: PendingPaletteAction) {
    try {
      if (action.kind === "approve") {
        await api.approveProposal(action.proposal.id, action.review.reviewToken);
      } else if (action.kind === "reject") {
        await api.rejectProposal(action.proposal);
      } else {
        await api.trash(action.note);
      }
      setShellError("");
    } catch (error) {
      setShellError((error as Error).message);
    }
  }
  useEffect(() => {
    const expired = () => {
      setPendingLocation(null);
      setPendingReveal(null);
      setPendingSignOut(false);
      setConfirmRestoreFocus(false);
      setAuth({ required: true, authenticated: false, user: null });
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

  // Capture the activation when the callback is created. A callback retained
  // by an old mount must not read the current epoch when it finally fires.
  const projectsActivation = surfaceEpochs.current.Projects;
  const kanbanActivation = surfaceEpochs.current.Kanban;
  const reviewActivation = surfaceEpochs.current.Review;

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
        inert={loginOpen ? true : undefined}
        style={{
          transition: reducedMotion
            ? "none"
            : `grid-template-columns ${PANEL_TRANSITION_MS}ms var(--ease-out)`,
        }}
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
              triggerIcon={<Settings aria-hidden="true" />}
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
        {/* Peek hot edge: <1100px only (hidden with the panel itself below
            760px); hovering it 200ms overlays the panel without pinning. */}
        {!panelOpen && !panelPeeking && !wide && (
          <div
            className="panel-peek-edge"
            aria-hidden="true"
            onMouseEnter={schedulePeek}
            onMouseLeave={schedulePeekHide}
          />
        )}
        {/* Collapsed expand affordance: the header chevron is clipped away
            with the zero-width panel, so the shell keeps a reachable control
            with the same toggle semantics. Distinct accessible name ("Show
            panel") so queries never collide with the header chevron's own
            "Expand panel" state. Hidden with the panel below 760px. */}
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
        <main>
          {shellError && (
            <div className="notice error shell-alert" role="alert">
              {shellError}
            </div>
          )}
          <div className="content">
            <SurfaceTransition locationKey={surface}>
              <div className="page-heading">
                <div>
                  <h1>{surface === "Notes" ? "Notes" : copy[surface].title}</h1>
                  {surface === "Notes" ? (
                    <p>
                      {isDemo
                        ? "Sample Markdown. Saved only in this browser."
                        : "Plain Markdown. Real files. You stay in control."}
                    </p>
                  ) : (
                    copy[surface].subtitle && <p>{copy[surface].subtitle}</p>
                  )}
                </div>
              </div>
            </SurfaceTransition>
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
                      syncSurfaceState(
                        "Projects",
                        patch,
                        projectsActivation,
                      )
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
                      syncSurfaceState(
                        "Kanban",
                        { entityId },
                        kanbanActivation,
                      )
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
      <ConfirmDialog
        open={pendingPaletteAction?.kind === "trash"}
        title="Move note to trash?"
        description={
          pendingPaletteAction?.kind === "trash"
            ? `${pendingPaletteAction.note.path} moves to recoverable trash.${dirty ? " Unsaved changes will be lost." : ""} You can restore it later.`
            : ""
        }
        confirmLabel="Move to trash"
        cancelLabel="Keep note"
        destructive
        onCancel={() => setPendingPaletteAction(null)}
        onConfirm={() => {
          const action = pendingPaletteAction;
          setPendingPaletteAction(null);
          if (action?.kind === "trash") void runPendingPaletteAction(action);
        }}
      />
      <ConfirmDialog
        open={pendingPaletteAction?.kind === "approve"}
        title="Approve this proposal?"
        description={
          pendingPaletteAction?.kind === "approve"
            ? `${pendingPaletteAction.review.current === null ? "Create" : "Append to"} ${pendingPaletteAction.review.proposal.targetPath} with the reviewed ${pendingPaletteAction.review.proposal.content.trimEnd().split("\n").length === 1 ? "line" : `${pendingPaletteAction.review.proposal.content.trimEnd().split("\n").length} lines`}? This writes once through the existing gate under a single-use approval; it does not grant broader access.`
            : ""
        }
        confirmLabel="Approve and write"
        cancelLabel="Keep reviewing"
        onCancel={() => setPendingPaletteAction(null)}
        onConfirm={() => {
          const action = pendingPaletteAction;
          setPendingPaletteAction(null);
          if (action?.kind === "approve") void runPendingPaletteAction(action);
        }}
      />
      <ConfirmDialog
        open={pendingPaletteAction?.kind === "reject"}
        title="Reject this proposal?"
        description="Rejecting keeps the proposal and its session in the record, but nothing is written to the note."
        confirmLabel="Reject and keep record"
        cancelLabel="Keep reviewing"
        destructive
        onCancel={() => setPendingPaletteAction(null)}
        onConfirm={() => {
          const action = pendingPaletteAction;
          setPendingPaletteAction(null);
          if (action?.kind === "reject") void runPendingPaletteAction(action);
        }}
      />
      <ShortcutSheet open={sheetOpen} onOpenChange={setSheetOpen} />
      <CommandPalette
        open={paletteOpen && canMount}
        onClose={() => setPaletteOpen(false)}
        onNavigate={navigate}
        onOpenNote={openNote}
        onOpenUtility={(utility) => openUtility(utility)}
      />
    </MotionConfig>
  );
}
