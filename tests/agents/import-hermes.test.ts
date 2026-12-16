import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import type { HermesImportPreview } from "../../shared/types.js";

/* Hermes config.yaml import (agent-wiring plan, T6): preview-only diff,
 * merge by name, placeholder credentials for unknown providers, stdio
 * servers skipped (never spawned), token never echoed, second identical
 * import an empty diff. */

const MASTER = "import-master-secret";
const MCP_TOKEN = "mcp-token-DO-NOT-ECHO-9f2c";
const HERMES_CONFIG = `
delegation:
  backends:
    model_map:
      options:
        - name: "GLM"
          description: "Software implementation, refactors, tests"
          provider: "openrouter"
          model: "openrouter/zhipuai/glm-4.6"
          fallback_providers: ["Kimi"]
          reasoning_effort: "high"
        - name: "Kimi"
          description: "Long-context research and summarisation"
          provider: "ollama-cloud"
          model: "kimi-k2:cloud"
model:
  default: "kimi-k2"
  provider: "ollama-cloud"
  base_url: "https://ollama.com/v1"
  fallback_providers: ["GLM"]
mcp_servers:
  vault-tools:
    url: "https://mcp.example.com/mcp"
    token: "${MCP_TOKEN}"
  laptop-shell:
    type: "stdio"
    command: ["bash", "/home/me/tools/serve.sh", "--vault"]
`;

