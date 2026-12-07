import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import type {
  CloneJob,
  CloneJobState,
  CloneProgress,
  Repository,
} from "../shared/types.js";
import { ApiError } from "./files.js";
import type { WorkspaceRegistry } from "./files.js";
import type { Repositories } from "./repositories.js";
import {
  detectRepository,
  normalizeWorkspaceRelativePath,
} from "./repositories.js";
import type { Recovery, RecoveryIntent } from "./recovery.js";

const MAX_URL_LENGTH = 2048;
const MAX_DIAGNOSTIC_BYTES = 16 * 1024;
const MAX_DETAIL = 600;
const MAX_JOBS = 200;
const STAGE_PREFIX = ".agent-os-clone-";
const JOB_VERSION = 1;

type StoredJobs = {
  version: 1;
  jobs: CloneJob[];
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
    .every((segment) => segment !== "" && segment !== "." && segment !== ".." && !segment.startsWith("-"));
}

/**
 * Pure transport allowlist. The public route only accepts HTTPS or SSH; even a
 * test-injected local transport cannot turn a file/ext/git URL into a request.
 */
export function parseCloneUrl(input: unknown): CloneSource {
  if (typeof input !== "string" || !input.trim())
    throw inputError("Clone URL is required");
  if (input.length > MAX_URL_LENGTH)
    throw inputError("Clone URL is too long");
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
  const scp = /^(?:([A-Za-z0-9._-]+)@)?([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?):(.+)$/.exec(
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
  text = text.replace(
    /\b([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^\s/@]+@/g,
    "$1***@",
  );
  text = text.replace(
    /(authorization\s*:\s*(?:basic|bearer)\s+)\S+/gi,
    "$1***",
  );
  text = text.replace(
    /((?:password|passwd|token|secret|bearer|access_token|signature|sig|x-amz-[A-Za-z0-9-]+)\s*[=:]\s*)[^\s&]+/gi,
    "$1***",
  );
  text = text.replace(/([?&](?:access_token|token|sig|signature|x-amz-[A-Za-z0-9-]+)=)[^&\s]+/gi, "$1***");
  text = text.replace(/\b(?:gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,}|glpat-[A-Za-z0-9_-]{8,}|xox[baprs]-[A-Za-z0-9-]{8,}|AKIA[0-9A-Z]{16})\b/g, "***");
  const buffer = Buffer.from(text, "utf8");
  if (buffer.length <= MAX_DIAGNOSTIC_BYTES) return buffer.toString("utf8");
  return buffer.subarray(0, MAX_DIAGNOSTIC_BYTES).toString("utf8");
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
export type CloneTransportHook = (
  source: CloneSource,
) => {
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
};

type InternalJob = {
  dto: CloneJob;
  child: ChildProcess | null;
  cancelRequested: boolean;
  timedOut: boolean;
  done: Promise<void> | null;
  reserved: string | null;
  stage: string | null;
};

function clonePhase(percent: number, phase: CloneProgress["phase"]): CloneProgress {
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
  gitBin: string;
  private readonly timeoutMs: number;
  private readonly killGraceMs: number;
  private readonly jobs = new Map<string, InternalJob>();
  private readonly reserved = new Set<string>();
  private writeChain: Promise<void> = Promise.resolve();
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
        });
      }
    }

    // In-flight jobs cannot survive a process restart: mark them failed and
    // report whether their bytes are already visible.
    for (const job of this.jobs.values()) {
      if (
        job.dto.state !== "queued" &&
        job.dto.state !== "running" &&
        job.dto.state !== "checkpointing"
      )
        continue;
      const exists = await this.destinationExists(job.dto.workspaceId, job.dto.path);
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
    if (this.stopping)
      throw new ApiError(503, "The service is shutting down");
    if (input === null || typeof input !== "object")
      throw new ApiError(400, "JSON object required");
    const source = parseCloneUrl(input.url);
    const workspace = this.workspaces.get(input.workspaceId);
    const path = normalizeWorkspaceRelativePath(input.path);
    if (path === ".")
      throw new ApiError(400, "Choose a new or empty folder inside the workspace");

    return this.withStartLock(async () => {
      const destination = await this.inspectDestination(workspace.root, path, true);
      if (this.reserved.has(destination.canonical))
        throw new ApiError(409, "A clone is already reserved for this destination");
      if (!destination.empty)
        throw new ApiError(409, "Clone destination must be new or an empty folder");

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
      };
      const queued = copyJob(job.dto);
      this.reserved.add(destination.canonical);
      this.jobs.set(job.dto.id, job);
      await this.persist();
      job.done = this.run(job, source, workspace.root, path, destination.destination).catch(
        () => {},
      );
      return queued;
    });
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
    if (
      job.dto.state !== "failed" ||
      !job.dto.retryable ||
      job.dto.destination !== "visible"
    )
      throw new ApiError(409, "This clone job cannot be retried");
    const workspace = this.workspaces.get(job.dto.workspaceId);
    const destination = join(workspace.root, ...job.dto.path.split("/"));
    await this.assertVisibleRepository(destination);
    job.dto.state = "checkpointing";
    job.dto.detail = "Creating the initial checkpoint for the visible repository.";
    job.dto.progress = clonePhase(98, "checkpointing");
    job.dto.updatedAt = new Date().toISOString();
    await this.persist();
    try {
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
      job.dto.detail = "The visible repository is now checkpointed and protected.";
      job.dto.updatedAt = new Date().toISOString();
    } catch (error) {
      job.dto.state = "failed";
      job.dto.protection = "none";
      job.dto.retryable = true;
      job.dto.progress = null;
      job.dto.detail = boundedDetail(
        `The checkpoint retry failed. The repository remains visible and unprotected. ${errorMessage(error)}`,
      );
      job.dto.updatedAt = new Date().toISOString();
    }
    await this.persist();
    return copyJob(job.dto);
  }

  /** Terminate every child process group; used by graceful shutdown. */
  async stop(): Promise<void> {
    this.stopping = true;
    const running = [...this.jobs.values()].filter((job) => job.child);
    for (const job of running) {
      job.cancelRequested = true;
      this.terminate(job);
    }
    await Promise.allSettled(
      running.map((job) => job.done ?? Promise.resolve()),
    );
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
      if (job.cancelRequested) {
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
      const repoDir = join(stage, "repo");
      const templateDir = join(stage, "template");
      const hooksDir = join(stage, "hooks");
      const jobHome = join(stage, "home");
      await fs.mkdir(templateDir, { mode: 0o700 });
      await fs.mkdir(hooksDir, { mode: 0o700 });
      await fs.mkdir(join(jobHome, ".config"), { recursive: true, mode: 0o700 });

      const phaseA = await this.runGit(
        job,
        [
          "-c", "protocol.allow=never",
          "-c", "protocol.https.allow=always",
          "-c", "protocol.ssh.allow=always",
          "-c", "credential.interactive=false",
          "-c", "http.followRedirects=false",
          "-c", "http.lowSpeedLimit=1000",
          "-c", "http.lowSpeedTime=60",
          "-c", "transfer.fsckObjects=true",
          "-c", "submodule.recurse=false",
          "-c", "color.ui=false",
          "clone",
          "--no-checkout",
          "--no-recurse-submodules",
          `--template=${templateDir}`,
          "--progress",
          "--",
          execution.url,
          repoDir,
        ],
        this.phaseAEnv(execution.allowFileProtocol === true, source.kind === "ssh"),
        stage,
      );
      if (job.cancelRequested) {
        this.markCancelled(job, "Clone cancelled; no destination was published.");
        return;
      }
      if (phaseA.timedOut) throw new Error("Clone timed out");
      if (phaseA.code !== 0)
        throw new Error(
          `Clone failed: ${this.diagnostic(phaseA.stderr)}`,
        );

      job.dto.progress = clonePhase(95, "materializing");
      job.dto.detail = "Materializing the working tree without repository configuration.";
      job.dto.updatedAt = new Date().toISOString();
      await this.persist();

      const phaseB = await this.runGit(
        job,
        [
          "-C", repoDir,
          "-c", "protocol.allow=never",
          `-c`, `core.hooksPath=${hooksDir}`,
          "-c", "core.autocrlf=false",
          "-c", "core.fsmonitor=false",
          "-c", "color.ui=false",
          "checkout",
          "HEAD",
          "--",
          ".",
        ],
        this.phaseBEnv(jobHome),
        stage,
      );
      if (job.cancelRequested) {
        this.markCancelled(job, "Clone cancelled; no destination was published.");
        return;
      }
      if (phaseB.timedOut) throw new Error("Materializing the worktree timed out");
      if (phaseB.code !== 0)
        throw new Error(
          `Materializing the worktree failed: ${this.diagnostic(phaseB.stderr)}`,
        );

      // Recheck and reserve the exact destination immediately before publish.
      const destinationCheck = await this.inspectDestination(root, path, false);
      if (!destinationCheck.empty)
        throw new ApiError(409, "Clone destination became occupied before publish");
      job.dto.state = "checkpointing";
      job.dto.progress = clonePhase(98, "checkpointing");
      job.dto.detail = "Publishing the clone and creating its initial checkpoint.";
      job.dto.updatedAt = new Date().toISOString();
      await this.persist();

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

      if (job.cancelRequested) {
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
      job.dto.detail = "Clone completed and the initial checkpoint is protected.";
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
          this.markCancelled(job, "Clone cancelled; no destination was published.");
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
    const stage = join(canonicalRoot, `${STAGE_PREFIX}${job.dto.id}`);
    await fs.mkdir(stage, { mode: 0o700 });
    try {
      await fs.writeFile(
        join(stage, ".owner"),
        JSON.stringify(
          {
            jobId: job.dto.id,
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
    } catch (error) {
      await fs.rm(stage, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
    return stage;
  }

  /** Delete only a stage proven owned by this job and still inside its root. */
  private async removeStage(job: InternalJob, stage: string): Promise<void> {
    let owner: { jobId?: unknown; root?: unknown };
    try {
      owner = JSON.parse(await fs.readFile(join(stage, ".owner"), "utf8")) as {
        jobId?: unknown;
        root?: unknown;
      };
    } catch {
      return;
    }
    if (owner.jobId !== job.dto.id) return;
    const root = this.workspaces.get(job.dto.workspaceId).root;
    const canonicalRoot = await fs.realpath(root).catch(() => resolve(root));
    const canonicalStage = await fs.realpath(stage).catch(() => resolve(stage));
    const rel = relative(canonicalRoot, canonicalStage);
    if (
      !basename(canonicalStage).startsWith(STAGE_PREFIX) ||
      rel === ".." ||
      rel.startsWith(`..${sep}`) ||
      isAbsolute(rel)
    )
      return;
    await fs.rm(canonicalStage, { recursive: true, force: true });
  }

  private async cleanupOrphanStages(): Promise<void> {
    for (const workspace of this.workspaces.list()) {
      let entries;
      try {
        entries = await fs.readdir(workspace.root, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isDirectory() || !entry.name.startsWith(STAGE_PREFIX))
          continue;
        const stage = join(workspace.root, entry.name);
        let owner: { jobId?: unknown; root?: unknown };
        try {
          const stat = await fs.lstat(stage);
          if (stat.isSymbolicLink()) continue;
          owner = JSON.parse(
            await fs.readFile(join(stage, ".owner"), "utf8"),
          ) as { jobId?: unknown; root?: unknown };
        } catch {
          continue;
        }
        if (typeof owner.jobId !== "string" || !owner.jobId) continue;
        const canonicalRoot = await fs.realpath(workspace.root).catch(() =>
          resolve(workspace.root),
        );
        if (typeof owner.root === "string") {
          const ownerRoot = owner.root;
          if (
            (await fs.realpath(ownerRoot).catch(() => resolve(ownerRoot))) !==
            canonicalRoot
          )
            continue;
        }
        const rel = relative(canonicalRoot, stage);
        if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
          continue;
        await fs.rm(stage, { recursive: true, force: true }).catch(() => {});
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
      throw new ApiError(409, "The visible clone destination is not a directory");
    if (!(await detectRepository(destination)))
      throw new ApiError(409, "The visible destination is not a Git repository");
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
    for (const name of ["USER", "LOGNAME", "GIT_SSL_CAINFO", "SSH_AUTH_SOCK"] as const)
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
    let base =
      this.env.GIT_SSH_COMMAND ?? this.env.GIT_SSH ?? null;
    if (!base) {
      try {
        const result = spawnSync(
          this.gitBin,
          ["config", "--get", "core.sshCommand"],
          {
            env: this.env,
            encoding: "utf8",
            timeout: 2_000,
            stdio: ["ignore", "pipe", "ignore"],
          },
        );
        const value = result.stdout?.trim();
        if (result.status === 0 && value) base = value;
      } catch {
        // Host config is optional; plain ssh remains the safe default.
      }
    }
    return `${base ?? "ssh"} -o BatchMode=yes`;
  }

  private runGit(
    job: InternalJob,
    args: string[],
    env: NodeJS.ProcessEnv,
    cwd: string,
  ): Promise<{ code: number | null; stderr: string; timedOut: boolean }> {
    return new Promise((resolvePromise, reject) => {
      if (job.cancelRequested) {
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
      let lineBuffer = "";
      child.stdout?.resume();
      child.stderr?.on("data", (chunk: Buffer) => {
        if (size < MAX_DIAGNOSTIC_BYTES) {
          const remaining = MAX_DIAGNOSTIC_BYTES - size;
          const slice = chunk.subarray(0, remaining);
          chunks.push(slice);
          size += slice.length;
        }
        lineBuffer += chunk.toString("utf8");
        const lines = lineBuffer.split(/\r?\n/);
        lineBuffer = lines.pop() ?? "";
        for (const line of lines) {
          const match = /(?:Receiving objects|Resolving deltas|Counting objects):\s+(\d+)%/.exec(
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
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
