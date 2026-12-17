import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";

/* Route dispatch and the agent default route (agent-wiring plan, T3):
 * migration on load, save validation, and turns that run through the
 * generated route. All provider transport is scripted — no real network. */

const MASTER = "route-turn-master-secret";
const KEY_ENV = ["OPENAI", "API", "KEY"].join("_");
const INSTANCE_KEY = "sk-route-turn-instance-key";

let root: string, server: Server, base: string;
let savedKeyEnv: string | undefined;

type Recorded = { url: string; init: RequestInit };
let calls: Recorded[];
let reply: { status?: number; body: unknown };

const fetchImpl: typeof fetch = async (input, init) => {
  calls.push({ url: String(input), init: init ?? {} });
  return new Response(JSON.stringify(reply.body), {
    status: reply.status ?? 200,
    headers: { "content-type": "application/json" },
  });
};

beforeEach(async () => {
  savedKeyEnv = process.env[KEY_ENV];
  delete process.env[KEY_ENV];
  root = await mkdtemp(join(tmpdir(), "agent-os-routes-turns-"));
  seedReviewedPolicySync(root);
  calls = [];
  reply = {
    body: {
      model: "served-model",
      choices: [{ message: { role: "assistant", content: "Mock reply" } }],
    },
  };
  const app = createApp(root, { fetchImpl, env: { AGENT_OS_SECRET: MASTER } });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  await app.locals.ready;
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

/** Remove the fixture root with retries: teardown can race in-flight IO. */
async function rmRetry(path: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await rm(path, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      });
      return;
    } catch (error) {
      if (attempt >= 4) throw error;
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
    }
  }
}

