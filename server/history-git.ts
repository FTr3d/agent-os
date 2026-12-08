import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/**
 * The only process boundary that talks to Git. Every call uses an argument
 * array, an explicit bare git-dir, and a fixed environment/config so workspace
 * attributes, user config, filters and hooks cannot influence captured bytes.
 */
export class GitCommandError extends Error {
  constructor(
    public code: string,
    message: string,
    public detail = "",
  ) {
    super(message);
    this.name = "GitCommandError";
  }
}

export type GitTreeEntry = {
  mode: "40000" | "100644" | "100755";
  type: "tree" | "blob";
  oid: string;
  /** Raw filename bytes; NUL and slash are rejected by `writeTree`. */
  name: Buffer;
};

export type GitObjectInfo = { type: string; size: number };

/** Marks an error from the source stream so it is not mistaken for a Git error. */
export class SourceReadFailure extends Error {
  constructor(public readonly original: unknown) {
    super("Source read failed");
    this.name = "SourceReadFailure";
  }
}

type RunOptions = {
  input?: Buffer;
  extraEnv?: NodeJS.ProcessEnv;
  allowCodes?: number[];
  timeoutMs?: number;
  /** Hard stdout ceiling; a larger object is refused as it is produced. */
  maxStdoutBytes?: number;
};

type RunResult = { code: number; stdout: Buffer; stderr: string };

const OBJECT_ID = /^[0-9a-f]{40}$/;

function assertObjectId(value: string, label: string): string {
  if (!OBJECT_ID.test(value))
    throw new GitCommandError(
      "OBJECT_ID_INVALID",
      `${label} is not a SHA-1 object id`,
    );
  return value;
}

function boundedStderr(input: Buffer): string {
  return input.toString("utf8").replace(/\0/g, "").slice(0, 4000);
}

export class HistoryGit {
  readonly storeRoot: string;
  readonly home: string;
  private readonly gitBin: string;
  private readonly timeoutMs: number;

  constructor(
    storeRoot: string,
    options: { gitBin?: string; timeoutMs?: number } = {},
  ) {
    this.storeRoot = storeRoot;
    this.home = join(storeRoot, "git-home");
    this.gitBin = options.gitBin ?? "git";
    this.timeoutMs = options.timeoutMs ?? 120_000;
  }

  private configArgs(): string[] {
    return [
      `--git-dir=${this.storeRoot}`,
      "--no-pager",
      "-c",
      "core.autocrlf=false",
      "-c",
      "core.safecrlf=false",
      "-c",
      "core.fileMode=true",
      "-c",
      "core.symlinks=false",
      "-c",
      "core.fsmonitor=false",
      "-c",
      `core.hooksPath=${join(this.home, "no-hooks")}`,
      "-c",
      "core.logAllRefUpdates=false",
      "-c",
      "gc.auto=0",
      "-c",
      "maintenance.auto=false",
      "-c",
      "core.fsync=all",
      "-c",
      "core.fsyncMethod=fsync",
      "-c",
      "commit.gpgSign=false",
      "-c",
      "protocol.file.allow=never",
      "-c",
      "protocol.ext.allow=never",
    ];
  }

