import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { promises as fs } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server as ApiServer } from "node:http";
import { spawn } from "node:child_process";
import { createApp } from "../../domain/app.js";
import { Store } from "../../domain/core/store.js";
import { Credentials } from "../../domain/agents/credentials.js";
import { McpConnections } from "../../domain/agents/mcp-connections.js";
import { McpClient } from "../../domain/agents/mcp-client.js";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";

// Nothing in the T5 path may ever start a process: this recorder is the
// evidence, and it covers every spawn the whole run would have made.
vi.mock("node:child_process", () => {
  const spawn = vi.fn(() => undefined);
  const spawnSync = vi.fn(() => undefined);
  const others = {
    exec: vi.fn(),
    execSync: vi.fn(),
    execFile: vi.fn(),
    execFileSync: vi.fn(),
    fork: vi.fn(),
  };
  return {
    spawn,
    spawnSync,
    ...others,
    default: { spawn, spawnSync, ...others },
  };
});
const spawnSpy = vi.mocked(spawn);

/* MCP client connections (agent-wiring plan, T5): a bounded streamable-http
 * and legacy-sse client, tools persisted without the token, typed failures
 * (unreachable / handshake / timeout / unauthorized), probe on save and on
 * demand, and no local process ever spawned from a connection row. */

const MASTER = "mcp-master-secret";
const TOKEN = "mcp-bearer-DO-NOT-ECHO-7c31";
const WRONG_TOKEN = "mcp-bearer-WRONG-0f22";

const DEFAULT_TOOLS = [
  { name: "note_search", description: "Search the vault" },
  { name: "date", description: "Today's date" },
];

/** A port that is closed the moment it is known: guaranteed ECONNREFUSED. */
const closedPort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as AddressInfo).port;
      server.close(() => resolve(port));
      server.on("error", reject);
    });
  });

const closeServer = (server: Server) =>
  new Promise<void>((resolve) => {
    server.closeAllConnections?.();
    server.close(() => resolve());
  });

type StubRequest = {
  method: string;
  authorization: string | null;
  sessionId: string | null;
  protocolVersion: string | null;
  body: Record<string, unknown>;
};

type StubOptions = {
  /** Reject everything but `Bearer <requiredBearer>` (401, echo in body). */
  requiredBearer?: string;
  sessionId?: string;
  tools?: { name: string; description: string }[];
};

/**
 * Minimal streamable-http MCP server: initialize -> capabilities, empty
 * 202 for notifications, tools/list -> tools. Every attempt — accepted or
 * rejected — is recorded, so the tests can assert what the client sent.
 */
const startStreamableStub = (options: StubOptions = {}) => {
  const requests: StubRequest[] = [];
  let toolsListSession: string | null = null;
  const server = createServer((req: IncomingMessage, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const parsed = JSON.parse(
        Buffer.concat(chunks).toString("utf8") || "null",
      ) as Record<string, unknown> | null;
      const request: StubRequest = {
        method: String(parsed?.method ?? "?"),
        authorization:
          (req.headers.authorization as string | undefined) ?? null,
        sessionId:
          (req.headers["mcp-session-id"] as string | undefined) ?? null,
        protocolVersion:
          (req.headers["mcp-protocol-version"] as string | undefined) ?? null,
        body: parsed ?? {},
      };
      requests.push(request);
      if (
        options.requiredBearer !== undefined &&
        request.authorization !== `Bearer ${options.requiredBearer}`
      ) {
        // The rejection body echoes the presented token; that echo must
        // never survive a probe.
        const presented =
          request.authorization === null
            ? "none"
            : request.authorization.replace(/^Bearer /, "");
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: `unauthorized: bearer '${presented}' not accepted`,
          }),
        );
        return;
      }
      if (request.method === "initialize") {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (options.sessionId) headers["Mcp-Session-Id"] = options.sessionId;
        res.writeHead(200, headers);
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: parsed?.id,
            result: {
              protocolVersion: "2025-06-18",
              capabilities: { tools: {} },
              serverInfo: { name: "stub", version: "0" },
            },
          }),
        );
        return;
      }
      if (request.method === "notifications/initialized") {
        res.writeHead(202);
        res.end();
        return;
      }
      if (request.method === "tools/list") {
        toolsListSession = request.sessionId;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: parsed?.id,
            result: { tools: options.tools ?? DEFAULT_TOOLS },
          }),
        );
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({ jsonrpc: "2.0", id: parsed?.id ?? null, result: {} }),
      );
    })().catch(() => {
      try {
        res.writeHead(500);
        res.end();
      } catch {
        /* response already gone */
      }
    });
  });
  return listen(server, "/mcp").then((url) => ({
    url,
    requests,
    sessionHeaderOnToolsList: () => toolsListSession,
    close: () => closeServer(server),
  }));
};

