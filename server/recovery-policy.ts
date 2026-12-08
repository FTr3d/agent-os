import { promises as fs } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { RecoveryPolicy } from "../shared/types.js";
import {
  RECOVERY_DEFAULT_EXCLUSIONS,
  RECOVERY_IMMUTABLE_EXCLUSIONS,
  RECOVERY_OBSERVATION_LIMITATIONS,
} from "./workspace.js";

const POLICY_VERSION = 1;
const POLICY_FILE = "recovery-policy.json";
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
};

type PolicyFile = {
  version: 1;
  workspaces: Record<string, StoredPolicy>;
};

const EMPTY_POLICY: StoredPolicy = {
  includes: [],
  updatedAt: null,
  reviewed: false,
};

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
      typeof entry.reviewed !== "boolean"
    )
      throw new RecoveryPolicyError(
        503,
        "Recovery policy file has an invalid shape",
      );
    workspaces[id] = {
      includes: entry.includes,
      updatedAt: entry.updatedAt,
      reviewed: entry.reviewed,
    };
  }
  return { version: POLICY_VERSION, workspaces };
}

/**
 * App-private, per-workspace include overrides. Missing files mean documented
 * defaults; corrupt files fail closed rather than silently widening capture.
 */
export class RecoveryPolicyStore {
  constructor(
    private readonly dataRoot: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private file(): string {
    return join(resolve(this.dataRoot), "state", POLICY_FILE);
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

  private async writeAll(file: PolicyFile): Promise<void> {
    const target = this.file();
    await fs.mkdir(dirname(target), { recursive: true, mode: 0o700 });
    const temp = `${target}.${process.pid}.tmp`;
    await fs.writeFile(temp, JSON.stringify(file, null, 2) + "\n", {
      mode: 0o600,
    });
    await fs.rename(temp, target);
  }

  async get(workspaceId: string): Promise<StoredPolicy> {
    return (await this.readAll()).workspaces[workspaceId] ?? { ...EMPTY_POLICY };
  }

  async includes(workspaceId: string): Promise<string[]> {
    return (await this.get(workspaceId)).includes;
  }

  /** Persist the documented defaults once, before the first capture attempt. */
  async ensure(workspaceId: string): Promise<StoredPolicy> {
    const file = await this.readAll();
    if (file.workspaces[workspaceId]) return file.workspaces[workspaceId];
    file.workspaces[workspaceId] = { ...EMPTY_POLICY };
    await this.writeAll(file);
    return file.workspaces[workspaceId];
  }

  async update(workspaceId: string, input: unknown): Promise<StoredPolicy> {
    const includes = validateRecoveryIncludes(input);
    const file = await this.readAll();
    const next: StoredPolicy = {
      includes,
      updatedAt: this.now().toISOString(),
      reviewed: true,
    };
    file.workspaces[workspaceId] = next;
    await this.writeAll(file);
    return next;
  }

  async policy(workspaceId: string): Promise<RecoveryPolicy> {
    const stored = await this.get(workspaceId);
    return {
      workspaceId,
      includes: stored.includes,
      updatedAt: stored.updatedAt,
      reviewed: stored.reviewed,
      defaultExclusions: [...RECOVERY_DEFAULT_EXCLUSIONS],
      immutableExclusions: [...RECOVERY_IMMUTABLE_EXCLUSIONS],
      limitations: [...RECOVERY_OBSERVATION_LIMITATIONS],
    };
  }
}
