import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";

/* Model lists (agent-wiring plan, T9): saving a credential fetches
 * GET /v1/models where the provider offers it, caches it, and never fails
 * the save because the listing failed. All provider transport is scripted. */

const MASTER = "models-master-secret";
const OPENROUTER_KEY = "sk-or-models-1234";

let root: string, server: Server, base: string;

type Recorded = { method: string; url: string; init: RequestInit };
let calls: Recorded[];
/** GET /models reply per exact URL, falling back to a default. */
let listings: Record<string, { status?: number; body: unknown }>;
let defaultListing: { status?: number; body: unknown } | null;

const fetchImpl: typeof fetch = async (input, init) => {
  const method = (init?.method ?? "GET").toUpperCase();
  calls.push({ method, url: String(input), init: init ?? {} });
  const current =
    method === "GET" && (listings[String(input)] ?? defaultListing);
  if (!current) return new Response("unexpected fetch", { status: 599 });
  return new Response(JSON.stringify(current.body), {
    status: current.status ?? 200,
    headers: { "content-type": "application/json" },
  });
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-models-"));
  seedReviewedPolicySync(root);
  calls = [];
  listings = {};
  defaultListing = null;
  const app = createApp(root, { fetchImpl, env: { AGENT_OS_SECRET: MASTER } });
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

test("a saved OpenRouter credential fills the picker from the cached listing", async () => {
  const modelsUrl = "https://openrouter.ai/api/v1/models";
  listings[modelsUrl] = {
    body: {
      object: "list",
      data: [
        { id: "openrouter/auto" },
        { id: "anthropic/claude-sonnet-4.5" },
        { id: "" },
      ],
    },
  };
  const created = (
    await api("/credentials", "POST", {
      provider: "openrouter",
      kind: "api_key",
      label: "OpenRouter",
      secret: OPENROUTER_KEY,
    })
  ).data as { id: string; baseUrl: string };
  expect(created.baseUrl).toBe("");
  const list = (await api(`/credentials/${created.id}/models`)).data as {
    supportsListing: boolean;
    models: string[];
    fetchedAt: string | null;
    error: string | null;
  };
  expect(list.supportsListing).toBe(true);
  expect(list.models).toEqual([
    "openrouter/auto",
    "anthropic/claude-sonnet-4.5",
  ]);
  expect(list.fetchedAt).toBeTruthy();
  expect(list.error).toBeNull();
  // The listing authenticated with the stored secret as bearer.
  const modelCalls = calls.filter((c) => c.url === modelsUrl);
  expect(modelCalls).toHaveLength(1);
  expect(
    (modelCalls[0].init.headers as Record<string, string>).Authorization,
  ).toBe(`Bearer ${OPENROUTER_KEY}`);
}, 15000);

test("a failed listing never fails the credential save", async () => {
  listings["https://openrouter.ai/api/v1/models"] = {
    status: 500,
    body: { error: "upstream down" },
  };
  const save = await api("/credentials", "POST", {
    provider: "openrouter",
    kind: "api_key",
    label: "OpenRouter",
    secret: OPENROUTER_KEY,
  });
  expect(save.status).toBe(201);
  const list = (
    await api(`/credentials/${(save.data as { id: string }).id}/models`)
  ).data as {
    supportsListing: boolean;
    models: string[];
    error: string | null;
  };
  expect(list.supportsListing).toBe(true);
  expect(list.models).toEqual([]);
  expect(list.error).toBe("Model listing failed (status 500)");
  // The error body never reached any response (it could echo the key).
  expect(JSON.stringify(list)).not.toContain("upstream down");
}, 15000);

test("a custom credential lists against its explicit endpoint", async () => {
  listings["https://llm.example/v1/models"] = {
    body: { data: [{ id: "local-model-1" }, { id: "local-model-2" }] },
  };
  const created = (
    await api("/credentials", "POST", {
      provider: "custom",
      kind: "api_key",
      label: "Self-hosted",
      secret: "sk-custom-0000",
      baseUrl: "https://llm.example/v1",
    })
  ).data as { id: string };
  const list = (await api(`/credentials/${created.id}/models`)).data as {
    supportsListing: boolean;
    models: string[];
  };
  expect(list.supportsListing).toBe(true);
  expect(list.models).toEqual(["local-model-1", "local-model-2"]);
  const modelCalls = calls.filter(
    (c) => c.url === "https://llm.example/v1/models",
  );
  expect(modelCalls).toHaveLength(1);
  expect(
    (modelCalls[0].init.headers as Record<string, string>).Authorization,
  ).toBe("Bearer sk-custom-0000");
}, 15000);

test("a provider that offers no listing reports it and never fetches", async () => {
  const created = (
    await api("/credentials", "POST", {
      provider: "custom",
      kind: "api_key",
      label: "No endpoint",
      secret: "sk-custom-noend-0000",
    })
  ).data as { id: string };
  const list = (await api(`/credentials/${created.id}/models`)).data as {
    supportsListing: boolean;
    models: string[];
    fetchedAt: string | null;
  };
  expect(list.supportsListing).toBe(false);
  expect(list.models).toEqual([]);
  expect(list.fetchedAt).toBeNull();
  expect(calls).toHaveLength(0);
}, 15000);

test("the model list never gates anything: an unlisted model still saves and serves", async () => {
  const credential = (
    await api("/credentials", "POST", {
      provider: "openrouter",
      kind: "api_key",
      label: "OpenRouter",
      secret: OPENROUTER_KEY,
    })
  ).data as { id: string };
  const route = await api("/routes", "POST", {
    name: "unlisted",
    description: "Free-text model not in any listing",
    credentialId: credential.id,
    model: "vendor/unlisted-model-name",
    fallbackRouteIds: [],
  });
  expect(route.status).toBe(201);
  // And the picker can be refreshed on demand.
  const refreshed = await api(
    `/credentials/${credential.id}/models`,
    "POST",
    {},
  );
  expect(refreshed.status).toBe(200);
}, 15000);