  private env(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
      HOME: this.home,
      XDG_CONFIG_HOME: this.home,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: join(this.home, ".gitconfig"),
      GIT_ATTR_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0",
      GIT_OPTIONAL_LOCKS: "0",
      GIT_PAGER: "cat",
      GIT_AUTHOR_NAME: "Agent OS",
      GIT_AUTHOR_EMAIL: "agent-os@localhost",
      GIT_COMMITTER_NAME: "Agent OS",
      GIT_COMMITTER_EMAIL: "agent-os@localhost",
      LC_ALL: "C",
      LANG: "C",
      ...extra,
    };
    if (process.env.TMPDIR) env.TMPDIR = process.env.TMPDIR;
    return env;
  }

  async ensureHome(): Promise<void> {
    await fs.mkdir(this.home, { recursive: true, mode: 0o700 });
  }

  private runRaw(args: string[], options: RunOptions = {}): Promise<RunResult> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.gitBin, args, {
        cwd: this.home,
        env: this.env(options.extraEnv),
        stdio: ["pipe", "pipe", "pipe"],
      });
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      let settled = false;
      const timeout = setTimeout(() => {
        if (!settled) child.kill("SIGKILL");
      }, options.timeoutMs ?? this.timeoutMs);
      timeout.unref();

      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        fn();
      };

      let stdoutBytes = 0;
      child.stdout.on("data", (chunk: Buffer) => {
        stdoutBytes += chunk.length;
        if (
          options.maxStdoutBytes !== undefined &&
          stdoutBytes > options.maxStdoutBytes
        ) {
          finish(() =>
            reject(
              new GitCommandError(
                "OUTPUT_LIMIT",
                "Git object exceeds the admitted read limit",
              ),
            ),
          );
          child.kill("SIGKILL");
          return;
        }
        stdout.push(chunk);
      });
      child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
      child.on("error", (error) =>
        finish(() =>
          reject(
            new GitCommandError(
              "GIT_UNAVAILABLE",
              `Unable to run ${this.gitBin}`,
              error.message,
            ),
          ),
        ),
      );
      child.on("close", (code, signal) =>
        finish(() =>
          resolve({
            code: code ?? (signal ? 137 : 1),
            stdout: Buffer.concat(stdout),
            stderr: boundedStderr(Buffer.concat(stderr)),
          }),
        ),
      );
      if (options.input) child.stdin.end(options.input);
      else child.stdin.end();
    });
  }

  private async run(args: string[], options: RunOptions = {}): Promise<Buffer> {
    const result = await this.runRaw(this.configArgs().concat(args), options);
    if (result.code !== 0) {
      if (options.allowCodes?.includes(result.code)) return result.stdout;
      throw new GitCommandError(
        "GIT_COMMAND_FAILED",
        `Git command failed (${args[0] ?? "unknown"})`,
        result.stderr,
      );
    }
    return result.stdout;
  }

  /** Create a bare repository at an already-created, empty store root. */
  async initBare(): Promise<void> {
    await this.ensureHome();
    const template = join(this.home, "empty-template");
    await fs.mkdir(template, { recursive: true, mode: 0o700 });
    const result = await this.runRaw(
      [
        "-c",
        `core.hooksPath=${join(this.home, "no-hooks")}`,
        "init",
        "--bare",
        "--quiet",
        `--template=${template}`,
        this.storeRoot,
      ],
      { timeoutMs: this.timeoutMs },
    );
    if (result.code !== 0)
      throw new GitCommandError(
        "STORE_INIT_FAILED",
        "Unable to initialize the private history store",
        result.stderr,
      );
    await this.assertBare();
  }

  async assertBare(): Promise<void> {
    const stdout = await this.run(["rev-parse", "--is-bare-repository"]);
    if (stdout.toString("utf8").trim() !== "true")
      throw new GitCommandError(
        "UNSAFE_STORE",
        "History store is not a bare Git repository",
      );
  }

  /**
   * Stream source bytes into `hash-object` without buffering the whole file.
   * Backpressure is handled by `pipeline`; the caller verifies source
   * stability around the stream and retries on change.
   */
  async hashObjectStream(source: AsyncIterable<Buffer>): Promise<string> {
    const child = spawn(
      this.gitBin,
      this.configArgs().concat([
        "hash-object",
        "-w",
        "--stdin",
        "--no-filters",
      ]),
      {
        cwd: this.home,
        env: this.env(),
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) child.kill("SIGKILL");
    }, this.timeoutMs);
    timeout.unref();

    const closed = new Promise<RunResult>((resolve, reject) => {
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        fn();
      };
      let stdoutBytes = 0;
      child.stdout.on("data", (chunk: Buffer) => {
        stdoutBytes += chunk.length;
        if (
          options.maxStdoutBytes !== undefined &&
          stdoutBytes > options.maxStdoutBytes
        ) {
          finish(() =>
            reject(
              new GitCommandError(
                "OUTPUT_LIMIT",
                "Git object exceeds the admitted read limit",
              ),
            ),
          );
          child.kill("SIGKILL");
          return;
        }
        stdout.push(chunk);
      });
      child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
      child.on("error", (error) =>
        finish(() =>
          reject(
            new GitCommandError(
              "GIT_UNAVAILABLE",
              `Unable to run ${this.gitBin}`,
              error.message,
            ),
          ),
        ),
      );
      child.on("close", (code, signal) =>
        finish(() =>
          resolve({
            code: code ?? (signal ? 137 : 1),
            stdout: Buffer.concat(stdout),
            stderr: boundedStderr(Buffer.concat(stderr)),
          }),
        ),
      );
    });

    let failure: unknown = null;
    try {
      await pipeline(Readable.from(source), child.stdin);
    } catch (error) {
      failure = error;
      if (!child.killed) child.kill("SIGKILL");
    }
    const result = await closed;

    const sourceFailure =
      failure instanceof SourceReadFailure
        ? failure
        : (failure as { cause?: unknown } | null)?.cause instanceof
            SourceReadFailure
          ? ((failure as { cause: SourceReadFailure })
              .cause as SourceReadFailure)
          : null;
    if (sourceFailure) throw sourceFailure;
    if (result.code !== 0)
      throw new GitCommandError(
        "GIT_COMMAND_FAILED",
        "Git command failed (hash-object)",
        result.stderr,
      );
    if (failure) throw failure;
    return assertObjectId(result.stdout.toString("utf8").trim(), "Blob id");
  }

  async writeTree(entries: GitTreeEntry[]): Promise<string> {
    const parts: Buffer[] = [];
    for (const entry of entries) {
      if (
        entry.name.length === 0 ||
        entry.name.includes(0) ||
        entry.name.includes(0x2f)
      )
        throw new GitCommandError(
          "UNSUPPORTED_FILENAME",
          "A filename cannot contain NUL, slash or be empty",
        );
      parts.push(
        Buffer.from(`${entry.mode} ${entry.type} ${entry.oid}\t`, "utf8"),
        entry.name,
        Buffer.from([0]),
      );
    }
    const stdout = await this.run(["mktree", "-z"], {
      input: Buffer.concat(parts),
    });
    return assertObjectId(stdout.toString("utf8").trim(), "Tree id");
  }

  async commitTree(input: {
    tree: string;
    parent: string | null;
    message: string;
    createdAt: string;
  }): Promise<string> {
    assertObjectId(input.tree, "Tree id");
    const seconds = Math.floor(Date.parse(input.createdAt) / 1000);
    if (!Number.isFinite(seconds))
      throw new GitCommandError("INVALID_TIME", "Checkpoint time is invalid");
    const date = `${seconds} +0000`;
    const args = ["commit-tree", input.tree];
    if (input.parent) {
      assertObjectId(input.parent, "Parent commit id");
      args.push("-p", input.parent);
    }
    args.push("-F", "-");
    const stdout = await this.run(args, {
      input: Buffer.from(input.message, "utf8"),
      extraEnv: { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    });
    return assertObjectId(stdout.toString("utf8").trim(), "Commit id");
  }

  async updateRef(ref: string, next: string, previous: string): Promise<void> {
    assertObjectId(next, "Commit id");
    assertObjectId(previous, "Previous commit id");
    await this.run(["update-ref", ref, next, previous]);
  }

  /** Explicit history purge only; never called by ordinary capture. */
  async deleteRef(ref: string, previous: string): Promise<void> {
    assertObjectId(previous, "Previous commit id");
    await this.run(["update-ref", "-d", ref, previous]);
  }

  async resolveRef(ref: string): Promise<string | null> {
    const result = await this.runRaw(
      this.configArgs().concat([
        "rev-parse",
        "--verify",
        "--quiet",
        `${ref}^{commit}`,
      ]),
    );
    if (result.code !== 0) {
      if (result.code === 1 && !result.stderr.trim()) return null;
      throw new GitCommandError(
        "GIT_COMMAND_FAILED",
        "Unable to resolve a history ref",
        result.stderr,
      );
    }
    const value = result.stdout.toString("utf8").trim();
    return assertObjectId(value, "Ref commit");
  }

  async revList(ref: string): Promise<string[]> {
    const stdout = await this.run(["rev-list", "--first-parent", ref]);
    return stdout
      .toString("utf8")
      .split("\n")
      .filter(Boolean)
      .map((value) => assertObjectId(value.trim(), "Commit id"));
  }

  async readCommit(oid: string): Promise<string> {
    assertObjectId(oid, "Commit id");
    const stdout = await this.run(["cat-file", "commit", oid]);
    return stdout.toString("utf8");
  }

  /**
   * Recursively list blob entries in a tree using NUL-delimited raw paths.
   * Used to verify a snapshot manifest against the actual stored tree before
   * restore. Gitlinks/symlinks are returned too so callers can refuse them.
   */
  async listTreeFiles(
    tree: string,
  ): Promise<{ mode: string; type: string; oid: string; path: string }[]> {
    assertObjectId(tree, "Tree id");
    const stdout = await this.run(["ls-tree", "-r", "-z", "--full-tree", tree]);
    const entries: {
      mode: string;
      type: string;
      oid: string;
      path: string;
    }[] = [];
    let offset = 0;
    while (offset < stdout.length) {
      const end = stdout.indexOf(0, offset);
      if (end === -1)
        throw new GitCommandError(
          "OBJECT_CHECK_FAILED",
          "Git returned a malformed tree listing",
        );
      const record = stdout.subarray(offset, end);
      offset = end + 1;
      const tab = record.indexOf(0x09);
      if (tab === -1)
        throw new GitCommandError(
          "OBJECT_CHECK_FAILED",
          "Git returned a malformed tree entry",
        );
      const [mode, type, oid] = record.subarray(0, tab).toString("utf8").split(" ");
      const path = record.subarray(tab + 1).toString("utf8");
      if (!mode || !type) continue;
      if (!OBJECT_ID.test(oid ?? ""))
        throw new GitCommandError(
          "OBJECT_CHECK_FAILED",
          "Git returned an invalid tree object id",
        );
      if (!path)
        throw new GitCommandError(
          "OBJECT_CHECK_FAILED",
          "Git returned an empty tree path",
        );
      entries.push({ mode, type, oid, path });
    }
    return entries;
  }

  async readBlob(oid: string, maxBytes?: number): Promise<Buffer> {
    assertObjectId(oid, "Blob id");
    const checked = await this.batchCheck([oid]);
    const info = checked.get(oid);
    if (!info)
      throw new GitCommandError(
        "OBJECT_MISSING",
        "The manifest object is missing from the history store",
      );
    if (info.type !== "blob")
      throw new GitCommandError(
        "OBJECT_TYPE",
        "The manifest object is not a blob",
      );
    if (maxBytes !== undefined && info.size > maxBytes)
      throw new GitCommandError(
        "READ_LIMIT",
        `Blob is ${info.size} bytes, over the ${maxBytes}-byte read limit`,
      );
    return this.run(["cat-file", "blob", oid], {
      maxStdoutBytes: maxBytes ?? info.size,
    });
  }

  async batchCheck(oids: string[]): Promise<Map<string, GitObjectInfo>> {
    const unique = [...new Set(oids)];
    for (const oid of unique) assertObjectId(oid, "Object id");
    if (unique.length === 0) return new Map();
    const stdout = await this.run(
      ["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"],
      { input: Buffer.from(unique.join("\n") + "\n", "utf8") },
    );
    const lines = stdout.toString("utf8").trimEnd().split("\n");
    if (lines.length !== unique.length)
      throw new GitCommandError(
        "OBJECT_CHECK_FAILED",
        "Git returned an unexpected object check result",
      );
    const result = new Map<string, GitObjectInfo>();
    for (const line of lines) {
      const [oid, type, size] = line.split(" ");
      if (!oid || !type)
        throw new GitCommandError(
          "OBJECT_CHECK_FAILED",
          "Git returned an unexpected object check result",
        );
      if (type === "missing") continue;
      const parsed = Number(size);
      if (!Number.isSafeInteger(parsed) || parsed < 0)
        throw new GitCommandError(
          "OBJECT_CHECK_FAILED",
          "Git returned an invalid object size",
        );
      result.set(oid, { type, size: parsed });
    }
    return result;
  }

  async assertObjects(
    expected: { oid: string; type: "commit" | "tree" | "blob" }[],
  ): Promise<void> {
    const checked = await this.batchCheck(expected.map((item) => item.oid));
    for (const item of expected) {
      const info = checked.get(item.oid);
      if (!info)
        throw new GitCommandError(
          "OBJECT_MISSING",
          "A checkpoint object is missing from the history store",
        );
      if (info.type !== item.type)
        throw new GitCommandError(
          "OBJECT_TYPE",
          "A checkpoint object has an unexpected type",
        );
    }
  }

  async revListObjects(ref: string): Promise<string[]> {
    const stdout = await this.run([
      "rev-list",
      "--objects",
      "--no-object-names",
      ref,
    ]);
    return stdout
      .toString("utf8")
      .split("\n")
      .filter(Boolean)
      .map((value) => assertObjectId(value.trim(), "Object id"));
  }
}
