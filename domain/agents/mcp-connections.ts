import { randomUUID } from "node:crypto";
import type {
  McpConnection,
  McpConnectionCreateRequest,
  McpProbeResult,
} from "../../shared/types.js";
import { ApiError, Store } from "../core/store.js";
import { withLock } from "../workspace/locks.js";
import { Credentials } from "./credentials.js";
import {
  MCP_PROBE_TIMEOUT_MS,
  McpClient,
  McpProbeFailure,
  type McpProbeOutcome,
} from "./mcp-client.js";
import { redactSecrets } from "./drivers.js";

const TRANSPORTS: readonly McpConnection["transport"][] = ["http", "sse"];

/** Rows written before T5 carry a string lastProbe and no tools array. */
function normalizeConnection(connection: McpConnection): McpConnection {
  const probe = connection.lastProbe as unknown;
  return {
    ...connection,
    tools: Array.isArray(connection.tools) ? connection.tools : [],
    lastProbe:
      probe && typeof probe === "object" && !Array.isArray(probe)
        ? (probe as McpProbeResult)
        : null,
  };
}

/**
 * MCP connections (agent-wiring plan, lane A): outbound URL servers the
 * app may call. Saving probes once (T5) and `POST /connections/:id/probe`
 * probes on demand; both store the discovered tools and the last probe
 * outcome on the row, never the token — that rides the credential store
 * via `secretRef`. Probing is bounded and never fatal: an unreachable
 * server still saves, with `lastProbe.ok=false` and a typed error code.
 */
export class McpConnections {
  constructor(
    private store: Store,
    private credentials: Credentials,
    private deps?: { fetchImpl?: typeof fetch; timeoutMs?: number },
  ) {}

  async list(): Promise<McpConnection[]> {
    const rows = await this.store.json<McpConnection[]>("mcp_connections", []);
    return rows.map(normalizeConnection);
  }

  async get(id: string): Promise<McpConnection | undefined> {
    const rows = await this.list();
    return rows.find((connection) => connection.id === id);
  }

  /** The import (T6) merges by name; the screens resolve by name too. */
  async byName(name: string): Promise<McpConnection | undefined> {
    return (await this.list()).find((connection) => connection.name === name);
  }

