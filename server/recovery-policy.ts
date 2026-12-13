import { promises as fs } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import type { RecoveryPolicy } from "../shared/types.js";
import { DEFAULT_WORKSPACE } from "./workspace.js";
import {
  RECOVERY_DEFAULT_EXCLUSIONS,
  RECOVERY_IMMUTABLE_EXCLUSIONS,
  RECOVERY_OBSERVATION_LIMITATIONS,
} from "./workspace.js";

const POLICY_VERSION = 1;
const POLICY_FILE = "recovery-policy.json";
const REVIEW_DIR = "review";
const MAX_INCLUDES = 64;
const MAX_INCLUDE_LENGTH = 256;
const HARD_SEGMENTS = new Set([".git", ".agent-os", ".agent-os-history"]);

export class RecoveryPolicyError extends Error {
  constructor(
    public status: 400 | 503,
    message: string,
  ) {
    super(message);
    this.name = "RecoveryPolicyError";
  }
}

type StoredPolicy = {
  includes: string[];
  updatedAt: string | null;
  reviewed: boolean;
  reviewedAt: string | null;
  reviewedSignature: string | null;
};

type PolicyFile = {
  version: 1;
  workspaces: Record<string, StoredPolicy>;
};

type ReviewState = "publishing" | "committed" | "revoked" | "uncertain";

/**
 * One durable authority record per workspace. `committed` is the only state
 * that can authorize capture, and it is written last so a failed or in-flight
 * publication always leaves (or creates) a non-committed record.
 */
type ReviewRecord = {
  version: 1;
  workspaceId: string;
  state: ReviewState;
  signature: string | null;
  at: string;
};

/** Stable, path-safe key for a workspace id inside the review directory. */
function reviewKey(workspaceId: string): string {
  return createHash("sha256").update(workspaceId).digest("hex").slice(0, 40);
}

/** Exported so tests can seed the exact durable record the store reads. */
export function recoveryReviewRecordPath(
  dataRoot: string,
  workspaceId: string,
): string {
  return join(resolve(dataRoot), "state", REVIEW_DIR, `${reviewKey(workspaceId)}.json`);
}


const EMPTY_POLICY: StoredPolicy = {
  includes: [],
  updatedAt: null,
  reviewed: false,
  reviewedAt: null,
  reviewedSignature: null,
};

/** Stable identity of the exact effective policy a reviewer accepted. */
export function recoveryPolicySignature(includes: string[]): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        version: POLICY_VERSION,
        includes,
        defaultExclusions: RECOVERY_DEFAULT_EXCLUSIONS,
        immutableExclusions: RECOVERY_IMMUTABLE_EXCLUSIONS,
      }),
    )
    .digest("hex");
}

/**
 * Validate a deliberate include list. Immutable locations and traversal are
 * rejected at the boundary, so capture never relies on a later check alone.
 */
export function validateRecoveryIncludes(input: unknown): string[] {
  if (!Array.isArray(input))
    throw new RecoveryPolicyError(400, "includes must be a list of globs");
  if (input.length > MAX_INCLUDES)
    throw new RecoveryPolicyError(
      400,
      `includes cannot contain more than ${MAX_INCLUDES} globs`,
    );
  const unique = new Set<string>();
  for (const raw of input) {
    if (typeof raw !== "string")
      throw new RecoveryPolicyError(400, "Each include must be text");
    const glob = raw.trim();
    if (!glob || glob.length > MAX_INCLUDE_LENGTH)
      throw new RecoveryPolicyError(
        400,
        `Each include must be 1-${MAX_INCLUDE_LENGTH} characters`,
      );
    if (
      glob.startsWith("/") ||
      glob.includes("\\") ||
      glob.includes(":") ||
      /[\x00-\x1f\x7f]/.test(glob)
    )
      throw new RecoveryPolicyError(
        400,
        "Includes must be workspace-relative globs without control characters",
      );
    const segments = glob.split("/");
    if (
      segments.some(
        (part) =>
          !part ||
          part === "." ||
          part === ".." ||
          HARD_SEGMENTS.has(part.toLowerCase()),
      )
    )
      throw new RecoveryPolicyError(
        400,
        "Includes cannot traverse or target Git metadata, app state or history",
      );
    if (!segments.some((part) => !part.includes("*")))
      throw new RecoveryPolicyError(
        400,
        "An include must name a literal path segment, not only wildcards",
      );
    unique.add(glob);
  }
  return [...unique];
}

