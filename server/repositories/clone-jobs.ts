import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve, sep } from "node:path";
import type {
  CloneJob,
  CloneJobState,
  CloneProgress,
  Repository,
} from "../../shared/types.js";
import { ApiError } from "../workspace/files.js";
import type { WorkspaceRegistry } from "../workspace/files.js";
import type { Repositories } from "./repositories.js";
import {
  detectRepository,
  normalizeWorkspaceRelativePath,
} from "./repositories.js";
import type { Recovery, RecoveryIntent } from "../workspace/recovery.js";

const MAX_URL_LENGTH = 2048;
const MAX_DIAGNOSTIC_BYTES = 16 * 1024;
const MAX_DETAIL = 600;
const MAX_JOBS = 200;
const STAGE_PREFIX = ".agent-os-clone-";
const JOB_VERSION = 1;
const STAGES_VERSION = 1;
const MAX_PROGRESS_CARRY = 512;

type StoredJobs = {
  version: 1;
  jobs: CloneJob[];
};

type StageRecord = {
  jobId: string;
  workspaceId: string;
  root: string;
  stageName: string;
  token: string;
  createdAt: string;
};

type StoredStages = {
  version: 1;
  stages: StageRecord[];
};

export type CloneSource = {
  kind: "https" | "ssh";
  /** Validated execution URL (no credentials, query or fragment). */
  url: string;
  /** Safe value that may be shown to the operator and persisted. */
  displayUrl: string;
};

function inputError(message: string): ApiError {
  return new ApiError(400, message);
}

function assertNoControlOrWhitespace(value: string): void {
  if (
    /\s/.test(value) ||
    /[\u0000-\u001f\u007f-\u009f]/.test(value) ||
    value.includes("\\") ||
    value.includes("%00")
  )
    throw inputError("Clone URL contains unsupported characters");
}

function validHost(host: string): boolean {
  return (
    !!host &&
    !host.startsWith("-") &&
    !host.includes("_") &&
    /^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(host)
  );
}

function safePath(pathname: string): boolean {
  if (!pathname || pathname === "/" || pathname.startsWith("/")) return false;
  return pathname
    .split("/")
    .every(
      (segment) =>
        segment !== "" &&
        segment !== "../index" &&
        segment !== ".." &&
        !segment.startsWith("-"),
    );
}

/**
 * Pure transport allowlist. The public route only accepts HTTPS or SSH; even a
 * test-injected local transport cannot turn a file/ext/git URL into a request.
 */