let root: string, server: Server, base: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-import-"));
  seedReviewedPolicySync(root);
  const app = createApp(root, { env: { AGENT_OS_SECRET: MASTER } });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  await app.locals.ready;
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterEach(async () => {
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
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
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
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

const preview = async (configText = HERMES_CONFIG) =>
  (await api("/import/hermes/preview", "POST", { config: configText }))
    .data as unknown as HermesImportPreview;

test("a fresh import previews adds with placeholder credentials for unknown providers", async () => {
  const result = await preview();
  expect(result.routes.map((item) => [item.name, item.action])).toEqual([
    ["GLM", "add"],
    ["Kimi", "add"],
    ["default", "add"],
  ]);
  // Only Kimi and default run on ollama-cloud; GLM needs an openrouter cred.
  const glm = result.routes.find((item) => item.name === "GLM")!;
  const kimi = result.routes.find((item) => item.name === "Kimi")!;
  expect(glm.provider).toBe("openrouter");
  expect(glm.reasoningEffort).toBe("high");
  expect(glm.credential.needsKey).toBe(true);
  expect(glm.credential).not.toHaveProperty("id");
  expect(kimi.credential.needsKey).toBe(true);
  expect(kimi.credential.label).toBe("ollama-cloud (needs key)");
  // model.base_url maps onto the default route; top-level fallbacks follow.
  const defaultRoute = result.routes.find((item) => item.name === "default")!;
  expect(defaultRoute.baseUrl).toBe("https://ollama.com/v1");
  expect(defaultRoute.fallbackNames).toEqual(["GLM"]);
  expect(result.defaultRouteName).toBe("default");
  // The routing text came along: delegation descriptions are route text.
  expect(glm.description).toBe("Software implementation, refactors, tests");
});

test("a provider with an existing credential uses it instead of a placeholder", async () => {
  const credential = (
    await api("/credentials", "POST", {
      provider: "openrouter",
      kind: "api_key",
      label: "OpenRouter personal",
      secret: "sk-or-import-4444",
    })
  ).data as { id: string };
  const result = await preview();
  const glm = result.routes.find((item) => item.name === "GLM")!;
  expect(glm.credential.id).toBe(credential.id);
  expect(glm.credential.needsKey).toBe(false);
  // Kimi's provider still has no credential: placeholder, needs key.
  const kimi = result.routes.find((item) => item.name === "Kimi")!;
  expect(kimi.credential.needsKey).toBe(true);
}, 15000);

test("stdio servers are skipped with the command shown verbatim and never spawned", async () => {
  const result = await preview();
  expect(result.skipped).toEqual([
    {
      name: "laptop-shell",
      reason: "runs on your machine",
      command: "bash /home/me/tools/serve.sh --vault",
    },
  ]);
  // Nothing connected or spawned: only the URL server is proposed.
  expect(result.connections.map((connection) => connection.name)).toEqual([
    "vault-tools",
  ]);
});

test("the token is never echoed; applying seals it into the credential store", async () => {
  const first = await preview();
  expect(JSON.stringify(first)).not.toContain(MCP_TOKEN);
  const applied = (
    await api("/import/hermes/apply", "POST", {
      config: HERMES_CONFIG,
    })
  ).data as unknown as {
    appliedConnections: { id: string; name: string; action: string }[];
  };
  expect(applied.appliedConnections).toHaveLength(1);
  expect(JSON.stringify(applied)).not.toContain(MCP_TOKEN);
  const connections = (await api("/connections")).data as unknown as {
    name: string;
    transport: string;
    url: string;
    secretRef: string | null;
  }[];
  const connection = connections.find((entry) => entry.name === "vault-tools")!;
  expect(connection.transport).toBe("http");
  expect(connection.url).toBe("https://mcp.example.com/mcp");
  expect(typeof connection.secretRef).toBe("string");
  // The credential exists and is set, but never returns its value.
  const credentials = (await api("/credentials")).data as unknown as {
    label: string;
    set: boolean;
  }[];
  const mcpCredential = credentials.find((entry) =>
    entry.label.endsWith("(mcp)"),
  );
  expect(mcpCredential?.set).toBe(true);
  expect(JSON.stringify(credentials)).not.toContain(MCP_TOKEN);
}, 15000);

test("applying wires fallbacks in config order and creating placeholders lets routes save", async () => {
  await api("/import/hermes/apply", "POST", { config: HERMES_CONFIG });
  const routes = (await api("/routes")).data as unknown as {
    name: string;
    id: string;
    fallbackRouteIds: string[];
    params: Record<string, unknown>;
    baseUrl?: string;
  }[];
  const byName = new Map(routes.map((route) => [route.name, route]));
  const glm = byName.get("GLM")!;
  const kimi = byName.get("Kimi")!;
  const defaultRoute = byName.get("default")!;
  expect(glm.fallbackRouteIds).toEqual([kimi.id]);
  expect(defaultRoute.fallbackRouteIds).toEqual([glm.id]);
  expect(glm.params).toEqual({ reasoning_effort: "high" });
  expect(defaultRoute.baseUrl).toBe("https://ollama.com/v1");
  const credentials = (await api("/credentials")).data as unknown as {
    provider: string;
    set: boolean;
    label: string;
  }[];
  // The imported route providers end up as placeholders; the vault-tools
  // token is a real, set credential (label "<server> (mcp)").
  expect(
    credentials
      .filter((c) => !c.label.endsWith("(mcp)"))
      .map((c) => [c.provider, c.set])
      .sort(),
  ).toEqual([
    ["ollama-cloud", false],
    ["openrouter", false],
  ]);
  expect(credentials.find((c) => c.label === "vault-tools (mcp)")?.set).toBe(
    true,
  );
}, 15000);

test("a second identical import produces an empty diff", async () => {
  await api("/import/hermes/apply", "POST", { config: HERMES_CONFIG });
  const result = await preview();
  expect(result.routes.filter((item) => item.ticked)).toEqual([]);
  expect(result.routes.map((item) => [item.name, item.action]).sort()).toEqual([
    ["GLM", "unchanged"],
    ["Kimi", "unchanged"],
    ["default", "unchanged"],
  ]);
  expect(result.connections.filter((item) => item.ticked)).toEqual([]);
  // And applying the identical file again changes nothing.
  const applied = (
    await api("/import/hermes/apply", "POST", {
      config: HERMES_CONFIG,
    })
  ).data as unknown as {
    appliedRoutes: unknown[];
    placeholderCredentials: unknown[];
  };
  expect(applied.appliedRoutes).toEqual([]);
  expect(applied.placeholderCredentials).toEqual([]);
}, 15000);

test("a changed import shows update; absent routes are listed but unticked", async () => {
  await api("/import/hermes/apply", "POST", { config: HERMES_CONFIG });
  // Someone edits GLM's description; and a route exists outside the import.
  const routes = (await api("/routes")).data as unknown as {
    id: string;
    name: string;
  }[];
  const glm = routes.find((route) => route.name === "GLM")!;
  await api("/routes/" + glm.id, "PATCH", { description: "Edited by hand" });
  const nous = (
    await api("/credentials", "POST", {
      provider: "nous",
      kind: "api_key",
      label: "Nous",
      secret: "sk-nous-9999",
    })
  ).data as { id: string };
  await api("/routes", "POST", {
    name: "hand-written",
    description: "Not from Hermes",
    credentialId: nous.id,
    model: "NousResearch/hermes-agent",
    fallbackRouteIds: [],
  });
  const result = await preview();
  expect(result.routes.find((item) => item.name === "GLM")?.action).toBe(
    "update",
  );
  expect(result.routes.find((item) => item.name === "Kimi")?.action).toBe(
    "unchanged",
  );
  expect(result.keptRoutes.map((route) => route.name)).toEqual([
    "hand-written",
  ]);
}, 15000);

test("a ticked selection applies only what the caller named", async () => {
  const applied = (
    await api("/import/hermes/apply", "POST", {
      config: HERMES_CONFIG,
      apply: { routes: ["Kimi"], connections: [] },
    })
  ).data as unknown as {
    appliedRoutes: { name: string }[];
    appliedConnections: unknown[];
  };
  expect(applied.appliedRoutes.map((route) => route.name)).toEqual(["Kimi"]);
  expect(applied.appliedConnections).toEqual([]);
  const routes = (await api("/routes")).data as unknown as { name: string }[];
  expect(routes.map((route) => route.name)).toEqual(["Kimi"]);
}, 15000);

test("malformed YAML fails with a fixed message that never echoes the file", async () => {
  const bad = await api("/import/hermes/preview", "POST", {
    config: "delegation:\n  BADMARKER: [[unclosed",
  });
  expect(bad.status).toBe(400);
  expect(bad.data.error).toBe(
    "The config file is not a valid Hermes config.yaml",
  );
  // Neither the marker text nor any fragment of the file may leak.
  expect(JSON.stringify(bad.data)).not.toContain("BADMARKER");
  expect(JSON.stringify(bad.data)).not.toContain("unclosed");
  const empty = await api("/import/hermes/preview", "POST", { config: "" });
  expect(empty.status).toBe(400);
  const nonObject = await api("/import/hermes/preview", "POST", {
    config: "- just\n- a list",
  });
  expect(nonObject.status).toBe(400);
});
