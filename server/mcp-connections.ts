import { randomUUID } from "node:crypto";
import type {
  McpConnection,
  McpConnectionCreateRequest,
} from "../shared/types.js";
import { ApiError, Store } from "./store.js";
import { withLock } from "./locks.js";

const TRANSPORTS: readonly McpConnection["transport"][] = ["http", "sse"];

/**
 * MCP connections (agent-wiring plan, lane A): outbound URL servers the
 * app may call. Probing and the tool client land with T5; the stores,
 * the import (T6) and the screens (T7) work with the rows and their
 * validation. Secrets ride the credential store via `secretRef`, never
 * this row.
 */
export class McpConnections {
  constructor(private store: Store) {}

  async list(): Promise<McpConnection[]> {
    return this.store.json<McpConnection[]>("mcp_connections", []);
  }

  async get(id: string): Promise<McpConnection | undefined> {
    return (await this.list()).find((connection) => connection.id === id);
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
      throw new ApiError(400, "name must be at most 100 characters", "name-too-long");
    if (typeof input?.transport !== "string" || !TRANSPORTS.includes(input.transport))
      throw new ApiError(400, "transport must be http or sse", "connection-transport");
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
    return { name, transport: input.transport, url };
  }

  async create(input: McpConnectionCreateRequest): Promise<McpConnection> {
    const valid = this.validate(input);
    return withLock(this.store.root, async () => {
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
        lastProbe: null,
        createdAt: new Date().toISOString(),
      };
      await this.store.putJson("mcp_connections", [...all, connection]);
      return connection;
    });
  }

  async update(
    id: string,
    patch: Partial<McpConnectionCreateRequest>,
  ): Promise<McpConnection> {
    return withLock(this.store.root, async () => {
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
      const next: McpConnection = {
        ...current,
        ...valid,
        secretRef: merged.secretRef ?? null,
        enabled: merged.enabled ?? current.enabled,
      };
      await this.store.putJson(
        "mcp_connections",
        all.map((connection) => (connection.id === id ? next : connection)),
      );
      return next;
    });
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
}
