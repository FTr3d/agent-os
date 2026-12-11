import type { Request, Response } from "express";
import { basename } from "node:path";
import type {
  RestorePreview,
  SnapshotFileMetadata,
  WorkspaceFile,
} from "../shared/types.js";
import {
  ApiError,
  classifyFile,
  hashBytes,
  isActiveFormat,
  mediaTypeFor,
  validateWorkspacePath,
} from "./files.js";
import { History, HistoryError, SNAPSHOT_FILE_READ_MAX } from "./history.js";
import { Recovery } from "./recovery.js";

export type HistoryRouteDeps = {
  history: History;
  recovery: Recovery;
};

function workspaceId(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new ApiError(400, "Invalid workspace id");
  }
}

function mapHistoryError(error: unknown): never {
  if (error instanceof ApiError) throw error;
  if (error instanceof HistoryError) {
    if (
      error.code === "INVALID_INPUT" ||
      error.code === "INVALID_SNAPSHOT_ID" ||
      error.code === "INVALID_WORKSPACE_ID"
    )
      throw new ApiError(400, error.message);
    if (error.code === "SNAPSHOT_NOT_FOUND")
      throw new ApiError(404, error.message);
    if (error.code === "READ_LIMIT")
      throw new ApiError(
        413,
        error.message,
        "SNAPSHOT_FILE_TOO_LARGE",
        error.details,
      );
    if (error.code === "POLICY_REVIEW_REQUIRED")
      throw new ApiError(
        409,
        error.message,
        "policy-review-required",
      );
    if (error.code === "STALE_PURGE")
      throw new ApiError(409, error.message);
    if (
      error.code === "STORE_WRITE_FAILED" ||
      error.code === "STORE_CORRUPT" ||
      error.code === "STORE_INCONSISTENT" ||
      error.code === "STORE_VERSION_UNSUPPORTED" ||
      error.code === "POLICY_UNAVAILABLE" ||
      error.code === "UNSAFE_STORE"
    )
      throw new ApiError(503, `History is unavailable: ${error.message}`);
  }
  throw error;
}

function snapshotFileHeaders(file: WorkspaceFile): Record<string, string> {
  const active = isActiveFormat(file.path, file.mediaType);
  const declared =
    active || file.kind === "binary"
      ? "application/octet-stream"
      : file.mediaType;
  const contentType =
    !active &&
    file.kind === "text" &&
    !declared.toLowerCase().includes("charset")
      ? `${declared}; charset=utf-8`
      : declared;
  const name = basename(file.path);
  const fallback =
    name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_") || "download";
  return {
    "Content-Type": contentType,
    "Content-Disposition": `${active || file.kind === "binary" ? "attachment" : "inline"}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name).replace(/'/g, "%27")}`,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
    "Cache-Control": "no-store",
    "X-Agent-OS-File-Kind": file.kind,
    "X-Agent-OS-File-Revision": file.revision,
    "X-Agent-OS-File-Size": String(file.size),
    "X-Agent-OS-File-Media-Type": file.mediaType,
  };
}

function bodyString(value: unknown, name: string, required = false): string | undefined {
  if (value === undefined || value === null) {
    if (required) throw new ApiError(400, `${name} is required`);
    return undefined;
  }
  if (typeof value !== "string") throw new ApiError(400, `${name} must be text`);
  return value;
}

function queryMaxBytes(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (value === "") throw new ApiError(400, "maxBytes must be a positive integer");
  if (typeof value !== "string" || !/^\d+$/.test(value))
    throw new ApiError(400, "maxBytes must be a positive integer");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1)
    throw new ApiError(400, "maxBytes must be a positive integer");
  return parsed;
}

/**
 * Scoped history/restore routes. App keeps its single manual router; this
 * module returns false when the path is not a history route so unrelated
 * endpoints and the error handler remain unchanged.
 */
