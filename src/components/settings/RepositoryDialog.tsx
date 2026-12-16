import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import type {
  CloneJob,
  CloneJobState,
  Repository,
  Workspace,
} from "../../../shared/types";
import { api, ApiError, isDemo } from "../../client/api";
import { registerShellUtility } from "../../app/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import "./repository-dialog.css";

const ACTIVE_STATES: readonly CloneJobState[] = [
  "queued",
  "running",
  "checkpointing",
];

/** Bounded observation retries before the job card asks for a manual resume. */
const MAX_POLL_RETRIES = 4;

const STATE_LABELS: Record<CloneJobState, string> = {
  queued: "Queued on host",
  running: "Cloning on host",
  checkpointing: "Creating initial recovery checkpoint",
  ready: "Ready",
  cancelled: "Cancelled",
  failed: "Failed",
};

const PHASE_LABELS: Record<NonNullable<CloneJob["progress"]>["phase"], string> =
  {
    connecting: "Connecting",
    receiving: "Receiving repository",
    materializing: "Materializing working files",
    checkpointing: "Checkpointing",
  };

function isActive(job: CloneJob | null): boolean {
  return !!job && ACTIVE_STATES.includes(job.state);
}

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return "The request failed. No progress is assumed.";
}

function isAuthError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export type RepositoryDestination = {
  workspaceId: string;
  path: string;
};

export type RepositoryDialogProps = {
  /** Supplied by the shell so a ready clone can open its actual files. */
  onBrowseDestination?: (destination: RepositoryDestination) => void;
  onClose: () => void;
  /**
   * Production resolves this from the data mode. The explicit override keeps
   * the honest demo presentation testable without a second module graph.
   */
  demo?: boolean;
  /** Coarse poll cadence for real clone jobs; tests use a short interval. */
  pollIntervalMs?: number;
};

/**
 * Host repository utility. All registration, cloning, cancellation and retry
 * work goes through the settled typed API; this component never invents a job,
 * a protected state or host access the browser does not have.
 */