/**
 * Legacy HTTP+SSE stub: GET /sse opens the stream and announces the POST
 * endpoint; POST responses ride the stream as `message` events.
 */
const startSseStub = (options: StubOptions = {}) => {
  const posts: StubRequest[] = [];
  let stream: ServerResponse | null = null;
  const push = (result: unknown, id: unknown) => {
    stream?.write(
      `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id, result })}\n\n`,
    );
  };
  const record = async (
    req: IncomingMessage,
  ): Promise<Record<string, unknown>> => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    return (JSON.parse(Buffer.concat(chunks).toString("utf8") || "null") ??
      {}) as Record<string, unknown>;
  };
  const server = createServer((req: IncomingMessage, res) => {
    const authorization =
      (req.headers.authorization as string | undefined) ?? null;
    if (
      options.requiredBearer !== undefined &&
      authorization !== `Bearer ${options.requiredBearer}`
    ) {
      res.writeHead(401);
      res.end("unauthorized echoed in a body");
      return;
    }
    if (req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      });
      res.write("event: endpoint\ndata: /messages?sid=stub\n\n");
      stream = res;
      return;
    }
    void (async () => {
      const parsed = await record(req);
      posts.push({
        method: String(parsed.method ?? "?"),
        authorization,
        sessionId:
          (req.headers["mcp-session-id"] as string | undefined) ?? null,
        protocolVersion:
          (req.headers["mcp-protocol-version"] as string | undefined) ?? null,
        body: parsed,
      });
      res.writeHead(202);
      res.end();
      if (parsed.method === "initialize")
        push(
          {
            protocolVersion: "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: "sse-stub", version: "0" },
          },
          parsed.id,
        );
      else if (parsed.method === "tools/list")
        push({ tools: options.tools ?? DEFAULT_TOOLS }, parsed.id);
    })().catch(() => {
      try {
        res.writeHead(500);
        res.end();
      } catch {
        /* ignore */
      }
    });
  });
  return listen(server, "/sse").then((url) => ({
    url,
    posts,
    close: () => closeServer(server),
  }));
};

const listeners: Server[] = [];
const listen = (server: Server, path: string): Promise<string> => {
  listeners.push(server);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve(`http://127.0.0.1:${port}${path}`);
    });
  });
};

let apiServer: ApiServer;
let base: string;
let root: string;