export async function handleHistoryRoute(
  req: Request,
  res: Response,
  deps: HistoryRouteDeps,
): Promise<boolean> {
  const { history, recovery } = deps;

  const snapshots = /^\/workspaces\/([^/]+)\/snapshots$/.exec(req.path);
  if (snapshots) {
    const id = workspaceId(snapshots[1]);
    if (req.method === "GET") {
      const rawPath = req.query.path;
      if (rawPath !== undefined && typeof rawPath !== "string")
        throw new ApiError(400, "path must be text");
      try {
        res.json(await history.list(id, rawPath));
      } catch (error) {
        mapHistoryError(error);
      }
      return true;
    }
    if (req.method === "POST") {
      const cause = bodyString(req.body?.cause, "cause") ?? "manual";
      const label = bodyString(req.body?.label, "label") ?? null;
      const actor = bodyString(req.body?.actor, "actor") ?? "user";
      try {
        const snapshot = await history.checkpoint(id, {
          cause,
          label,
          actor,
        });
        res.status(201).json(snapshot);
      } catch (error) {
        mapHistoryError(error);
      }
      return true;
    }
    return false;
  }

  const snapshotFileMeta =
    /^\/workspaces\/([^/]+)\/snapshots\/([^/]+)\/file\/meta$/.exec(req.path);
  if (snapshotFileMeta && req.method === "GET") {
    const id = workspaceId(snapshotFileMeta[1]);
    const snapshotId = snapshotFileMeta[2];
    const rawPath = req.query.path;
    if (typeof rawPath !== "string" || !rawPath)
      throw new ApiError(400, "path is required");
    let metadata: SnapshotFileMetadata | null;
    try {
      metadata = await history.fileMetadata(id, snapshotId, rawPath);
    } catch (error) {
      mapHistoryError(error);
    }
    if (!metadata)
      throw new ApiError(404, "File is not present in this snapshot");
    res.json(metadata);
    return true;
  }

  const snapshotFile =
    /^\/workspaces\/([^/]+)\/snapshots\/([^/]+)\/file$/.exec(req.path);
  if (snapshotFile && req.method === "GET") {
    const id = workspaceId(snapshotFile[1]);
    const snapshotId = snapshotFile[2];
    const rawPath = req.query.path;
    if (typeof rawPath !== "string" || !rawPath)
      throw new ApiError(400, "path is required");
    const maxBytes = queryMaxBytes(req.query.maxBytes) ?? SNAPSHOT_FILE_READ_MAX;
    let bytes: Buffer | null;
    try {
      bytes = await history.readFile(id, snapshotId, rawPath, { maxBytes });
    } catch (error) {
      mapHistoryError(error);
    }
    if (!bytes) throw new ApiError(404, "File is not present in this snapshot");
    const relative = validateWorkspacePath(rawPath, { allowDotfiles: true });
    const file: WorkspaceFile = {
      path: relative,
      revision: hashBytes(bytes),
      ...classifyFile(relative, bytes),
    };
    for (const [name, value] of Object.entries(snapshotFileHeaders(file)))
      res.setHeader(name, value);
    res.setHeader("X-Agent-OS-Snapshot-Id", snapshotId);
    res.setHeader("X-Agent-OS-Read-Limit", String(maxBytes));
    res.status(200).send(bytes);
    return true;
  }

  const restorePreview =
    /^\/workspaces\/([^/]+)\/restore-preview$/.exec(req.path);
  if (restorePreview && req.method === "POST") {
    const id = workspaceId(restorePreview[1]);
    const snapshotId = bodyString(req.body?.snapshotId, "snapshotId", true)!;
    const rawPath = bodyString(req.body?.path, "path");
    const preview: RestorePreview = await recovery.previewRestore(
      id,
      snapshotId,
      rawPath,
    );
    res.json(preview);
    return true;
  }

  const restore = /^\/workspaces\/([^/]+)\/restore$/.exec(req.path);
  if (restore && req.method === "POST") {
    const id = workspaceId(restore[1]);
    const token = bodyString(req.body?.token, "token", true)!;
    const confirmWorkspace = req.body?.confirmWorkspace === true;
    const snapshot = await recovery.applyRestore(token, confirmWorkspace, id);
    res.json(snapshot);
    return true;
  }

  const purgePreview =
    /^\/workspaces\/([^/]+)\/purge-preview$/.exec(req.path);
  if (purgePreview && req.method === "POST") {
    const id = workspaceId(purgePreview[1]);
    res.json(await recovery.purgePreview(id));
    return true;
  }

  const purge = /^\/workspaces\/([^/]+)\/purge$/.exec(req.path);
  if (purge && req.method === "POST") {
    const id = workspaceId(purge[1]);
    const token = bodyString(req.body?.token, "token", true)!;
    const confirm = req.body?.confirm === true;
    res.json(await recovery.purge(token, confirm, id));
    return true;
  }

  const recoveryStatus = /^\/workspaces\/([^/]+)\/recovery$/.exec(req.path);
  if (recoveryStatus && req.method === "GET") {
    res.json(await recovery.status(workspaceId(recoveryStatus[1])));
    return true;
  }

  return false;
}