function parsePolicyFile(raw: string): PolicyFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new RecoveryPolicyError(503, "Recovery policy file is not valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new RecoveryPolicyError(503, "Recovery policy file has an invalid shape");
  const value = parsed as Partial<PolicyFile>;
  if (value.version !== POLICY_VERSION || !value.workspaces)
    throw new RecoveryPolicyError(
      503,
      "Recovery policy file version is not supported",
    );
  if (
    typeof value.workspaces !== "object" ||
    Array.isArray(value.workspaces)
  )
    throw new RecoveryPolicyError(503, "Recovery policy file has an invalid shape");
  const workspaces: Record<string, StoredPolicy> = {};
  for (const [id, record] of Object.entries(value.workspaces)) {
    if (!record || typeof record !== "object")
      throw new RecoveryPolicyError(
        503,
        "Recovery policy file has an invalid shape",
      );
    const entry = record as Partial<StoredPolicy>;
    if (
      !Array.isArray(entry.includes) ||
      entry.includes.some((item) => typeof item !== "string") ||
      (entry.updatedAt !== null && typeof entry.updatedAt !== "string") ||
      typeof entry.reviewed !== "boolean" ||
      (entry.reviewedAt !== undefined &&
        entry.reviewedAt !== null &&
        typeof entry.reviewedAt !== "string") ||
      (entry.reviewedSignature !== undefined &&
        entry.reviewedSignature !== null &&
        typeof entry.reviewedSignature !== "string")
    )
      throw new RecoveryPolicyError(
        503,
        "Recovery policy file has an invalid shape",
      );
    let includes: string[];
    try {
      includes = validateRecoveryIncludes(entry.includes);
    } catch (error) {
      if (error instanceof RecoveryPolicyError)
        throw new RecoveryPolicyError(
          503,
          `Recovery policy file is invalid: ${error.message}`,
        );
      throw error;
    }
    workspaces[id] = {
      includes,
      updatedAt: entry.updatedAt,
      reviewed: entry.reviewed,
      reviewedAt: entry.reviewedAt ?? null,
      reviewedSignature: entry.reviewedSignature ?? null,
    };
  }
  return { version: POLICY_VERSION, workspaces };
}

function parseReviewRecord(raw: string): ReviewRecord | null {
  try {
    const value = JSON.parse(raw) as Partial<ReviewRecord>;
    if (
      value.version !== 1 ||
      typeof value.workspaceId !== "string" ||
      (value.state !== "publishing" &&
        value.state !== "committed" &&
        value.state !== "revoked" &&
        value.state !== "uncertain") ||
      (value.signature !== null && typeof value.signature !== "string") ||
      typeof value.at !== "string"
    )
      return null;
    return value as ReviewRecord;
  } catch {
    return null;
  }
}

export type RecoveryPolicyHooks = {
  /** Fault injection/test seam after the policy file is renamed into place. */
  afterPolicyWrite?: () => Promise<void>;
};

/**
 * App-private, per-workspace include overrides. Missing files mean documented
 * defaults; corrupt files fail closed rather than silently widening capture.
 * Review publication uses a durable marker: a policy file is not authoritative
 * until a `committed` marker for the same signature is durable.
 */
export class RecoveryPolicyStore {
  private lock: Promise<unknown> = Promise.resolve();
  /** Per-workspace in-memory fences: failed publication, or publication in flight. */
  private readonly uncertain = new Set<string>();
  private readonly publishing = new Set<string>();

  constructor(
    private readonly dataRoot: string,
    private readonly now: () => Date = () => new Date(),
    private readonly hooks: RecoveryPolicyHooks = {},
  ) {}

  private file(): string {
    return join(resolve(this.dataRoot), "state", POLICY_FILE);
  }

  private recordFile(workspaceId: string): string {
    return recoveryReviewRecordPath(this.dataRoot, workspaceId);
  }

  private withLock<T>(task: () => Promise<T>): Promise<T> {
    const next = this.lock.catch(() => {}).then(task);
    this.lock = next.catch(() => {});
    return next;
  }