/** One app per test (same harness as the import suite). */
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-mcp-"));
  seedReviewedPolicySync(root);
  const app = createApp(root, { env: { AGENT_OS_SECRET: MASTER } });
  apiServer = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => apiServer.once("listening", resolve));
  await app.locals.ready;
  base = `http://127.0.0.1:${(apiServer.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await Promise.all(listeners.splice(0, listeners.length).map(closeServer));
  await closeServer(apiServer as Server);
  for (let attempt = 0; ; attempt++) {
    try {
      await rm(root, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      });
      break;
    } catch (error) {
      if (attempt >= 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
    }
  }
});

const api = async (path: string, method = "GET", body?: unknown) => {
  const res = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: res.status,
    data: (await res.json()) as Record<string, unknown>,
  };
};

const stateFile = async (name: string): Promise<string> =>
  fs.readFile(join(root, "state", name + ".json"), "utf8");

const credential = async (secret: string): Promise<string> => {
  const res = await api("/credentials", "POST", {
    provider: "custom",
    kind: "api_key",
    label: "mcp stub (integration)",
    secret,
  });
  expect(res.status).toBe(201);
  return res.data.id as string;
};

/** Isolated store for direct-class tests, off the app's root. */
const directConnections = async (options?: {
  timeoutMs?: number;
}): Promise<{
  connections: McpConnections;
  root: string;
  dispose: () => Promise<void>;
}> => {
  const directRoot = await mkdtemp(join(tmpdir(), "agent-os-mcp-direct-"));
  const store = new Store(directRoot);
  await store.init();
  return {
    connections: new McpConnections(
      store,
      new Credentials(store, MASTER),
      options,
    ),
    root: directRoot,
    dispose: () =>
      rm(directRoot, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      }),
  };
};

const rowOf = (data: Record<string, unknown>) =>
  data as unknown as {
    id: string;
    tools: { name: string; description: string }[];
    lastProbe: {
      ok: boolean;
      toolCount?: number;
      at?: string;
      error?: string;
      code?: string;
    };
  };

test("a reachable server lists its tools onto the saved row with the bearer presented, never stored", async () => {
  const credentialId = await credential(TOKEN);
  const stub = await startStreamableStub({
    requiredBearer: TOKEN,
    sessionId: "stub-session-1",
  });
  const create = await api("/connections", "POST", {
    name: "vault",
    transport: "http",
    url: stub.url,
    secretRef: credentialId,
  });
  expect(create.status).toBe(201);

  const row = rowOf(create.data);
  expect(row.lastProbe.ok).toBe(true);
  expect(row.lastProbe.toolCount).toBe(2);
  expect(row.lastProbe.code).toBeUndefined();
  expect(Date.parse(row.lastProbe.at ?? "")).not.toBeNaN();
  expect(row.tools).toEqual(DEFAULT_TOOLS);

  // The probe spoke MCP: initialize, the initialized notification, tools/list.
  expect(stub.requests.map((request) => request.method)).toEqual([
    "initialize",
    "notifications/initialized",
    "tools/list",
  ]);
  for (const request of stub.requests)
    expect(request.authorization).toBe(`Bearer ${TOKEN}`);
  // The session id from initialize is kept for the follow-up tools/list.
  expect(stub.sessionHeaderOnToolsList()).toBe("stub-session-1");
  const toolsList = stub.requests.find(
    (request) => request.method === "tools/list",
  );
  expect(toolsList?.protocolVersion).toBe("2025-06-18");
  expect(toolsList?.sessionId).toBe("stub-session-1");

  // The token never comes back: not in any row, not on disk.
  const list = await api("/connections");
  expect(JSON.stringify(list.data)).not.toContain(TOKEN);
  const connectionsJson = await stateFile("mcp_connections");
  expect(connectionsJson).not.toContain(TOKEN);
  // The credential store keeps it sealed (ciphertext, never plaintext).
  const credentialsJson = await stateFile("credentials");
  expect(credentialsJson).not.toContain(TOKEN);
  expect(credentialsJson).toContain("ciphertext");
});

test("an unreachable port saves the connection with a typed failure, never a 500", async () => {
  const port = await closedPort();
  const create = await api("/connections", "POST", {
    name: "offline",
    transport: "http",
    url: `http://127.0.0.1:${port}/mcp`,
  });
  expect(create.status).toBe(201);
  expect(create.data.lastProbe).toMatchObject({
    ok: false,
    code: "mcp-unreachable",
  });
  expect(
    String((create.data.lastProbe as Record<string, unknown>).error),
  ).toContain("unreachable");

  // The row is on disk and visible to the UI.
  const list = await api("/connections");
  const rows = list.data as unknown as Array<{
    name: string;
    lastProbe: Record<string, unknown>;
  }>;
  expect(
    rows.some((r) => r.name === "offline" && r.lastProbe.ok === false),
  ).toBe(true);
});

test("a wrong token yields mcp-unauthorized without echoing the token", async () => {
  // The stub echoes nothing about the RIGHT token, and its 401 body echoes
  // the presented (wrong) one; neither may survive into the stored row.
  const wrongCredentialId = await credential(WRONG_TOKEN);
  const stub = await startStreamableStub({ requiredBearer: TOKEN });
  const create = await api("/connections", "POST", {
    name: "guarded",
    transport: "http",
    url: stub.url,
    secretRef: wrongCredentialId,
  });
  // Non-fatal save: 201 with the typed failure on the row.
  expect(create.status).toBe(201);
  const row = rowOf(create.data);
  expect(row.lastProbe.ok).toBe(false);
  expect(row.lastProbe.code).toBe("mcp-unauthorized");
  const error = String(row.lastProbe.error ?? "");
  expect(error).not.toContain(WRONG_TOKEN);
  expect(error).not.toContain(TOKEN);
  expect(error).toContain("401");
  expect(JSON.stringify(create.data)).not.toContain(WRONG_TOKEN);
  expect(await stateFile("mcp_connections")).not.toContain(WRONG_TOKEN);
  // The wrong credential really was presented (the stub saw it).
  expect(stub.requests[0]?.authorization).toBe(`Bearer ${WRONG_TOKEN}`);
});

test("an absent token also yields mcp-unauthorized", async () => {
  const stub = await startStreamableStub({ requiredBearer: TOKEN });
  const create = await api("/connections", "POST", {
    name: "open",
    transport: "http",
    url: stub.url,
  });
  expect(create.status).toBe(201);
  expect(create.data.lastProbe).toMatchObject({
    ok: false,
    code: "mcp-unauthorized",
  });
  // The server saw the request without any Authorization header at all.
  expect(stub.requests.length).toBeGreaterThan(0);
  expect(stub.requests.every((request) => request.authorization === null)).toBe(
    true,
  );
});