  private validate(input: McpConnectionCreateRequest): {
    name: string;
    transport: McpConnection["transport"];
    url: string;
  } {
    if (typeof input?.name !== "string" || !input.name.trim())
      throw new ApiError(400, "name is required", "connection-name-required");
    const name = input.name.trim();
    if (name.length > 100)
      throw new ApiError(
        400,
        "name must be at most 100 characters",
        "name-too-long",
      );
    if (
      typeof input?.transport !== "string" ||
      !TRANSPORTS.includes(input.transport)
    )
      throw new ApiError(
        400,
        "transport must be http or sse",
        "connection-transport",
      );
    if (typeof input?.url !== "string" || !input.url.trim())
      throw new ApiError(400, "url is required", "connection-url-required");
    const url = input.url.trim();
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
        throw new Error("bad protocol");
    } catch {
      throw new ApiError(400, "url must be an http(s) URL", "connection-url");
    }
    // Only the validated fields are copied: a stdio-shaped extra (command,
    // args) can never reach the row, let alone spawn a process.
    return { name, transport: input.transport, url };
  }

  async create(input: McpConnectionCreateRequest): Promise<McpConnection> {
    const valid = this.validate(input);
    const connection = await withLock(this.store.root, async () => {
      const all = await this.list();
      if (all.some((connection) => connection.name === valid.name))
        throw new ApiError(
          409,
          "A connection with that name already exists",
          "connection-name-taken",
        );
      const connection: McpConnection = {
        id: randomUUID(),
        ...valid,
        secretRef: input.secretRef ?? null,
        enabled: input.enabled ?? true,
        tools: [],
        lastProbe: null,
        createdAt: new Date().toISOString(),
      };
      await this.store.putJson("mcp_connections", [...all, connection]);
      return connection;
    });
    // Probe once on save — outside the store lock, because a probe may wait
    // up to its bounded timeout. The outcome lands on the row and is never
    // thrown, so creation always succeeds (T5: never a 500, never blocked).
    return this.runProbe(connection);
  }

  async update(
    id: string,
    patch: Partial<McpConnectionCreateRequest>,
  ): Promise<McpConnection> {
    const saved = await withLock(this.store.root, async () => {
      const all = await this.list();
      const index = all.findIndex((connection) => connection.id === id);
      if (index < 0) throw new ApiError(404, "Connection not found");
      const current = all[index];
      const merged: McpConnectionCreateRequest = {
        name: patch?.name ?? current.name,
        transport: patch?.transport ?? current.transport,
        url: patch?.url ?? current.url,
        secretRef:
          patch?.secretRef === undefined ? current.secretRef : patch.secretRef,
        enabled: patch?.enabled ?? current.enabled,
      };
      const valid = this.validate(merged);
      if (
        valid.name !== current.name &&
        all.some((connection) => connection.name === valid.name)
      )
        throw new ApiError(
          409,
          "A connection with that name already exists",
          "connection-name-taken",
        );
      // Anything that changes connectivity invalidates the last probe.
      const probeStale =
        valid.url !== current.url ||
        valid.transport !== current.transport ||
        (merged.secretRef ?? null) !== (current.secretRef ?? null);
      const next: McpConnection = {
        ...current,
        ...valid,
        secretRef: merged.secretRef ?? null,
        enabled: merged.enabled ?? current.enabled,
        tools: probeStale ? [] : current.tools,
        lastProbe: probeStale ? null : current.lastProbe,
      };
      await this.store.putJson(
        "mcp_connections",
        all.map((connection) => (connection.id === id ? next : connection)),
      );
      return { next, probeStale };
    });
    // Same contract as create: re-probe on a changed endpoint, outside the
    // lock; a rename or enabled-toggle keeps its last probe result.
    return saved.probeStale ? this.runProbe(saved.next) : saved.next;
  }

  async remove(id: string): Promise<void> {
    return withLock(this.store.root, async () => {
      const all = await this.list();
      const next = all.filter((connection) => connection.id !== id);
      if (next.length === all.length)
        throw new ApiError(404, "Connection not found");
      await this.store.putJson("mcp_connections", next);
    });
  }

  /** initialize + tools/list, run now, outcome stored on the row. */
  async probe(id: string): Promise<McpConnection> {
    const connection = await this.get(id);
    if (!connection) throw new ApiError(404, "Connection not found");
    return this.runProbe(connection);
  }

  private async runProbe(connection: McpConnection): Promise<McpConnection> {
    const outcome = await this.probeOnce(connection);
    return this.persistProbe(connection.id, outcome);
  }

  /**
   * The network half of one probe. Resolves the bearer from the credential
   * store (never persisted anywhere), runs the bounded client, and turns
   * every failure — probe or credential — into a typed outcome.
   */
  private async probeOnce(connection: McpConnection): Promise<McpProbeOutcome> {
    let bearer: string | undefined;
    try {
      if (connection.secretRef) {
        try {
          bearer = await this.credentials.secret(connection.secretRef);
        } catch {
          // Missing or unset credential: the probe cannot authorize. Fixed
          // message only — nothing about the underlying error is echoed.
          return {
            ok: false,
            tools: [],
            error: "credential for this connection is missing or unset",
            code: "mcp-unauthorized",
          };
        }
      }
      const client = new McpClient({
        transport: connection.transport,
        url: connection.url,
        bearer,
        fetchImpl: this.deps?.fetchImpl,
        timeoutMs: this.deps?.timeoutMs ?? MCP_PROBE_TIMEOUT_MS,
      });
      const tools = await client.listTools();
      return { ok: true, tools, toolCount: tools.length };
    } catch (error) {
      const failure =
        error instanceof McpProbeFailure
          ? error
          : new McpProbeFailure("mcp-unreachable", "mcp probe failed");
      // Belt and braces: server-provided text must not carry the token even
      // if a future client path forgets to redact it first.
      const message = redactSecrets(failure.message, [bearer ?? ""]);
      console.error(
        `[mcp] probe "${connection.name}" failed (${failure.code}): ${message}`,
      );
      return { ok: false, tools: [], error: message, code: failure.code };
    }
  }

  /** Store tools + lastProbe on the row, merged onto its freshest version. */
  private async persistProbe(
    id: string,
    outcome: McpProbeOutcome,
  ): Promise<McpConnection> {
    const at = new Date().toISOString();
    return withLock(this.store.root, async () => {
      const all = await this.list();
      const current = all.find((connection) => connection.id === id);
      if (!current) throw new ApiError(404, "Connection not found");
      const lastProbe: McpProbeResult = outcome.ok
        ? { at, ok: true, toolCount: outcome.toolCount }
        : { at, ok: false, error: outcome.error, code: outcome.code };
      const next: McpConnection = {
        ...current,
        // A failed probe discovers no tools: the row keeps none rather than
        // a stale list for an endpoint that cannot be reached.
        tools: outcome.ok ? outcome.tools : [],
        lastProbe,
      };
      await this.store.putJson(
        "mcp_connections",
        all.map((connection) => (connection.id === id ? next : connection)),
      );
      return next;
    });
  }
}