export function RepositoryDialog({
  onBrowseDestination,
  onClose,
  demo = isDemo,
  pollIntervalMs = 1_000,
}: RepositoryDialogProps) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [loadingWorkspaces, setLoadingWorkspaces] = useState(!demo);
  const [loadingRepositories, setLoadingRepositories] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const [workspacePath, setWorkspacePath] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [workspaceIdInput, setWorkspaceIdInput] = useState("");
  const [repositoryPath, setRepositoryPath] = useState("");

  const [clonePath, setClonePath] = useState("");
  const [cloneUrl, setCloneUrl] = useState("");

  const [job, setJob] = useState<CloneJob | null>(null);
  const jobRef = useRef<CloneJob | null>(null);
  const generation = useRef(0);
  const mounted = useRef(true);
  const workspaceIdRef = useRef("");
  const repositoriesWorkspaceRef = useRef("");
  const workspaceButtons = useRef<Array<HTMLButtonElement | null>>([]);
  const [busy, setBusy] = useState<
    "workspace" | "repository" | "clone" | "cancel" | "retry" | null
  >(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pollNotice, setPollNotice] = useState("");
  const [pollPaused, setPollPaused] = useState(false);
  const [resumeKey, setResumeKey] = useState(0);
  const [uncertainJobId, setUncertainJobId] = useState<string | null>(null);
  const uncertainRef = useRef<string | null>(null);
  const [authLost, setAuthLost] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const cancelReturnFocus = useRef<HTMLElement | null>(null);

  const hostUnavailable = demo || authLost;
  const actionDisabled = hostUnavailable || busy !== null;
  const uncertain = uncertainJobId !== null;

  function markUncertain(jobId: string) {
    uncertainRef.current = jobId;
    setUncertainJobId(jobId);
  }

  function clearUncertain() {
    uncertainRef.current = null;
    setUncertainJobId(null);
  }

  const fail = useCallback((cause: unknown) => {
    if (!mounted.current) return;
    if (isAuthError(cause)) {
      generation.current += 1;
      setAuthLost(true);
      setBusy(null);
      setConfirmCancel(false);
      return;
    }
    setError(describeError(cause));
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current += 1;
    };
  }, []);

  useEffect(() => {
    const onAuthRequired = () => {
      generation.current += 1;
      setAuthLost(true);
      setBusy(null);
      setConfirmCancel(false);
    };
    window.addEventListener("agent-os-auth-required", onAuthRequired);
    return () =>
      window.removeEventListener("agent-os-auth-required", onAuthRequired);
  }, []);

  useEffect(() => {
    if (demo || authLost) {
      setLoadingWorkspaces(false);
      return;
    }
    let active = true;
    setLoadingWorkspaces(true);
    api
      .workspaces()
      .then((list) => {
        if (!active || !mounted.current) return;
        setWorkspaces(list);
        const next =
          workspaceIdRef.current &&
          list.some((workspace) => workspace.id === workspaceIdRef.current)
            ? workspaceIdRef.current
            : (list[0]?.id ?? "");
        workspaceIdRef.current = next;
        setWorkspaceId(next);
      })
      .catch((cause) => {
        if (active) fail(cause);
      })
      .finally(() => {
        if (active && mounted.current) setLoadingWorkspaces(false);
      });
    return () => {
      active = false;
    };
  }, [demo, authLost, fail]);

  useEffect(() => {
    if (demo || authLost || !workspaceId) {
      repositoriesWorkspaceRef.current = workspaceId;
      setRepositories([]);
      setLoadingRepositories(false);
      return;
    }
    let active = true;
    if (repositoriesWorkspaceRef.current !== workspaceId) {
      // Never show the previous workspace's rows while the new list is in
      // flight or if that fetch fails.
      repositoriesWorkspaceRef.current = workspaceId;
      setRepositories([]);
    }
    setLoadingRepositories(true);
    api
      .repositories(workspaceId)
      .then((list) => {
        if (!active || !mounted.current) return;
        setRepositories(list);
      })
      .catch((cause) => {
        if (active) fail(cause);
      })
      .finally(() => {
        if (active && mounted.current) setLoadingRepositories(false);
      });
    return () => {
      active = false;
    };
  }, [demo, authLost, workspaceId, refreshKey, fail]);

  useEffect(() => {
    const uncertainForJob = !!job && uncertainJobId === job.id;
    if (
      !job ||
      authLost ||
      (!ACTIVE_STATES.includes(job.state) && !uncertainForJob)
    )
      return;
    const token = generation.current;
    const jobId = job.id;
    let stopped = false;
    let failures = 0;
    let timer: number | undefined;

    const tick = async () => {
      try {
        const next = await api.cloneJob(jobId);
        if (stopped || !mounted.current || token !== generation.current) return;
        const current = jobRef.current;
        if (!current || current.id !== jobId || next.id !== jobId) return;
        failures = 0;
        setPollNotice("");
        setPollPaused(false);
        if (uncertainRef.current === jobId) {
          // The uncertain control result is now reconciled to an authoritative
          // status read; normal start rules apply to the returned state.
          uncertainRef.current = null;
          setUncertainJobId(null);
          setError((current) =>
            current.startsWith("Retry request failed:") ? "" : current,
          );
        }
        if (!ACTIVE_STATES.includes(next.state)) {
          setError((current) =>
            current.startsWith("Cancellation failed:") ? "" : current,
          );
        }
        jobRef.current = next;
        setJob(next);
        if (
          next.workspaceId === workspaceIdRef.current &&
          next.state === "ready" &&
          next.protection === "protected" &&
          next.destination === "visible"
        ) {
          setRefreshKey((key) => key + 1);
        }
        if (ACTIVE_STATES.includes(next.state)) {
          timer = window.setTimeout(tick, pollIntervalMs);
        }
      } catch (cause) {
        if (stopped || !mounted.current || token !== generation.current) return;
        if (isAuthError(cause)) {
          fail(cause);
          return;
        }
        failures += 1;
        if (failures >= MAX_POLL_RETRIES) {
          setPollPaused(true);
          setPollNotice(
            `Status checks stopped after ${MAX_POLL_RETRIES} failed attempts. The last known state may be stale; resume status checks to observe the live job again.`,
          );
          return;
        }
        const delay = Math.min(pollIntervalMs * 2 ** (failures - 1), 8_000);
        setPollNotice(
          `Status check failed: ${describeError(cause)} Retrying in ${Math.round(delay)} ms (${failures}/${MAX_POLL_RETRIES}).`,
        );
        timer = window.setTimeout(tick, delay);
      }
    };

    timer = window.setTimeout(tick, pollIntervalMs);
    return () => {
      stopped = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [job, authLost, pollIntervalMs, fail, resumeKey, uncertainJobId]);

  function resumeObservation() {
    setPollPaused(false);
    setPollNotice("");
    setResumeKey((key) => key + 1);
  }

  function selectWorkspace(id: string) {
    workspaceIdRef.current = id;
    setWorkspaceId(id);
    setError("");
    setNotice("");
  }

  function onWorkspaceKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let target: number | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowRight")
      target = (index + 1) % workspaces.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft")
      target = (index - 1 + workspaces.length) % workspaces.length;
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") target = workspaces.length - 1;
    if (target === null) return;
    const workspace = workspaces[target];
    if (!workspace) return;
    event.preventDefault();
    selectWorkspace(workspace.id);
    workspaceButtons.current[target]?.focus();
  }

  async function submitWorkspace(event: FormEvent) {
    event.preventDefault();
    if (actionDisabled) return;
    const path = workspacePath.trim();
    if (!path) {
      setError("Enter an existing folder path on the Agent OS host.");
      return;
    }
    const name = workspaceName.trim();
    const id = workspaceIdInput.trim();
    const selectionAtStart = workspaceIdRef.current;
    const token = generation.current;
    setBusy("workspace");
    setError("");
    setNotice("");
    try {
      const workspace = await api.registerWorkspace({
        path,
        ...(name ? { name } : {}),
        ...(id ? { id } : {}),
      });
      if (!mounted.current || token !== generation.current) return;
      setWorkspaces((current) => [
        ...current.filter((entry) => entry.id !== workspace.id),
        workspace,
      ]);
      const selectionChanged = workspaceIdRef.current !== selectionAtStart;
      if (!selectionChanged) {
        workspaceIdRef.current = workspace.id;
        setWorkspaceId(workspace.id);
      }
      setWorkspacePath("");
      setWorkspaceName("");
      setWorkspaceIdInput("");
      setNotice(
        `Registered "${workspace.name}" at ${workspace.root}. Repository detection is separate and read-only.` +
          (selectionChanged
            ? " Your workspace selection was left unchanged; select the new workspace when ready."
            : ""),
      );
    } catch (cause) {
      if (token === generation.current) fail(cause);
    } finally {
      if (mounted.current && token === generation.current) setBusy(null);
    }
  }

  async function submitRepository(event: FormEvent) {
    event.preventDefault();
    if (actionDisabled) return;
    if (!workspaceId) {
      setError("Choose a workspace before registering a repository.");
      return;
    }
    const path = repositoryPath.trim();
    if (!path) {
      setError('Enter a workspace-relative path (use "." for the root).');
      return;
    }
    const targetWorkspaceId = workspaceId;
    const targetWorkspaceName =
      workspaces.find((workspace) => workspace.id === targetWorkspaceId)
        ?.name ?? targetWorkspaceId;
    const token = generation.current;
    setBusy("repository");
    setError("");
    setNotice("");
    try {
      const repository = await api.registerRepository(targetWorkspaceId, path);
      if (!mounted.current || token !== generation.current) return;
      const label =
        repository.path === "." ? "the workspace root" : repository.path;
      if (workspaceIdRef.current !== targetWorkspaceId) {
        // The registration happened in the captured workspace. Never attach
        // its row or protection claim to whichever workspace is selected now.
        setNotice(
          `Registered ${label} in workspace "${targetWorkspaceName}". Switch back to that workspace to review it; it is not shown under the current workspace.`,
        );
        return;
      }
      setRepositories((current) => [
        ...current.filter((entry) => entry.id !== repository.id),
        repository,
      ]);
      setRepositoryPath("");
      setNotice(
        repository.protected
          ? `Registered ${label}. Recovery protection is confirmed.`
          : `Registered ${label}, but recovery protection is not confirmed. Treat it as unprotected.`,
      );
      setRefreshKey((key) => key + 1);
    } catch (cause) {
      if (token === generation.current) fail(cause);
    } finally {
      if (mounted.current && token === generation.current) setBusy(null);
    }
  }

  async function submitClone(event: FormEvent) {
    event.preventDefault();
    if (actionDisabled) return;
    if (isActive(jobRef.current) || uncertainRef.current) {
      setError(
        "The current clone job is still active or its outcome is unconfirmed. Finish it, confirm its status, or cancel it before starting another clone.",
      );
      return;
    }
    if (!workspaceId) {
      setError("Choose a workspace before cloning.");
      return;
    }
    const path = clonePath.trim();
    const url = cloneUrl.trim();
    if (!path) {
      setError("Enter a new or empty destination folder inside the workspace.");
      return;
    }
    if (!url) {
      setError("Enter an HTTPS or SSH clone URL.");
      return;
    }
    const token = ++generation.current;
    const targetWorkspaceId = workspaceId;
    setBusy("clone");
    setError("");
    setNotice("");
    try {
      const created = await api.startClone(targetWorkspaceId, path, url);
      if (!mounted.current || token !== generation.current) return;
      jobRef.current = created;
      setJob(created);
      clearUncertain();
      setPollNotice("");
      setPollPaused(false);
    } catch (cause) {
      if (token === generation.current) fail(cause);
    } finally {
      if (mounted.current && token === generation.current) setBusy(null);
    }
  }

  function requestCancel() {
    if (!job || actionDisabled || uncertainRef.current === job.id) return;
    cancelReturnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setConfirmCancel(true);
  }

  async function confirmCancelJob() {
    if (busy === "cancel") return;
    const current = jobRef.current;
    if (!current) {
      setConfirmCancel(false);
      return;
    }
    const jobId = current.id;
    const token = generation.current;
    setBusy("cancel");
    setError("");
    try {
      const next = await api.cancelClone(jobId);
      if (!mounted.current || token !== generation.current) return;
      if (jobRef.current?.id !== jobId || next.id !== jobId) {
        setError(
          "The clone job identity changed before cancellation finished. The current job is still being observed.",
        );
        resumeObservation();
        return;
      }
      generation.current += 1;
      jobRef.current = next;
      setJob(next);
      clearUncertain();
      setPollNotice("");
      setPollPaused(false);
      setBusy(null);
      setConfirmCancel(false);
      if (next.workspaceId === workspaceIdRef.current)
        setRefreshKey((key) => key + 1);
      setNotice("Cancellation requested on the host. No success is assumed.");
    } catch (cause) {
      if (!mounted.current || token !== generation.current) return;
      if (isAuthError(cause)) {
        fail(cause);
        return;
      }
      const latest = jobRef.current;
      if (!latest || !isActive(latest)) {
        // The job settled while cancellation was pending. Do not claim it is
        // still being observed or restart an observation that has no work.
        setError(
          `Cancellation failed: ${describeError(cause)} ${
            latest
              ? `The job already reported ${STATE_LABELS[latest.state]}; no further progress is assumed.`
              : "No clone job is retained."
          }`,
        );
        return;
      }
      setError(
        `Cancellation failed: ${describeError(cause)} The live job is still being observed.`,
      );
      // A failed control call must not strand observation; restart it even if
      // automatic status retries had paused.
      resumeObservation();
    } finally {
      if (mounted.current && token === generation.current) {
        setBusy(null);
        setConfirmCancel(false);
      }
    }
  }

  async function retryProtection() {
    const current = jobRef.current;
    if (!current || actionDisabled || uncertainRef.current) return;
    const jobId = current.id;
    const token = generation.current;
    setBusy("retry");
    setError("");
    setNotice("");
    try {
      const next = await api.retryClone(jobId);
      if (!mounted.current || token !== generation.current) return;
      if (jobRef.current?.id !== jobId || next.id !== jobId) {
        setError(
          "The clone job identity changed before retry finished. Refresh before acting again.",
        );
        return;
      }
      jobRef.current = next;
      setJob(next);
      clearUncertain();
      setPollNotice("");
      setPollPaused(false);
      if (
        next.workspaceId === workspaceIdRef.current &&
        !ACTIVE_STATES.includes(next.state)
      ) {
        setRefreshKey((key) => key + 1);
      }
      setNotice(
        next.state === "ready" && next.protection === "protected"
          ? "Recovery checkpoint confirmed. The repository is now protected."
          : next.state === "failed"
            ? `Retry did not confirm protection: ${next.detail}`
            : "Retrying the initial recovery checkpoint on the host.",
      );
    } catch (cause) {
      if (!mounted.current || token !== generation.current) return;
      if (isAuthError(cause)) {
        fail(cause);
        return;
      }
      if (jobRef.current?.id !== jobId) {
        setError(
          "The clone job identity changed before retry finished. Refresh before acting again.",
        );
        return;
      }
      // Treat a lost retry response as an unknown server outcome. Retain the
      // same job ID, keep the start barrier closed, and read its authoritative
      // status instead of inventing a checkpointing DTO.
      markUncertain(jobId);
      setError(
        `Retry request failed: ${describeError(cause)} The job outcome is unconfirmed; status checks are observing this job until it settles.`,
      );
      setPollPaused(false);
      setPollNotice("");
      setResumeKey((key) => key + 1);
    } finally {
      if (mounted.current && token === generation.current) setBusy(null);
    }
  }

  function browseDestination() {
    const current = jobRef.current;
    if (!current || current.destination !== "visible") return;
    if (!onBrowseDestination) {
      setError(
        "Destination browsing is not connected in this shell. The files exist on the host; this dialog will not pretend to open them.",
      );
      return;
    }
    onBrowseDestination({
      workspaceId: current.workspaceId,
      path: current.path,
    });
    onClose();
  }

  const selectedWorkspace =
    workspaces.find((workspace) => workspace.id === workspaceId) ?? null;
  const progress = job?.progress ?? null;
  const progressPercent = progress
    ? Math.max(0, Math.min(100, Math.round(progress.percent)))
    : 0;

  return (
    <div className="repository-panel">
      <p className="repository-intro">
        Register folders that already exist on the Agent OS host, register a Git
        repository inside a workspace, or clone an HTTPS/SSH repository into a
        new destination. Paths resolve on the host, not in this browser.
      </p>

      {demo && (
        <div className="repository-message is-warning" role="status">
          <strong>Host actions are unavailable in the browser demo.</strong> No
          host filesystem, SSH credentials or Git process is connected, so
          registration and cloning are disabled. No job is queued, polled or
          fabricated, and no recovery protection is claimed.
        </div>
      )}

      {authLost && (
        <div className="repository-message is-error" role="alert">
          Session expired. Sign in again to manage repositories. No clone
          progress is being reported while signed out.
        </div>
      )}

      {error && (
        <div className="repository-message is-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="repository-message is-notice" role="status">
          {notice}
        </div>
      )}

      <section className="repository-section" aria-labelledby="repo-workspace">
        <div className="repository-section-head">
          <div>
            <h3 id="repo-workspace">Workspace</h3>
            <p className="repository-help">
              Choose where repository registration and cloning happen.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={demo || authLost || loadingRepositories}
            onClick={() => setRefreshKey((key) => key + 1)}
          >
            {loadingRepositories ? "Refreshing…" : "Refresh repositories"}
          </Button>
        </div>
        {loadingWorkspaces ? (
          <p className="repository-help" role="status">
            Loading host workspaces…
          </p>
        ) : workspaces.length === 0 ? (
          <p className="repository-help">
            {demo
              ? "The browser demo has no host workspace to select."
              : "No host workspaces are registered yet. Register an existing folder below."}
          </p>
        ) : (
          <div
            className="repository-workspace-list"
            role="radiogroup"
            aria-label="Destination workspace"
          >
            {workspaces.map((workspace, index) => {
              const checked = workspace.id === workspaceId;
              return (
                <Button
                  key={workspace.id}
                  ref={(node: HTMLButtonElement | null) => {
                    workspaceButtons.current[index] = node;
                  }}
                  type="button"
                  variant="outline"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={checked ? 0 : -1}
                  className="repository-workspace"
                  disabled={hostUnavailable}
                  onClick={() => selectWorkspace(workspace.id)}
                  onKeyDown={(event) => onWorkspaceKeyDown(event, index)}
                >
                  <strong>{workspace.name}</strong>
                  <small>
                    {workspace.id} · {workspace.root}
                  </small>
                </Button>
              );
            })}
          </div>
        )}
        {selectedWorkspace && (
          <p className="repository-help">
            Destination root:{" "}
            <span className="repository-mono">{selectedWorkspace.root}</span>
          </p>
        )}
      </section>

      <section className="repository-section" aria-labelledby="repo-register">
        <div>
          <h3 id="repo-register">Register an existing host folder</h3>
          <p className="repository-help">
            The folder must already exist on the host. Registration does not run
            repository configuration, hooks or dependency installation.
          </p>
        </div>
        <form className="repository-form" onSubmit={submitWorkspace}>
          <div className="repository-grid">
            <div className="repository-field">
              <Label htmlFor="repository-workspace-path">
                Host folder path
              </Label>
              <Input
                id="repository-workspace-path"
                value={workspacePath}
                onChange={(event) => setWorkspacePath(event.target.value)}
                placeholder="/home/you/workspace"
                autoComplete="off"
                spellCheck={false}
                disabled={actionDisabled}
              />
            </div>
            <div className="repository-field">
              <Label htmlFor="repository-workspace-name">
                Workspace name (optional)
              </Label>
              <Input
                id="repository-workspace-name"
                value={workspaceName}
                onChange={(event) => setWorkspaceName(event.target.value)}
                placeholder="Defaults to the folder name"
                autoComplete="off"
                disabled={actionDisabled}
              />
            </div>
            <div className="repository-field">
              <Label htmlFor="repository-workspace-id">
                Workspace id (optional)
              </Label>
              <Input
                id="repository-workspace-id"
                value={workspaceIdInput}
                onChange={(event) => setWorkspaceIdInput(event.target.value)}
                placeholder="stable-id"
                autoComplete="off"
                spellCheck={false}
                disabled={actionDisabled}
              />
            </div>
          </div>
          <div className="repository-actions">
            <Button
              type="submit"
              className="repository-action"
              disabled={actionDisabled}
            >
              {busy === "workspace" ? "Registering…" : "Register workspace"}
            </Button>
          </div>
        </form>
      </section>

      <section
        className="repository-section"
        aria-labelledby="repo-repositories"
      >
        <div>
          <h3 id="repo-repositories">Repositories in this workspace</h3>
          <p className="repository-help">
            Registration detects a Git directory or pointer file without
            executing it. Protection is only claimed after a recovery checkpoint
            is confirmed.
          </p>
        </div>
        {loadingRepositories ? (
          <p className="repository-help" role="status">
            Loading repositories…
          </p>
        ) : repositories.length === 0 ? (
          <p className="repository-help">
            No repositories are registered in this workspace.
          </p>
        ) : (
          <ul
            className="repository-repo-list"
            aria-label="Repositories in selected workspace"
          >
            {repositories.map((repository) => (
              <li key={repository.id} className="repository-repo">
                <div className="repository-repo-main">
                  <span className="repository-mono repository-repo-path">
                    {repository.path === "."
                      ? "(workspace root)"
                      : repository.path}
                  </span>
                  <small>
                    {repository.kind === "git-file"
                      ? "Git pointer file"
                      : "Git directory"}
                  </small>
                </div>
                <Badge
                  variant="outline"
                  className={
                    "repository-badge " +
                    (repository.protected ? "is-protected" : "is-unprotected")
                  }
                >
                  {repository.protected ? "Protected" : "Unprotected"}
                </Badge>
              </li>
            ))}
          </ul>
        )}
        {repositories.some((repository) => !repository.protected) && (
          <p className="repository-message is-warning" role="status">
            One or more registered repositories are visible but unprotected.
            Their initial recovery checkpoint is not confirmed; this is not a
            protected success.
          </p>
        )}
        <form className="repository-form" onSubmit={submitRepository}>
          <div className="repository-field">
            <Label htmlFor="repository-path">
              Repository path in workspace
            </Label>
            <Input
              id="repository-path"
              value={repositoryPath}
              onChange={(event) => setRepositoryPath(event.target.value)}
              placeholder="projects/my-repo (or . for the root)"
              autoComplete="off"
              spellCheck={false}
              disabled={actionDisabled}
            />
          </div>
          <div className="repository-actions">
            <Button
              type="submit"
              className="repository-action"
              disabled={actionDisabled}
            >
              {busy === "repository" ? "Registering…" : "Register repository"}
            </Button>
          </div>
        </form>
      </section>

      <section className="repository-section" aria-labelledby="repo-clone">
        <div>
          <h3 id="repo-clone">Clone a repository</h3>
          <p className="repository-help">
            The destination must be a new or empty folder inside the selected
            workspace. HTTPS and SSH URLs only; credentials and host-key
            decisions stay on the host. The clone does not install dependencies,
            initialize submodules or run LFS smudge.
          </p>
        </div>
        {!workspaceId && !demo && (
          <p className="repository-help">
            Choose or register a workspace before starting a clone.
          </p>
        )}
        {(isActive(job) || uncertain) && (
          <p className="repository-help" role="status">
            One clone job is observed at a time. Start is disabled until the
            current job settles or its unconfirmed outcome is reconciled; the
            same job identity is retained for status checks.
          </p>
        )}
        <form className="repository-form" onSubmit={submitClone}>
          <div className="repository-grid">
            <div className="repository-field">
              <Label htmlFor="repository-clone-path">
                Destination folder in workspace
              </Label>
              <Input
                id="repository-clone-path"
                value={clonePath}
                onChange={(event) => setClonePath(event.target.value)}
                placeholder="clones/my-repo"
                autoComplete="off"
                spellCheck={false}
                disabled={actionDisabled}
              />
            </div>
            <div className="repository-field">
              <Label htmlFor="repository-clone-url">Clone URL</Label>
              <Input
                id="repository-clone-url"
                value={cloneUrl}
                onChange={(event) => setCloneUrl(event.target.value)}
                placeholder="https://host/owner/repo.git or git@host:owner/repo.git"
                autoComplete="off"
                spellCheck={false}
                inputMode="url"
                disabled={actionDisabled}
              />
            </div>
          </div>
          <div className="repository-actions">
            <Button
              type="submit"
              className="repository-action"
              disabled={actionDisabled || isActive(job) || uncertain}
            >
              {busy === "clone" ? "Starting clone…" : "Start clone"}
            </Button>
          </div>
        </form>

        {job && (
          <div
            className="repository-job"
            aria-labelledby="repository-job-title"
          >
            <div className="repository-job-head">
              <div>
                <h4 id="repository-job-title">Clone job</h4>
                <p className="repository-help repository-mono">
                  {job.workspaceId} · {job.path}
                </p>
              </div>
              <Badge
                variant="outline"
                className={
                  "repository-badge " +
                  (job.state === "ready" && job.protection === "protected"
                    ? "is-protected"
                    : job.state === "failed" || job.state === "cancelled"
                      ? "is-unprotected"
                      : "is-pending")
                }
              >
                {STATE_LABELS[job.state]}
              </Badge>
            </div>

            <div
              className="repository-job-status"
              role="status"
              aria-live="polite"
            >
              {isActive(job) && progress ? (
                <>
                  <span>
                    {PHASE_LABELS[progress.phase]} · {progressPercent}%
                  </span>
                  <Progress
                    value={progressPercent}
                    aria-label="Clone progress"
                  />
                </>
              ) : (
                <span>{job.detail}</span>
              )}
            </div>

            {uncertainJobId === job.id && (
              <p className="repository-message is-warning" role="status">
                <strong>Outcome not confirmed.</strong> The retry request did
                not return, so this job may still be checkpointing on the host.
                Only its authoritative status is being read; no progress or
                protection is assumed and another clone cannot start until the
                outcome is confirmed.
              </p>
            )}

            {pollNotice && (
              <p
                className={
                  "repository-message " +
                  (pollPaused ? "is-warning" : "is-notice")
                }
                role="status"
              >
                {pollPaused && (
                  <strong>
                    Status checks paused — the last known state may be
                    stale.{" "}
                  </strong>
                )}
                {pollNotice}
              </p>
            )}

            {job.state === "ready" && job.protection === "protected" && (
              <p className="repository-message is-notice" role="status">
                Ready and protected. The destination is visible and its initial
                recovery checkpoint is confirmed. Native Git metadata was
                preserved; branch, index and remote operations remain outside
                this app.
              </p>
            )}

            {job.protection === "none" && job.destination === "visible" && (
              <p className="repository-message is-warning" role="status">
                <strong>Recovery required — unprotected.</strong> The cloned
                files are visible, but the initial recovery checkpoint is not
                confirmed. This is not a protected success.
                {job.retryable
                  ? " Retry the protection step or continue with an explicit unprotected state."
                  : ""}
              </p>
            )}

            {job.state === "failed" && job.destination === "absent" && (
              <p className="repository-message is-warning" role="status">
                No destination was published. The failed clone did not leave a
                browsable folder.
              </p>
            )}

            {job.state === "cancelled" && (
              <p className="repository-message is-notice" role="status">
                Cancellation finished on the host. Any published destination is
                shown truthfully above; no protected state is assumed.
              </p>
            )}

            <div className="repository-actions">
              {(isActive(job) || uncertainJobId === job.id) && pollPaused && (
                <Button
                  type="button"
                  variant="outline"
                  className="repository-action"
                  disabled={actionDisabled}
                  onClick={resumeObservation}
                >
                  Resume status checks
                </Button>
              )}
              {isActive(job) && (
                <Button
                  type="button"
                  variant="outline"
                  className="repository-action"
                  disabled={actionDisabled}
                  onClick={requestCancel}
                >
                  {busy === "cancel" ? "Cancelling…" : "Cancel clone"}
                </Button>
              )}
              {job.retryable &&
                job.destination === "visible" &&
                job.protection === "none" && (
                  <Button
                    type="button"
                    variant="outline"
                    className="repository-action"
                    disabled={actionDisabled || uncertain}
                    onClick={() => void retryProtection()}
                  >
                    {busy === "retry"
                      ? "Retrying protection…"
                      : "Retry protection"}
                  </Button>
                )}
              {job.destination === "visible" && (
                <Button
                  type="button"
                  className="repository-action"
                  disabled={actionDisabled}
                  onClick={browseDestination}
                >
                  Open cloned folder
                </Button>
              )}
            </div>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmCancel}
        returnFocusTo={cancelReturnFocus.current}
        title="Cancel this clone?"
        description="Cancellation terminates the host clone process tree. A destination that was already published may remain visible and unprotected; no success or cleanup is assumed beyond what the job reports."
        confirmLabel={busy === "cancel" ? "Cancelling…" : "Cancel clone job"}
        cancelLabel="Keep cloning"
        destructive
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => void confirmCancelJob()}
      />
    </div>
  );
}

export type RepositoryUtilityOptions = {
  onBrowseDestination?: (destination: RepositoryDestination) => void;
};

/**
 * Explicit shell integration. Importing this module registers nothing; the app
 * integrator calls this once, passing a navigation callback so a ready clone
 * can open its real destination files.
 */
export function registerRepositoryUtility(
  options: RepositoryUtilityOptions = {},
): () => void {
  return registerShellUtility({
    id: "repositories",
    label: "Repositories",
    description:
      "Register host workspaces and repositories, then clone into a chosen workspace.",
    status: "available",
    render: (close) => (
      <RepositoryDialog
        onClose={close}
        onBrowseDestination={options.onBrowseDestination}
      />
    ),
  });
}

export default RepositoryDialog;