afterEach(async () => {
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  await rmRetry(root);
  if (savedKeyEnv === undefined) delete process.env[KEY_ENV];
  else process.env[KEY_ENV] = savedKeyEnv;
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

const agentBody = {
  name: "Helper",
  driver: "openai-compatible",
  model: "gpt-test",
  baseUrl: "https://api.example.com/v1",
  systemPrompt: "You are helpful.",
  tools: [],
};

/** Boot a second app instance on the same data root: the load-time repair runs. */
async function reboot(env: Record<string, string> = {}) {
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  const app = createApp(root, {
    fetchImpl,
    env: { AGENT_OS_SECRET: MASTER, ...env },
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  await app.locals.ready;
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}

test("a pre-existing openai-compatible agent gains a generated route on load", async () => {
  process.env[KEY_ENV] = INSTANCE_KEY;
  const agent = (await api("/agents", "POST", agentBody)).data as {
    id: string;
  };
  await reboot({ [KEY_ENV]: INSTANCE_KEY, OPENAI_API_KEY: INSTANCE_KEY });
  const routes = (await api("/routes")).data as unknown as {
    name: string;
    model: string;
    baseUrl: string;
    fallbackRouteIds: string[];
  }[];
  expect(routes).toHaveLength(1);
  const route = routes[0];
  expect(route).toMatchObject({
    name: "Helper",
    model: "gpt-test",
    baseUrl: "https://api.example.com/v1",
    fallbackRouteIds: [],
  });
  const updated = (await api("/agents/" + agent.id)).data;
  void updated;
  const agents = (await api("/agents")).data as unknown as {
    id: string;
    defaultRouteId?: string | null;
  }[];
  const migrated = agents.find((a) => a.id === agent.id)!;
  expect(typeof migrated.defaultRouteId).toBe("string");
  // The generated route's credential carries the legacy env key, set.
  const credentials = (await api("/credentials")).data as unknown as {
    label: string;
    provider: string;
    set: boolean;
  }[];
  expect(credentials).toHaveLength(1);
  expect(credentials[0]).toMatchObject({
    label: "Helper",
    provider: "custom",
    set: true,
  });
});

test("the migrated agent answers its next turn through the generated route", async () => {
  process.env[KEY_ENV] = INSTANCE_KEY;
  const agent = (await api("/agents", "POST", agentBody)).data as {
    id: string;
  };
  await reboot({ [KEY_ENV]: INSTANCE_KEY, OPENAI_API_KEY: INSTANCE_KEY });
  const routes = (await api("/routes")).data as unknown as { name: string }[];
  const session = (await api("/chat/sessions", "POST", { agentId: agent.id }))
    .data as { id: string };
  calls = [];
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  expect(turn.status).toBe(200);
  expect(calls).toHaveLength(1);
  // The route mirrors the legacy fields: same endpoint, same model, and the
  // generated credential's stored key (sealed at migration) as bearer.
  expect(calls[0].url).toBe("https://api.example.com/v1/chat/completions");
  const headers = calls[0].init.headers as Record<string, string>;
  expect(headers.Authorization).toBe(`Bearer ${INSTANCE_KEY}`);
  const sent = JSON.parse(String(calls[0].init.body)) as { model: string };
  expect(sent.model).toBe("gpt-test");
  const detail = (await api(`/chat/sessions/${session.id}`, "GET")).data as {
    messages: { role: string; route?: string | null; model: string | null }[];
  };
  expect(detail.messages[1].model).toBe("served-model");
  expect(detail.messages[1].route).toBe(routes[0].name);
}, 15000);

test("without a stored key the migrated agent keeps answering on its legacy fields and the save is refused until a key exists", async () => {
  const agent = (await api("/agents", "POST", agentBody)).data as {
    id: string;
  };
  await reboot();
  const credentials = (await api("/credentials")).data as unknown as {
    id: string;
    set: boolean;
  }[];
  expect(credentials).toHaveLength(1);
  expect(credentials[0].set).toBe(false);
  const session = (await api("/chat/sessions", "POST", { agentId: agent.id }))
    .data as { id: string };
  calls = [];
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  expect(turn.status).toBe(200);
  // Mirror dispatch: the agent's own endpoint, no bearer (none in the env).
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe("https://api.example.com/v1/chat/completions");
  expect(
    (calls[0].init.headers as Record<string, string>).Authorization,
  ).toBeUndefined();
  // The plan's acceptance: an agent pointed at a placeholder route cannot
  // be saved — a rename is refused until the credential gets its key.
  const rename = await api("/agents/" + agent.id, "PATCH", { name: "Renamed" });
  expect(rename.status).toBe(400);
  expect(rename.data.code).toBe("default-route-placeholder");
}, 15000);

test("saving an agent onto a missing route is refused; a real route is accepted and served", async () => {
  process.env[KEY_ENV] = INSTANCE_KEY;
  const credential = (
    await api("/credentials", "POST", {
      provider: "openrouter",
      kind: "api_key",
      label: "OpenRouter",
      secret: "sk-or-route-9999",
    })
  ).data as { id: string };
  const missing = await api("/agents", "POST", {
    ...agentBody,
    defaultRouteId: "no-such-route",
  });
  expect(missing.status).toBe(400);
  expect(missing.data.code).toBe("default-route-missing");
  const route = (
    await api("/routes", "POST", {
      name: "openrouter-general",
      description: "General-purpose OpenRouter execution",
      credentialId: credential.id,
      model: "openrouter/auto",
      fallbackRouteIds: [],
    })
  ).data as { id: string; baseUrl: string };
  expect(route.baseUrl).toBe("");
  const created = (
    await api("/agents", "POST", {
      ...agentBody,
      defaultRouteId: route.id,
    })
  ).data as { id: string; defaultRouteId?: string | null };
  expect(created.defaultRouteId).toBe(route.id);
  const session = (await api("/chat/sessions", "POST", { agentId: created.id }))
    .data as { id: string };
  calls = [];
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-2",
  });
  expect(turn.status).toBe(200);
  // Route dispatch: provider endpoint (openrouter), stored credential bearer,
  // the route's model.
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
  expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(
    "Bearer sk-or-route-9999",
  );
  expect(
    (JSON.parse(String(calls[0].init.body)) as { model: string }).model,
  ).toBe("openrouter/auto");
}, 15000);

test("an agent update keeps its default route and releases it with null", async () => {
  process.env[KEY_ENV] = INSTANCE_KEY;
  const credential = (
    await api("/credentials", "POST", {
      provider: "openrouter",
      kind: "api_key",
      label: "OpenRouter",
      secret: "sk-or-release-0000",
    })
  ).data as { id: string };
  const route = (
    await api("/routes", "POST", {
      name: "release-route",
      description: "Release test route",
      credentialId: credential.id,
      model: "openrouter/auto",
      fallbackRouteIds: [],
    })
  ).data as { id: string };
  const agent = (
    await api("/agents", "POST", {
      ...agentBody,
      defaultRouteId: route.id,
    })
  ).data as { id: string; defaultRouteId?: string | null };
  // An unrelated patch keeps the saved default route.
  const kept = (await api("/agents/" + agent.id, "PATCH", { name: "Helper 2" }))
    .data as {
    defaultRouteId?: string | null;
  };
  expect(kept.defaultRouteId).toBe(route.id);
  const session = (await api("/chat/sessions", "POST", { agentId: agent.id }))
    .data as { id: string };
  calls = [];
  await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-3",
  });
  expect(calls[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
  // null releases the agent back to its legacy driver fields.
  const released = (
    await api("/agents/" + agent.id, "PATCH", {
      defaultRouteId: null,
    })
  ).data as { defaultRouteId?: string | null };
  expect(released.defaultRouteId).toBeNull();
  const session2 = (await api("/chat/sessions", "POST", { agentId: agent.id }))
    .data as { id: string };
  calls = [];
  const detail = await api(`/chat/sessions/${session2.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-4",
  });
  expect(detail.status).toBe(200);
  // Legacy dispatch: the agent's own endpoint; the env key is the bearer.
  expect(calls[0].url).toBe("https://api.example.com/v1/chat/completions");
  const detailData = (await api(`/chat/sessions/${session2.id}`, "GET"))
    .data as {
    messages: { route?: string | null }[];
  };
  expect(detailData.messages[1].route).toBeNull();
}, 15000);

test("restart adopts a matching route created before the agent was linked", async () => {
  const agent = (await api("/agents", "POST", agentBody)).data;
  const credential = (
    await api("/credentials", "POST", {
      provider: "custom",
      kind: "api_key",
      label: "Helper",
      secret: INSTANCE_KEY,
    })
  ).data;
  const route = await api("/routes", "POST", {
    name: agentBody.name,
    description: "Existing mirror",
    model: agentBody.model,
    baseUrl: agentBody.baseUrl,
    credentialId: credential.id,
    fallbackRouteIds: [],
  });
  expect(route.status).toBe(201);
  await reboot({ OPENAI_API_KEY: INSTANCE_KEY });
  expect((await api("/routes")).data).toHaveLength(1);
  expect((await api("/agents")).data).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: agent.id, defaultRouteId: route.data.id }),
    ]),
  );
});