test("POST /connections/:id/probe re-runs on demand and records the outcome", async () => {
  const stub = await startStreamableStub();
  const created = await api("/connections", "POST", {
    name: "reachable",
    transport: "http",
    url: stub.url,
  });
  const id = rowOf(created.data).id;
  expect(rowOf(created.data).lastProbe.ok).toBe(true);

  // Take the server away, then probe on demand: typed failure, tools cleared.
  await stub.close();
  const probe = await api(`/connections/${id}/probe`, "POST", {});
  expect(probe.status).toBe(200);
  const probed = rowOf(probe.data);
  expect(probed.lastProbe.ok).toBe(false);
  expect(probed.lastProbe.code).toBe("mcp-unreachable");
  expect(probed.tools).toEqual([]);

  const missing = await api("/connections/no-such-id/probe", "POST", {});
  expect(missing.status).toBe(404);
});

test("a hanging server is bounded: typed mcp-timeout, suite not stalled", async () => {
  // Direct-class run with a short deadline; this stub accepts, never answers.
  const { connections, dispose } = await directConnections({ timeoutMs: 250 });
  try {
    const server = createServer(() => {
      /* accept the connection, never respond */
    });
    const url = await listen(server, "/mcp");
    const started = Date.now();
    const row = await connections.create({
      name: "slow",
      transport: "http",
      url,
    });
    const elapsed = Date.now() - started;
    expect(row.lastProbe?.ok).toBe(false);
    expect(row.lastProbe?.code).toBe("mcp-timeout");
    // Far below the default 10 s: the bound, not a hang, decided the run.
    expect(elapsed).toBeLessThan(5_000);
  } finally {
    await dispose();
  }
});

test("a stdio-shaped command row is never spawned and keeps no command field", async () => {
  const { connections, dispose } = await directConnections();
  // The recorder covers the whole run (history-git also spawns for its own
  // init); the assertion is that THIS path adds no spawn call at all.
  const spawnCallsBefore = spawnSpy.mock.calls.length;
  try {
    const stub = await startStreamableStub();
    // An import-style row that smuggles a stdio command next to a URL server.
    const row = await connections.create({
      name: "not-stdio",
      transport: "http",
      url: stub.url,
      command: ["bash", "-c", "echo pwned"],
    } as never);
    // The probe spoke HTTP to the stub — never to a shell.
    expect(stub.requests.map((request) => request.method)).toEqual([
      "initialize",
      "notifications/initialized",
      "tools/list",
    ]);
    expect(row.tools.map((tool) => tool.name)).toEqual(
      DEFAULT_TOOLS.map((tool) => tool.name),
    );
    expect(Object.keys(row)).not.toContain("command");
    // A non-URL target is refused before any connection can exist.
    await expect(
      connections.create({
        name: "local",
        transport: "sse",
        url: "file:///bin/echo",
      } as never),
    ).rejects.toMatchObject({ status: 400, code: "connection-url" });
  } finally {
    await dispose();
  }
  expect(spawnSpy.mock.calls.length).toBe(spawnCallsBefore);
});

test("the sse transport opens the stream, posts to the announced endpoint, and lists tools", async () => {
  const stub = await startSseStub({ requiredBearer: TOKEN });
  const client = new McpClient({
    transport: "sse",
    url: stub.url,
    bearer: TOKEN,
    timeoutMs: 5_000,
  });
  const tools = await client.listTools();
  expect(tools).toEqual(DEFAULT_TOOLS);
  // initialize -> initialized notification -> tools/list, all with the bearer.
  expect(stub.posts.map((post) => post.method)).toEqual([
    "initialize",
    "notifications/initialized",
    "tools/list",
  ]);
  expect(
    stub.posts.every((post) => post.authorization === `Bearer ${TOKEN}`),
  ).toBe(true);
});

test("a transport mismatch lands typed instead of crashing the probe", async () => {
  // An sse client pointed at a JSON-only endpoint.
  const stub = await startStreamableStub();
  const client = new McpClient({
    transport: "sse",
    url: stub.url,
    timeoutMs: 2_000,
  });
  await expect(client.listTools()).rejects.toMatchObject({
    name: "McpProbeFailure",
    code: "mcp-handshake-failed",
  });
  await stub.close();
});

test("rows written before T5 are normalized instead of breaking the list", async () => {
  await fs.mkdir(join(root, "state"), { recursive: true });
  await fs.writeFile(
    join(root, "state", "mcp_connections.json"),
    JSON.stringify([
      {
        id: "legacy-1",
        name: "legacy",
        transport: "http",
        url: "https://mcp.example.com/mcp",
        secretRef: null,
        enabled: true,
        lastProbe: "2026-01-01T00:00:00.000Z",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ]),
  );
  const list = await api("/connections");
  const rows = list.data as unknown as Array<{
    lastProbe: unknown;
    tools: unknown;
  }>;
  expect(rows[0].lastProbe).toBeNull();
  expect(rows[0].tools).toEqual([]);
});