export function parseCloneUrl(input: unknown): CloneSource {
  if (typeof input !== "string" || !input.trim())
    throw inputError("Clone URL is required");
  if (input.length > MAX_URL_LENGTH) throw inputError("Clone URL is too long");
  if (input.startsWith("-") || input.startsWith("/") || input.startsWith("~"))
    throw inputError("Unsupported clone URL");
  assertNoControlOrWhitespace(input);

  const schemeMatch = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//.exec(input);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== "https" && scheme !== "ssh" && scheme !== "git+ssh")
      throw inputError(`Unsupported clone transport: ${scheme}`);
    let parsed: URL;
    try {
      parsed = new URL(input);
    } catch {
      throw inputError("Clone URL is invalid");
    }
    if (parsed.search || parsed.hash)
      throw inputError("Clone URLs cannot contain a query or fragment");
    if (scheme === "https" && (parsed.username || parsed.password))
      throw inputError("Clone URLs must not contain embedded credentials");
    if (scheme !== "https") {
      if (parsed.password)
        throw inputError("SSH clone URLs cannot contain a password");
      if (parsed.username && !/^[A-Za-z0-9._-]+$/.test(parsed.username))
        throw inputError("SSH clone username is invalid");
    }
    if (!validHost(parsed.hostname))
      throw inputError("Clone URL host is invalid");
    if (
      parsed.port !== "" &&
      (!/^\d+$/.test(parsed.port) ||
        Number(parsed.port) < 1 ||
        Number(parsed.port) > 65535)
    )
      throw inputError("Clone URL port is invalid");
    if (!safePath(parsed.pathname.replace(/^\//, "")))
      throw inputError("Clone URL path is invalid");
    return {
      kind: scheme === "https" ? "https" : "ssh",
      url: input,
      displayUrl: input,
    };
  }

  if (input.includes("::") || /^[A-Za-z]:[\\/]/.test(input))
    throw inputError("Unsupported clone URL");
  const scp =
    /^(?:([A-Za-z0-9._-]+)@)?([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?):(.+)$/.exec(
      input,
    );
  if (!scp) throw inputError("Unsupported clone URL");
  const [, username, host, path] = scp;
  if (!validHost(host) || !safePath(path) || path.startsWith("/"))
    throw inputError("SSH clone URL is invalid");
  return { kind: "ssh", url: input, displayUrl: input };
}

/** Bounded, deterministic redaction for operator-facing diagnostics. */
export function redactDiagnostics(input: string): string {
  let text = input
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  text = text.replace(/\b([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^\s/@]+@/g, "$1***@");
  text = text.replace(
    /(authorization\s*:\s*(?:basic|bearer)\s+)\S+/gi,
    "$1***",
  );
  text = text.replace(
    /((?:password|passwd|token|secret|bearer|access_token|signature|sig|x-amz-[A-Za-z0-9-]+)\s*[=:]\s*)[^\s&]+/gi,
    "$1***",
  );
  text = text.replace(
    /([?&](?:access_token|token|sig|signature|x-amz-[A-Za-z0-9-]+)=)[^&\s]+/gi,
    "$1***",
  );
  text = text.replace(
    /\b(?:gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,}|glpat-[A-Za-z0-9_-]{8,}|xox[baprs]-[A-Za-z0-9-]{8,}|AKIA[0-9A-Z]{16})\b/g,
    "***",
  );
  const buffer = Buffer.from(text, "utf8");
  if (buffer.length <= MAX_DIAGNOSTIC_BYTES) return buffer.toString("utf8");
  return buffer.subarray(0, MAX_DIAGNOSTIC_BYTES).toString("utf8");
}

/** Bounded carry for CR/LF-delimited Git progress; never grows unbounded. */
export class BoundedLineBuffer {
  private carry = "";

  constructor(private readonly limit = MAX_PROGRESS_CARRY) {}

  push(text: string): string[] {
    const combined = this.carry + text;
    const lines = combined.split(/[\r\n]+/);
    this.carry = lines.pop() ?? "";
    if (this.carry.length > this.limit)
      this.carry = this.carry.slice(-this.limit);
    return lines;
  }

  get pendingLength(): number {
    return this.carry.length;
  }
}

/**
 * Resolve the SSH command from explicitly trusted host configuration only.
 * Repository-local/worktree config, GIT_DIR and injected Git config-count
 * variables are excluded so cloned content cannot select an executable.
 */
export function resolveHostSshCommand(
  gitBin: string,
  env: NodeJS.ProcessEnv,
  cwd: string = sep === "/" ? "/" : homedir(),
): string {
  let base = env.GIT_SSH_COMMAND ?? env.GIT_SSH ?? null;
  if (!base) {
    const trustedEnv: NodeJS.ProcessEnv = {
      PATH: env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
      HOME: env.HOME ?? homedir(),
      USER: env.USER,
      LOGNAME: env.LOGNAME,
      LANG: env.LANG,
      XDG_CONFIG_HOME: env.XDG_CONFIG_HOME,
      GIT_CONFIG_GLOBAL: env.GIT_CONFIG_GLOBAL,
      GIT_CONFIG_SYSTEM: env.GIT_CONFIG_SYSTEM,
      GIT_CONFIG_NOSYSTEM: env.GIT_CONFIG_NOSYSTEM,
    };
    for (const scope of ["--global", "--system"] as const) {
      try {
        const result = spawnSync(
          gitBin,
          ["config", scope, "--get", "core.sshCommand"],
          {
            cwd,
            env: trustedEnv,
            encoding: "utf8",
            timeout: 2_000,
            stdio: ["ignore", "pipe", "ignore"],
          },
        );
        const value = result.stdout?.trim();
        if (result.status === 0 && value) {
          base = value;
          break;
        }
      } catch {
        // A missing scope is not fatal; plain ssh remains the safe default.
      }
    }
  }
  return `${base ?? "ssh"} -o BatchMode=yes`;
}

function boundedDetail(value: string): string {
  const redacted = redactDiagnostics(value).replace(/\s+/g, " ").trim();
  return redacted.slice(0, MAX_DETAIL) || "Clone failed";
}

function copyJob(job: CloneJob): CloneJob {
  return {
    ...job,
    progress: job.progress ? { ...job.progress } : null,
  };
}

function validateStoredJob(value: unknown): CloneJob {
  const job = value as Partial<CloneJob> | null;
  const states: CloneJobState[] = [
    "queued",
    "running",
    "checkpointing",
    "ready",
    "cancelled",
    "failed",
  ];
  if (
    !job ||
    typeof job.id !== "string" ||
    !job.id ||
    typeof job.workspaceId !== "string" ||
    typeof job.path !== "string" ||
    !job.path ||
    !job.state ||
    !states.includes(job.state) ||
    typeof job.detail !== "string" ||
    (job.repositoryId !== null && typeof job.repositoryId !== "string") ||
    (job.protection !== "none" && job.protection !== "protected") ||
    typeof job.retryable !== "boolean" ||
    (job.destination !== "absent" && job.destination !== "visible") ||
    (job.url !== null && typeof job.url !== "string") ||
    typeof job.createdAt !== "string" ||
    typeof job.updatedAt !== "string"
  )
    throw new ApiError(500, "Clone job registry data is invalid");
  return copyJob(job as CloneJob);
}

/** Test-only internal transport mapping; never wired by the public app. */
export type CloneTransportHook = (source: CloneSource) => {
  url: string;
  allowFileProtocol?: boolean;
};

export type CloneJobsOptions = {
  /** Host environment allowlist source; production passes process.env. */
  env?: NodeJS.ProcessEnv;
  gitBin?: string;
  timeoutMs?: number;
  killGraceMs?: number;
  /** Test seam only: maps a validated public URL to a local fixture. */
  transport?: CloneTransportHook;
  /** Test seam only: overrides Recovery.mutate (defaults to the real one). */
  publish?: <T>(
    workspaceId: string,
    intent: RecoveryIntent,
    operation: () => Promise<T>,
  ) => Promise<T>;
  /** Test seam only: mutate the staged clone before materialization. */
  afterPhaseA?: (repoDir: string) => Promise<void>;
};

type InternalJob = {
  dto: CloneJob;
  child: ChildProcess | null;
  cancelRequested: boolean;
  timedOut: boolean;
  done: Promise<void> | null;
  reserved: string | null;
  stage: string | null;
  stageToken: string | null;
  retrying: boolean;
};

function clonePhase(
  percent: number,
  phase: CloneProgress["phase"],
): CloneProgress {
  return { phase, percent: Math.max(0, Math.min(100, Math.round(percent))) };
}

export class CloneJobs {
  private readonly dataRoot: string;
  private readonly workspaces: WorkspaceRegistry;
  private readonly repositories: Repositories;
  private readonly recovery: Recovery;
  private readonly env: NodeJS.ProcessEnv;
  private readonly publish: CloneJobsOptions["publish"] & {};
  private readonly transport?: CloneTransportHook;
  private readonly afterPhaseA?: CloneJobsOptions["afterPhaseA"];
  gitBin: string;
  private readonly timeoutMs: number;
  private readonly killGraceMs: number;
  private readonly jobs = new Map<string, InternalJob>();
  private readonly reserved = new Set<string>();
  private readonly stageRecords = new Map<string, StageRecord>();
  private readonly operations = new Set<Promise<void>>();
  private writeChain: Promise<void> = Promise.resolve();
  private stageWriteChain: Promise<void> = Promise.resolve();
  private startChain: Promise<unknown> = Promise.resolve();
  private stopping = false;

  constructor(
    dataRoot: string,
    workspaces: WorkspaceRegistry,
    repositories: Repositories,
    recovery: Recovery,
    options: CloneJobsOptions = {},
  ) {
    this.dataRoot = resolve(dataRoot);
    this.workspaces = workspaces;
    this.repositories = repositories;
    this.recovery = recovery;
    this.env = options.env ?? process.env;
    this.gitBin = options.gitBin ?? "git";
    this.timeoutMs = options.timeoutMs ?? 15 * 60_000;
    this.killGraceMs = options.killGraceMs ?? 5_000;
    this.transport = options.transport;
    this.afterPhaseA = options.afterPhaseA;
    this.publish =
      options.publish ??
      (<T>(
        workspaceId: string,
        intent: RecoveryIntent,
        operation: () => Promise<T>,
      ) => this.recovery.mutate(workspaceId, intent, operation));
  }

  private storageFile(): string {
    return join(this.dataRoot, "state", "clone-jobs.json");
  }

  private stagesFile(): string {
    return join(this.dataRoot, "state", "clone-stages.json");
  }

  async init(): Promise<void> {
    this.jobs.clear();
    this.reserved.clear();
    let raw: string | null = null;
    try {
      raw = await fs.readFile(this.storageFile(), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    if (raw !== null) {
      let stored: StoredJobs;
      try {
        stored = JSON.parse(raw) as StoredJobs;
      } catch {
        throw new ApiError(500, "Clone job registry data is invalid");
      }
      if (stored?.version !== JOB_VERSION || !Array.isArray(stored.jobs))
        throw new ApiError(500, "Clone job registry data is invalid");
      for (const value of stored.jobs) {
        const dto = validateStoredJob(value);
        this.jobs.set(dto.id, {
          dto,
          child: null,
          cancelRequested: false,
          timedOut: false,
          done: null,
          reserved: null,
          stage: null,
          stageToken: null,
          retrying: false,
        });
      }
    }

    // In-flight jobs cannot survive a process restart: mark them failed and
    // report whether their bytes are already visible.
    await this.loadStageRecords();
    for (const job of this.jobs.values()) {
      if (
        job.dto.state !== "queued" &&
        job.dto.state !== "running" &&
        job.dto.state !== "checkpointing"
      )
        continue;
      const exists = await this.destinationExists(
        job.dto.workspaceId,
        job.dto.path,
      );
      job.dto.state = "failed";
      job.dto.protection = "none";
      job.dto.destination = exists ? "visible" : "absent";
      job.dto.retryable = exists;
      job.dto.progress = null;
      job.dto.updatedAt = new Date().toISOString();
      job.dto.detail = exists
        ? "Clone job was interrupted by a service restart. The destination is visible but unprotected; retry to create its initial checkpoint."
        : "Clone job was interrupted by a service restart. No destination was published; start the clone again.";
    }

    await this.cleanupOrphanStages();
    await this.persist();
  }

  listJobs(workspaceId?: string): CloneJob[] {
    return [...this.jobs.values()]
      .map((job) => job.dto)
      .filter((job) => !workspaceId || job.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(copyJob);
  }

  async cloneJob(id: string): Promise<CloneJob> {
    const job = this.jobs.get(id);
    if (!job) throw new ApiError(404, "Clone job not found");
    return copyJob(job.dto);
  }

  async startClone(input: {
    workspaceId: string;
    path: unknown;
    url: unknown;
  }): Promise<CloneJob> {
    if (this.stopping) throw new ApiError(503, "The service is shutting down");
    const finishOperation = this.beginOperation();
    try {
      if (input === null || typeof input !== "object")
        throw new ApiError(400, "JSON object required");
      const source = parseCloneUrl(input.url);
      const workspace = this.workspaces.get(input.workspaceId);
      const path = normalizeWorkspaceRelativePath(input.path);
      if (path === "../index")
        throw new ApiError(
          400,
          "Choose a new or empty folder inside the workspace",
        );

      return await this.withStartLock(async () => {
        if (this.stopping)
          throw new ApiError(503, "The service is shutting down");
        const destination = await this.inspectDestination(
          workspace.root,
          path,
          true,
        );
        if (this.stopping)
          throw new ApiError(503, "The service is shutting down");
        if (this.reserved.has(destination.canonical))
          throw new ApiError(
            409,
            "A clone is already reserved for this destination",
          );
        if (!destination.empty)
          throw new ApiError(
            409,
            "Clone destination must be new or an empty folder",
          );

        const now = new Date().toISOString();
        const job: InternalJob = {
          dto: {
            id: randomUUID(),
            workspaceId: workspace.id,
            path,
            state: "queued",
            detail: "Clone queued.",
            repositoryId: null,
            protection: "none",
            retryable: false,
            destination: "absent",
            url: source.displayUrl,
            progress: clonePhase(0, "connecting"),
            createdAt: now,
            updatedAt: now,
          },
          child: null,
          cancelRequested: false,
          timedOut: false,
          done: null,
          reserved: destination.canonical,
          stage: null,
          stageToken: null,
          retrying: false,
        };
        const queued = copyJob(job.dto);
        let settle!: () => void;
        job.done = new Promise<void>((resolveDone) => {
          settle = resolveDone;
        });
        this.reserved.add(destination.canonical);
        this.jobs.set(job.dto.id, job);
        try {
          await this.persist();
        } catch (error) {
          this.markCancelled(job, "Clone could not be queued durably.");
          this.releaseReservation(job);
          settle();
          throw error;
        }
        if (this.stopping || job.cancelRequested) {
          this.markCancelled(job, "Clone cancelled before it started.");
          try {
            await this.persist();
          } finally {
            // No run() will ever settle this job's completion promise or drop
            // its reservation, so do both unconditionally: a rejected
            // cancellation write must not leave shutdown draining a promise
            // that nobody can settle. The write error still propagates.
            this.releaseReservation(job);
            settle();
          }
          return queued;
        }
        void this.run(
          job,
          source,
          workspace.root,
          path,
          destination.destination,
        )
          .catch(() => {})
          .finally(settle);
        return queued;
      });
    } finally {
      finishOperation();
    }
  }

  async cancelClone(id: string): Promise<CloneJob> {
    const job = this.jobs.get(id);
    if (!job) throw new ApiError(404, "Clone job not found");
    if (job.dto.state === "cancelled") return copyJob(job.dto);
    if (job.dto.state === "ready")
      throw new ApiError(409, "A completed clone cannot be cancelled");
    if (job.dto.state === "failed")
      throw new ApiError(409, "A failed clone job cannot be cancelled");
    job.cancelRequested = true;
    if (job.dto.state === "queued") {
      this.releaseReservation(job);
      job.dto.state = "cancelled";
      job.dto.detail = "Clone cancelled before it started.";
      job.dto.progress = null;
      job.dto.updatedAt = new Date().toISOString();
      await this.persist();
      return copyJob(job.dto);
    }
    if (job.child) this.terminate(job);
    if (job.done) await job.done;
    return copyJob(job.dto);
  }

  /**
   * Retry only the protection step for a visible post-clone checkpoint
   * failure. It never re-runs clone or deletes the published bytes.
   */
  async retryClone(id: string): Promise<CloneJob> {
    const job = this.jobs.get(id);
    if (!job) throw new ApiError(404, "Clone job not found");
    if (this.stopping) throw new ApiError(503, "The service is shutting down");
    if (
      (job.dto.state !== "failed" && job.dto.state !== "cancelled") ||
      !job.dto.retryable ||
      job.dto.destination !== "visible"
    )
      throw new ApiError(409, "This clone job cannot be retried");
    if (job.retrying)
      throw new ApiError(409, "This clone job already has a retry in progress");
    job.retrying = true;
    job.cancelRequested = false;
    job.timedOut = false;
    const finishOperation = this.beginOperation();
    try {
      const workspace = this.workspaces.get(job.dto.workspaceId);
      const destination = join(workspace.root, ...job.dto.path.split("/"));
      await this.assertVisibleRepository(destination);
      if (this.stopping || job.cancelRequested)
        throw new ApiError(503, "The service is shutting down");
      const running = this.performRetry(job, workspace, destination);
      job.done = running.then(
        () => {},
        () => {},
      );
      return await running;
    } finally {
      job.retrying = false;
      finishOperation();
    }
  }

  private async performRetry(
    job: InternalJob,
    workspace: { id: string; root: string },
    destination: string,
  ): Promise<CloneJob> {
    job.dto.state = "checkpointing";
    job.dto.detail =
      "Resolving the failed checkpoint, then protecting the visible repository.";
    job.dto.progress = clonePhase(98, "checkpointing");
    job.dto.updatedAt = new Date().toISOString();
    await this.persist();
    try {
      const health = await this.recovery.reconcileMutations(workspace.id, [
        "repository:clone",
        "repository:protect",
      ]);
      if (!health.ok) throw new ApiError(503, health.detail);
      if (this.stopping || job.cancelRequested)
        throw new ApiError(
          409,
          "Checkpoint retry cancelled before publication",
        );
      await this.publish(
        workspace.id,
        { cause: "repository:protect", actor: "user", label: job.dto.path },
        async () => {
          await this.assertVisibleRepository(destination);
          const repository = await this.repositories.addPublishedClone(
            workspace.id,
            job.dto.path,
          );
          job.dto.repositoryId = repository.id;
          return repository;
        },
      );
      if (job.dto.repositoryId)
        await this.repositories.setProtected(job.dto.repositoryId, true);
      job.dto.state = "ready";
      job.dto.protection = "protected";
      job.dto.retryable = false;
      job.dto.progress = null;
      job.dto.detail =
        "The visible repository is now checkpointed and protected.";
      job.dto.updatedAt = new Date().toISOString();
    } catch (error) {
      if (this.stopping || job.cancelRequested) {
        job.dto.state = "cancelled";
        job.dto.protection = "none";
        job.dto.retryable = true;
        job.dto.progress = null;
        job.dto.detail =
          "Checkpoint retry was cancelled. The repository remains visible and unprotected.";
      } else {
        job.dto.state = "failed";
        job.dto.protection = "none";
        job.dto.retryable = true;
        job.dto.progress = null;
        job.dto.detail = boundedDetail(
          `The checkpoint retry failed. The repository remains visible and unprotected. ${errorMessage(error)}`,
        );
      }
      job.dto.updatedAt = new Date().toISOString();
    }
    await this.persist();
    return copyJob(job.dto);
  }

  /** Terminate every active job, including gaps between Git phases. */
  async stop(): Promise<void> {
    this.stopping = true;
    const admitted = [...this.operations];
    const cancelActive = () => {
      for (const job of this.jobs.values()) {
        if (
          job.dto.state !== "queued" &&
          job.dto.state !== "running" &&
          job.dto.state !== "checkpointing"
        )
          continue;
        job.cancelRequested = true;
        if (job.child) this.terminate(job);
      }
    };
    cancelActive();
    // Every start/retry admitted before the closing gate is awaited through
    // its initial validation/persist/reconcile phase.
    await Promise.allSettled(admitted);
    cancelActive();
    // A terminal DTO state is not a completion signal: `run()` and
    // `performRetry()` publish failed/ready/cancelled before their final
    // persist and before the stage/reservation cleanup in `finally`. Drain
    // every installed execution promise instead of filtering by displayed
    // state. Admission is closed, and only admitted starts/retries install
    // `done`, so this snapshot cannot miss work still to come.
    const executions = [...this.jobs.values()].flatMap((job) =>
      job.done ? [job.done] : [],
    );
    await Promise.allSettled(executions);
  }

  private async run(
    job: InternalJob,
    source: CloneSource,
    root: string,
    path: string,
    destination: string,
  ): Promise<void> {
    let published = false;
    let stage: string | null = null;
    try {
      if (job.cancelRequested || this.stopping) {
        this.markCancelled(job, "Clone cancelled before it started.");
        return;
      }
      job.dto.state = "running";
      job.dto.detail = "Starting the clone.";
      job.dto.progress = clonePhase(1, "connecting");
      job.dto.updatedAt = new Date().toISOString();
      await this.persist();

      const execution = this.transport
        ? this.transport(source)
        : { url: source.url, allowFileProtocol: false };
      stage = await this.createStage(job, root, path, destination);
      job.stage = stage;
      if (job.cancelRequested || this.stopping) {
        this.markCancelled(job, "Clone cancelled before Git started.");
        return;
      }
      const repoDir = join(stage, "repo");
      const templateDir = join(stage, "template");
      const hooksDir = join(stage, "hooks");
      const jobHome = join(stage, "home");
      await fs.mkdir(templateDir, { mode: 0o700 });
      await fs.mkdir(hooksDir, { mode: 0o700 });
      await fs.mkdir(join(jobHome, ".config"), {
        recursive: true,
        mode: 0o700,
      });

      const phaseA = await this.runGit(
        job,
        [
          "-c",
          "protocol.allow=never",
          "-c",
          "protocol.https.allow=always",
          "-c",
          "protocol.ssh.allow=always",
          "-c",
          "credential.interactive=false",
          "-c",
          "http.followRedirects=false",
          "-c",
          "http.lowSpeedLimit=1000",
          "-c",
          "http.lowSpeedTime=60",
          "-c",
          "transfer.fsckObjects=true",
          "-c",
          "submodule.recurse=false",
          "-c",
          "color.ui=false",
          "clone",
          "--no-checkout",
          "--no-recurse-submodules",
          `--template=${templateDir}`,
          "--progress",
          "--",
          execution.url,
          repoDir,
        ],
        this.phaseAEnv(
          execution.allowFileProtocol === true,
          source.kind === "ssh",
        ),
        this.neutralGitCwd(),
      );
      if (job.cancelRequested || this.stopping) {
        this.markCancelled(
          job,
          "Clone cancelled; no destination was published.",
        );
        return;
      }
      if (phaseA.timedOut) throw new Error("Clone timed out");
      if (phaseA.code !== 0)
        throw new Error(`Clone failed: ${this.diagnostic(phaseA.stderr)}`);

      job.dto.progress = clonePhase(95, "materializing");
      job.dto.detail =
        "Materializing the working tree without repository configuration.";
      job.dto.updatedAt = new Date().toISOString();
      await this.persist();

      if (this.afterPhaseA) await this.afterPhaseA(repoDir);
      const restoreConfig = await this.sanitizeGitConfig(repoDir, jobHome);
      let phaseB: { code: number | null; stderr: string; timedOut: boolean };
      try {
        phaseB = await this.runGit(
          job,
          [
            "-C",
            repoDir,
            "-c",
            "protocol.allow=never",
            `-c`,
            `core.hooksPath=${hooksDir}`,
            "-c",
            "core.autocrlf=false",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "color.ui=false",
            "checkout",
            "HEAD",
            "--",
            "../index",
          ],
          this.phaseBEnv(jobHome),
          stage,
        );
      } finally {
        await restoreConfig();
      }
      if (job.cancelRequested || this.stopping) {
        this.markCancelled(
          job,
          "Clone cancelled; no destination was published.",
        );
        return;
      }
      if (phaseB.timedOut)
        throw new Error("Materializing the worktree timed out");
      if (phaseB.code !== 0)
        throw new Error(
          `Materializing the worktree failed: ${this.diagnostic(phaseB.stderr)}`,
        );

      // Recheck and reserve the exact destination immediately before publish.
      const destinationCheck = await this.inspectDestination(root, path, false);
      if (!destinationCheck.empty)
        throw new ApiError(
          409,
          "Clone destination became occupied before publish",
        );
      job.dto.state = "checkpointing";
      job.dto.progress = clonePhase(98, "checkpointing");
      job.dto.detail =
        "Publishing the clone and creating its initial checkpoint.";
      job.dto.updatedAt = new Date().toISOString();
      await this.persist();
      if (job.cancelRequested || this.stopping) {
        this.markCancelled(
          job,
          "Clone cancelled; no destination was published.",
        );
        return;
      }

      await this.publish(
        job.dto.workspaceId,
        { cause: "repository:clone", actor: "user", label: path },
        async () => {
          await this.inspectDestination(root, path, false);
          await fs.rename(repoDir, destination);
          published = true;
          job.dto.destination = "visible";
          const repository = await this.repositories.addPublishedClone(
            job.dto.workspaceId,
            path,
          );
          job.dto.repositoryId = repository.id;
          return repository;
        },
      );

      await this.removeStage(job, stage);
      stage = null;
      if (job.dto.repositoryId)
        await this.repositories.setProtected(job.dto.repositoryId, true);

      if (job.cancelRequested || this.stopping) {
        job.dto.state = "cancelled";
        job.dto.protection = "protected";
        job.dto.retryable = false;
        job.dto.progress = null;
        job.dto.detail =
          "The clone was published and checkpointed before cancellation completed. The repository contents were not deleted.";
        job.dto.updatedAt = new Date().toISOString();
        await this.persist();
        return;
      }
      job.dto.state = "ready";
      job.dto.protection = "protected";
      job.dto.retryable = false;
      job.dto.progress = null;
      job.dto.detail =
        "Clone completed and the initial checkpoint is protected.";
      job.dto.updatedAt = new Date().toISOString();
      await this.persist();
    } catch (error) {
      if (stage) {
        await this.removeStage(job, stage).catch(() => {});
        stage = null;
      }
      job.dto.updatedAt = new Date().toISOString();
      job.dto.progress = null;
      if (job.cancelRequested) {
        if (published) {
          job.dto.state = "cancelled";
          job.dto.protection = "none";
          job.dto.retryable = true;
          job.dto.destination = "visible";
          job.dto.detail =
            "The clone was published, but cancellation interrupted its initial checkpoint. The visible repository is unprotected; retry protection.";
        } else {
          this.markCancelled(
            job,
            "Clone cancelled; no destination was published.",
          );
          return;
        }
      } else if (published) {
        job.dto.state = "failed";
        job.dto.protection = "none";
        job.dto.retryable = true;
        job.dto.destination = "visible";
        job.dto.detail = boundedDetail(
          `The clone is visible, but its initial checkpoint failed. The repository is unprotected; retry to create the checkpoint. ${errorMessage(error)}`,
        );
      } else {
        job.dto.state = "failed";
        job.dto.protection = "none";
        job.dto.retryable = false;
        job.dto.destination = "absent";
        job.dto.detail = boundedDetail(errorMessage(error));
      }
      await this.persist();
    } finally {
      if (stage) await this.removeStage(job, stage).catch(() => {});
      this.releaseReservation(job);
    }
  }

  private markCancelled(job: InternalJob, detail: string): void {
    job.dto.state = "cancelled";
    job.dto.protection = "none";
    job.dto.retryable = false;
    job.dto.destination = "absent";
    job.dto.progress = null;
    job.dto.detail = detail;
    job.dto.updatedAt = new Date().toISOString();
  }

  private releaseReservation(job: InternalJob): void {
    if (job.reserved) this.reserved.delete(job.reserved);
    job.reserved = null;
  }

  private beginOperation(): () => void {
    let finish!: () => void;
    const operation = new Promise<void>((resolve) => {
      finish = resolve;
    });
    this.operations.add(operation);
    return () => {
      this.operations.delete(operation);
      finish();
    };
  }

  private withStartLock<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.startChain;
    let release!: () => void;
    this.startChain = new Promise<void>((resolve) => {
      release = resolve;
    });
    return previous
      .catch(() => {})
      .then(task)
      .finally(release);
  }

  private async createStage(
    job: InternalJob,
    root: string,
    path: string,
    destination: string,
  ): Promise<string> {
    const canonicalRoot = await fs.realpath(root);
    const stageName = `${STAGE_PREFIX}${job.dto.id}`;
    const stage = join(canonicalRoot, stageName);
    const token = randomUUID();
    const record: StageRecord = {
      jobId: job.dto.id,
      workspaceId: job.dto.workspaceId,
      root: canonicalRoot,
      stageName,
      token,
      createdAt: job.dto.createdAt,
    };
    // Durable ownership lives outside workspace content before the directory
    // is created, so a marker alone can never authorize deletion.
    await this.writeStageRecord(record);
    let created = false;
    try {
      await fs.mkdir(stage, { mode: 0o700 });
      created = true;
      await fs.writeFile(
        join(stage, ".owner"),
        JSON.stringify(
          {
            jobId: job.dto.id,
            token,
            workspaceId: job.dto.workspaceId,
            root: canonicalRoot,
            destRel: path,
            destination,
            createdAt: job.dto.createdAt,
          },
          null,
          2,
        ) + "\n",
        { mode: 0o600 },
      );
      job.stageToken = token;
    } catch (error) {
      if (created) {
        // Only a directory this invocation exclusively created may be
        // considered for cleanup, and only with a matching owner marker.
        await this.removeStage(job, stage).catch(() => {});
      } else {
        // An EEXIST/symlink/other path predates this invocation: never delete
        // its bytes merely because we reserved the name.
        await this.deleteStageRecord(job.dto.id).catch(() => {});
      }
      throw error;
    }
    return stage;
  }

  /** Delete only a stage proven owned by this job and still inside its root. */
  private async removeStage(job: InternalJob, stage: string): Promise<void> {
    try {
      await this.removeStageRecorded(job.dto.id, stage);
    } finally {
      await this.deleteStageRecord(job.dto.id);
      job.stageToken = null;
    }
  }

  private async removeStageRecorded(
    jobId: string,
    stage: string,
  ): Promise<void> {
    const record = this.stageRecords.get(jobId);
    if (!record || !this.jobs.has(jobId)) return;
    if (record.stageName !== `${STAGE_PREFIX}${record.jobId}`) return;
    if (basename(stage) !== record.stageName) return;
    const root = this.workspaces.get(record.workspaceId).root;
    const canonicalRoot = await fs.realpath(root).catch(() => resolve(root));
    if (canonicalRoot !== record.root) return;
    const expected = join(canonicalRoot, record.stageName);
    const stat = await fs.lstat(expected).catch(() => null);
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) return;
    let owner: { jobId?: unknown; token?: unknown };
    try {
      owner = JSON.parse(
        await fs.readFile(join(expected, ".owner"), "utf8"),
      ) as { jobId?: unknown; token?: unknown };
    } catch {
      return;
    }
    if (owner.jobId !== record.jobId || owner.token !== record.token) return;
    const canonicalStage = await fs.realpath(expected).catch(() => expected);
    if (canonicalStage !== expected) return;
    await fs.rm(expected, { recursive: true, force: true });
  }

  private async cleanupOrphanStages(): Promise<void> {
    for (const record of [...this.stageRecords.values()]) {
      try {
        await this.removeStageRecorded(
          record.jobId,
          join(record.root, record.stageName),
        );
      } catch {
        // Ambiguous/unreadable ownership is preserved, never guessed.
      }
      // Drop only records whose directory no longer exists at all.
      try {
        await fs.lstat(join(record.root, record.stageName));
      } catch {
        await this.deleteStageRecord(record.jobId).catch(() => {});
      }
    }
  }

  private async destinationExists(
    workspaceId: string,
    path: string,
  ): Promise<boolean> {
    try {
      const root = this.workspaces.get(workspaceId).root;
      const stat = await fs.lstat(join(root, ...path.split("/")));
      return stat.isDirectory();
    } catch {
      return false;
    }
  }

  private async inspectDestination(
    root: string,
    path: string,
    createParents: boolean,
  ): Promise<{ destination: string; canonical: string; empty: boolean }> {
    const canonicalRoot = await fs.realpath(root);
    const segments = path.split("/");
    let current = canonicalRoot;
    for (let index = 0; index < segments.length; index++) {
      const segment = segments[index];
      current = join(current, segment);
      let stat;
      try {
        stat = await fs.lstat(current);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        if (index === segments.length - 1) {
          if (createParents)
            await fs.mkdir(join(current, ".."), { recursive: true });
          return {
            destination: current,
            canonical: join(await fs.realpath(join(current, "..")), segment),
            empty: true,
          };
        }
        if (!createParents)
          throw new ApiError(409, "Clone destination parent disappeared");
        await fs.mkdir(current, { recursive: true });
        continue;
      }
      if (stat.isSymbolicLink())
        throw new ApiError(400, "Clone destination cannot contain symlinks");
      if (index === segments.length - 1) {
        if (!stat.isDirectory())
          throw new ApiError(409, "Clone destination must be a directory");
        const entries = await fs.readdir(current);
        if (entries.length > 0)
          throw new ApiError(409, "Clone destination must be empty");
        return {
          destination: current,
          canonical: await fs.realpath(current),
          empty: true,
        };
      }
      if (!stat.isDirectory())
        throw new ApiError(400, "Clone destination parent is not a directory");
    }
    throw new ApiError(400, "Clone destination is invalid");
  }

  private async assertVisibleRepository(destination: string): Promise<void> {
    const stat = await fs.lstat(destination);
    if (stat.isSymbolicLink() || !stat.isDirectory())
      throw new ApiError(
        409,
        "The visible clone destination is not a directory",
      );
    if (!(await detectRepository(destination)))
      throw new ApiError(
        409,
        "The visible destination is not a Git repository",
      );
  }

  private phaseAEnv(
    allowFileProtocol: boolean,
    needsSsh: boolean,
  ): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {
      PATH: this.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
      HOME: this.env.HOME ?? "",
      LANG: "C.UTF-8",
      GIT_TERMINAL_PROMPT: "0",
      GIT_ALLOW_PROTOCOL: allowFileProtocol ? "https:ssh:file" : "https:ssh",
      GIT_PROTOCOL_FROM_USER: "0",
      GIT_LFS_SKIP_SMUDGE: "1",
      GIT_OPTIONAL_LOCKS: "0",
      NO_COLOR: "1",
      SSH_ASKPASS_REQUIRE: "never",
    };
    // Compose an SSH command only for SSH clones; HTTPS must not execute the
    // host git binary merely to look up unrelated config.
    if (needsSsh || this.env.GIT_SSH_COMMAND || this.env.GIT_SSH)
      env.GIT_SSH_COMMAND = this.composeSshCommand();
    for (const name of [
      "USER",
      "LOGNAME",
      "GIT_SSL_CAINFO",
      "SSH_AUTH_SOCK",
    ] as const)
      if (this.env[name]) env[name] = this.env[name];
    return env;
  }

  private phaseBEnv(jobHome: string): NodeJS.ProcessEnv {
    return {
      PATH: this.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
      HOME: jobHome,
      XDG_CONFIG_HOME: join(jobHome, ".config"),
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0",
      GIT_OPTIONAL_LOCKS: "0",
      GIT_ALLOW_PROTOCOL: "",
      NO_COLOR: "1",
      LC_ALL: "C",
      LANG: "C",
    };
  }

  /** Preserve host SSH auth but force noninteractive host-key handling. */
  private composeSshCommand(): string {
    return resolveHostSshCommand(this.gitBin, this.env);
  }

  private neutralGitCwd(): string {
    return sep === "/" ? "/" : homedir();
  }

  private async sanitizeGitConfig(
    repoDir: string,
    jobHome: string,
  ): Promise<() => Promise<void>> {
    const configPath = join(repoDir, ".git", "config");
    const original = await fs.readFile(configPath);
    const mode = (await fs.stat(configPath)).mode & 0o777;
    const read = (key: string): string | null => {
      try {
        const result = spawnSync(
          this.gitBin,
          ["config", "--local", "--no-includes", "--get", key],
          {
            cwd: repoDir,
            env: this.phaseBEnv(jobHome),
            encoding: "utf8",
            timeout: 2_000,
            stdio: ["ignore", "pipe", "ignore"],
          },
        );
        const value = result.stdout?.trim();
        return result.status === 0 && value ? value : null;
      } catch {
        return null;
      }
    };
    const version = read("core.repositoryformatversion") ?? "0";
    if (!/^[01]$/.test(version))
      throw new ApiError(400, "Repository config uses an unsupported format");
    const objectFormat = read("extensions.objectformat");
    if (objectFormat && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(objectFormat))
      throw new ApiError(400, "Repository object format is invalid");
    const refStorage = read("extensions.refstorage");
    if (refStorage && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(refStorage))
      throw new ApiError(400, "Repository ref storage is invalid");
    const bool = (key: string): string | null => {
      const value = read(key);
      return value === "true" || value === "false" ? value : null;
    };
    const lines = [
      "[core]",
      `\trepositoryformatversion = ${version}`,
      "\tbare = false",
      "\tlogallrefupdates = true",
    ];
    for (const key of [
      "filemode",
      "symlinks",
      "ignorecase",
      "precomposeunicode",
    ]) {
      const value = bool(key);
      if (value) lines.push(`\t${key} = ${value}`);
    }
    if (objectFormat || refStorage) {
      lines.push("[extensions]");
      if (objectFormat) lines.push(`\tobjectformat = ${objectFormat}`);
      if (refStorage) lines.push(`\trefstorage = ${refStorage}`);
    }
    await fs.writeFile(configPath, lines.join("\n") + "\n", { mode });
    return async () => {
      await fs.writeFile(configPath, original, { mode });
    };
  }

  private runGit(
    job: InternalJob,
    args: string[],
    env: NodeJS.ProcessEnv,
    cwd: string,
  ): Promise<{ code: number | null; stderr: string; timedOut: boolean }> {
    return new Promise((resolvePromise, reject) => {
      if (job.cancelRequested || this.stopping) {
        resolvePromise({ code: null, stderr: "", timedOut: false });
        return;
      }
      let child: ChildProcess;
      try {
        child = spawn(this.gitBin, args, {
          cwd,
          env,
          detached: process.platform !== "win32",
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (error) {
        reject(error);
        return;
      }
      job.child = child;
      const chunks: Buffer[] = [];
      let size = 0;
      const progress = new BoundedLineBuffer();
      child.stdout?.resume();
      child.stderr?.on("data", (chunk: Buffer) => {
        if (size < MAX_DIAGNOSTIC_BYTES) {
          const remaining = MAX_DIAGNOSTIC_BYTES - size;
          const slice = chunk.subarray(0, remaining);
          chunks.push(slice);
          size += slice.length;
        }
        const lines = progress.push(chunk.toString("utf8"));
        for (const line of lines) {
          const match =
            /(?:Receiving objects|Resolving deltas|Counting objects):\s+(\d+)%/.exec(
              line,
            );
          if (match) {
            const percent = Math.min(94, Math.max(2, Number(match[1]) * 0.94));
            job.dto.progress = clonePhase(percent, "receiving");
            job.dto.detail = `Receiving repository objects (${match[1]}%).`;
            job.dto.updatedAt = new Date().toISOString();
          }
        }
      });
      let settled = false;
      let timeout: NodeJS.Timeout | null = null;
      const finish = (code: number | null) => {
        if (settled) return;
        settled = true;
        if (timeout) clearTimeout(timeout);
        job.child = null;
        resolvePromise({
          code,
          stderr: Buffer.concat(chunks).toString("utf8"),
          timedOut: job.timedOut,
        });
      };
      timeout = setTimeout(() => {
        if (settled) return;
        job.timedOut = true;
        this.terminate(job);
      }, this.timeoutMs);
      timeout.unref?.();
      job.child.once("error", (error) => {
        if (settled) return;
        settled = true;
        if (timeout) clearTimeout(timeout);
        job.child = null;
        reject(error);
      });
      job.child.once("close", (code) => finish(code));
    });
  }

  private terminate(job: InternalJob): void {
    const child = job.child;
    const pid = child?.pid;
    if (!child || !pid) return;
    const signalGroup = (signal: NodeJS.Signals) => {
      try {
        process.kill(-pid, signal);
      } catch {
        try {
          child.kill(signal);
        } catch {
          // Already gone.
        }
      }
    };
    signalGroup("SIGTERM");
    const timer = setTimeout(() => signalGroup("SIGKILL"), this.killGraceMs);
    timer.unref?.();
  }

  private diagnostic(stderr: string): string {
    const redacted = redactDiagnostics(stderr).trim();
    return redacted || "Git exited without a diagnostic";
  }

  private async persist(): Promise<void> {
    const write = async () => {
      const jobs = [...this.jobs.values()]
        .map((job) => job.dto)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, MAX_JOBS);
      const body: StoredJobs = { version: JOB_VERSION, jobs };
      const file = this.storageFile();
      await fs.mkdir(join(this.dataRoot, "state"), { recursive: true });
      const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
      try {
        await fs.writeFile(temp, JSON.stringify(body, null, 2) + "\n", {
          mode: 0o600,
        });
        await fs.rename(temp, file);
      } finally {
        await fs.rm(temp, { force: true });
      }
    };
    const next = this.writeChain.catch(() => {}).then(write);
    this.writeChain = next;
    return next;
  }

  private async loadStageRecords(): Promise<void> {
    this.stageRecords.clear();
    let raw: string;
    try {
      raw = await fs.readFile(this.stagesFile(), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      throw e;
    }
    let stored: StoredStages;
    try {
      stored = JSON.parse(raw) as StoredStages;
    } catch {
      throw new ApiError(500, "Clone stage ownership data is invalid");
    }
    if (stored?.version !== STAGES_VERSION || !Array.isArray(stored.stages))
      throw new ApiError(500, "Clone stage ownership data is invalid");
    for (const value of stored.stages) {
      const record = value as Partial<StageRecord> | null;
      if (
        !record ||
        typeof record.jobId !== "string" ||
        !record.jobId ||
        typeof record.workspaceId !== "string" ||
        typeof record.root !== "string" ||
        !isAbsolute(record.root) ||
        typeof record.stageName !== "string" ||
        record.stageName !== `${STAGE_PREFIX}${record.jobId}` ||
        basename(record.stageName) !== record.stageName ||
        typeof record.token !== "string" ||
        !record.token ||
        typeof record.createdAt !== "string"
      )
        throw new ApiError(500, "Clone stage ownership data is invalid");
      if (this.stageRecords.has(record.jobId))
        throw new ApiError(
          500,
          "Clone stage ownership data has duplicate jobs",
        );
      this.stageRecords.set(record.jobId, { ...(record as StageRecord) });
    }
  }

  private async writeStageRecord(record: StageRecord): Promise<void> {
    this.stageRecords.set(record.jobId, record);
    try {
      await this.persistStageRecords();
    } catch (error) {
      this.stageRecords.delete(record.jobId);
      throw error;
    }
  }

  private async deleteStageRecord(jobId: string): Promise<void> {
    if (!this.stageRecords.delete(jobId)) return;
    await this.persistStageRecords();
  }

  private persistStageRecords(): Promise<void> {
    const write = async () => {
      const body: StoredStages = {
        version: STAGES_VERSION,
        stages: [...this.stageRecords.values()],
      };
      const file = this.stagesFile();
      await fs.mkdir(join(this.dataRoot, "state"), { recursive: true });
      const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
      try {
        await fs.writeFile(temp, JSON.stringify(body, null, 2) + "\n", {
          mode: 0o600,
        });
        await fs.rename(temp, file);
      } finally {
        await fs.rm(temp, { force: true });
      }
    };
    const next = this.stageWriteChain.catch(() => {}).then(write);
    this.stageWriteChain = next;
    return next;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