  private async readAll(): Promise<PolicyFile> {
    let raw: string;
    try {
      raw = await fs.readFile(this.file(), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        return { version: POLICY_VERSION, workspaces: {} };
      throw new RecoveryPolicyError(
        503,
        "Recovery policy is unreadable; capture stays blocked until it is repaired",
      );
    }
    return parsePolicyFile(raw);
  }

  /**
   * Read this workspace's durable authority record. Unreadable or malformed
   * records fail closed (no authority) rather than widening capture.
   */
  private async readRecord(workspaceId: string): Promise<ReviewRecord | null> {
    let raw: string;
    try {
      raw = await fs.readFile(this.recordFile(workspaceId), "utf8");
    } catch {
      return null;
    }
    const record = parseReviewRecord(raw);
    if (!record || record.workspaceId !== workspaceId) return null;
    return record;
  }

  private async writeDurable(target: string, content: string): Promise<void> {
    const directory = dirname(target);
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
    let handle: import("node:fs/promises").FileHandle | null = null;
    try {
      handle = await fs.open(temp, "wx", 0o600);
      await handle.writeFile(content);
      await handle.sync();
      await handle.close();
      handle = null;
      await fs.rename(temp, target);
      const directoryHandle = await fs.open(directory, "r");
      try {
        await directoryHandle.sync();
      } finally {
        await directoryHandle.close();
      }
    } finally {
      if (handle) await handle.close().catch(() => {});
      await fs.rm(temp, { force: true }).catch(() => {});
    }
  }

  private async writeRecord(record: ReviewRecord): Promise<void> {
    await this.writeDurable(
      this.recordFile(record.workspaceId),
      JSON.stringify(record, null, 2) + "\n",
    );
  }

  /**
   * One immutable admission read: the stored policy record, its derived
   * signature, and the durable review decision for that exact signature.
   * Authority never combines values from two different policy versions.
   */
  private async admission(workspaceId: string): Promise<{
    stored: StoredPolicy;
    signature: string;
    reviewed: boolean;
  }> {
    const all = await this.readAll();
    const present = Object.prototype.hasOwnProperty.call(
      all.workspaces,
      workspaceId,
    );
    const stored = all.workspaces[workspaceId] ?? { ...EMPTY_POLICY };
    const signature = recoveryPolicySignature(stored.includes);
    const record = await this.readRecord(workspaceId);
    // A NON-canonical workspace with no policy entry and no review record has
    // never been asked: it carries the documented empty-include default
    // (nothing is captured), exactly what registration seeds. Without this a
    // vault registered by editing state/workspaces.json, or restored from a
    // backup, could never be written to — the review route only ever serves
    // the canonical workspace. The canonical workspace keeps the strict
    // first-run gate: an explicit acknowledge is required before any capture.
    const pristine =
      !present && record === null && workspaceId !== DEFAULT_WORKSPACE.id;
    const reviewed =
      pristine ||
      (!this.uncertain.has(workspaceId) &&
        !this.publishing.has(workspaceId) &&
        stored.reviewed === true &&
        stored.reviewedSignature === signature &&
        record !== null &&
        record.state === "committed" &&
        record.signature === signature);
    return { stored, signature, reviewed };
  }

  async get(workspaceId: string): Promise<StoredPolicy> {
    return (await this.readAll()).workspaces[workspaceId] ?? { ...EMPTY_POLICY };
  }

  async includes(workspaceId: string): Promise<string[]> {
    return (await this.get(workspaceId)).includes;
  }

  /**
   * Atomically admits one capture under the exact reviewed policy snapshot.
   * The returned includes are the same version whose signature was reviewed;
   * callers must not reread policy during the capture.
   */
  async captureSnapshot(workspaceId: string): Promise<{
    reviewed: boolean;
    signature: string;
    includes: string[];
  }> {
    const admitted = await this.admission(workspaceId);
    return {
      reviewed: admitted.reviewed,
      signature: admitted.signature,
      includes: admitted.stored.includes,
    };
  }

  async review(
    workspaceId: string,
  ): Promise<{ reviewed: boolean; signature: string }> {
    const snapshot = await this.captureSnapshot(workspaceId);
    return { reviewed: snapshot.reviewed, signature: snapshot.signature };
  }

  async ensure(workspaceId: string): Promise<StoredPolicy> {
    return this.withLock(async () => {
      const file = await this.readAll();
      if (file.workspaces[workspaceId]) return file.workspaces[workspaceId];
      file.workspaces[workspaceId] = { ...EMPTY_POLICY };
      await this.writeDurable(
        this.file(),
        JSON.stringify(file, null, 2) + "\n",
      );
      return file.workspaces[workspaceId];
    });
  }

  /**
   * A newly registered workspace starts accepted under the documented default
   * policy (no extra includes). The recovery UI only ever loads the canonical
   * workspace, so without this a scoped workspace could never be reviewed and
   * every save in it would stay blocked. This is the same empty-include
   * default the canonical workspace offers on first run, not a widening: no
   * capture path is added, and an explicit later review still replaces it.
   */
  async seedReviewedDefault(workspaceId: string): Promise<void> {
    await this.update(workspaceId, [], true);
  }

  /**
   * Publish a policy and, when acknowledged, its review authority.
   *
   * Contract: authority is only the durable `committed` record for the exact
   * signature. The record is fenced as `publishing`/`revoked` *before* any
   * authority-bearing write, so a crash or failed fsync can never leave a
   * committed record for a policy that was not fully published. A failure at
   * any point (policy write, marker rename/fsync, readback) writes a durable
   * `uncertain` record and raises an in-memory fence, so neither this instance
   * nor a fresh one can authorize from a marker that survived an incomplete
   * publication. Only a later successful explicit retry clears both fences.
   */
  async update(
    workspaceId: string,
    input: unknown,
    acknowledge: boolean,
  ): Promise<StoredPolicy> {
    return this.withLock(async () => {
      const includes = validateRecoveryIncludes(input);
      const file = await this.readAll();
      const signature = recoveryPolicySignature(includes);
      const at = this.now().toISOString();
      const next: StoredPolicy = {
        includes,
        updatedAt: at,
        reviewed: acknowledge === true,
        reviewedAt: acknowledge === true ? at : null,
        reviewedSignature: acknowledge === true ? signature : null,
      };
      this.publishing.add(workspaceId);
      try {
        // Retire any prior committed authority before changing the policy.
        await this.writeRecord({
          version: 1,
          workspaceId,
          state: acknowledge === true ? "publishing" : "revoked",
          signature: acknowledge === true ? signature : null,
          at,
        });
        file.workspaces[workspaceId] = next;
        await this.writeDurable(
          this.file(),
          JSON.stringify(file, null, 2) + "\n",
        );
        await this.hooks.afterPolicyWrite?.();
        if (acknowledge === true) {
          await this.writeRecord({
            version: 1,
            workspaceId,
            state: "committed",
            signature,
            at,
          });
        }
        // Read back through the normal parser; never authorize from local
        // `next`, and never treat an unparsable readback as success.
        const reread = await this.readAll();
        const saved = reread.workspaces[workspaceId];
        if (
          !saved ||
          recoveryPolicySignature(saved.includes) !== signature ||
          saved.reviewed !== (acknowledge === true) ||
          saved.reviewedSignature !== next.reviewedSignature
        )
          throw new Error(
            "policy readback does not match the version that was published",
          );
        this.publishing.delete(workspaceId);
        this.uncertain.delete(workspaceId);
        return saved;
      } catch (error) {
        this.publishing.delete(workspaceId);
        this.uncertain.add(workspaceId);
        // Best effort: make the fence durable so a fresh instance refuses the
        // possibly-visible committed record. If this write also fails, the
        // error says so and this instance stays fenced.
        let fenceDurable = true;
        try {
          await this.writeRecord({
            version: 1,
            workspaceId,
            state: "uncertain",
            signature: null,
            at: this.now().toISOString(),
          });
        } catch {
          fenceDurable = false;
        }
        throw new RecoveryPolicyError(
          503,
          `Recovery policy publication is uncertain and capture stays blocked until an explicit retry succeeds${
            fenceDurable
              ? ""
              : "; the durable uncertainty fence could not be written either"
          }: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
  }

  async policy(workspaceId: string): Promise<RecoveryPolicy> {
    const admitted = await this.admission(workspaceId);
    const stored = admitted.stored;
    return {
      workspaceId,
      includes: stored.includes,
      updatedAt: stored.updatedAt,
      reviewed: admitted.reviewed,
      reviewedAt: admitted.reviewed ? stored.reviewedAt : null,
      signature: admitted.signature,
      reviewRequired: !admitted.reviewed,
      defaultExclusions: [...RECOVERY_DEFAULT_EXCLUSIONS],
      immutableExclusions: [...RECOVERY_IMMUTABLE_EXCLUSIONS],
      limitations: [...RECOVERY_OBSERVATION_LIMITATIONS],
    };
  }
}
