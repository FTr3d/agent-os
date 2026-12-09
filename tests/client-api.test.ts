import { afterEach, expect, test, vi } from "vitest";
import { createDemoApi } from "../src/demo";
import type {
  AgentCreateRequest,
  ChatMessage,
  ChatSessionUpdateRequest,
} from "../shared/types";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });

/** Fresh HTTP-mode module (explicit non-demo VITE_DATA_MODE). */
const importHttpApi = async () => {
  vi.stubEnv("VITE_DATA_MODE", "");
  vi.resetModules();
  return (await import("../src/api")).httpApi;
};

const agentInput: AgentCreateRequest = {
  name: "Helper",
  driver: "openai-compatible",
  model: "gpt-test",
  baseUrl: "https://api.example.com/v1",
  systemPrompt: "You are helpful.",
  playbook: "",
  tools: ["date"],
};

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test("httpApi agents and chat methods mirror the endpoint contract (paths + payload shapes)", async () => {
  const fetchMock = vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) =>
      jsonResponse({ marker: "payload" }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const api = await importHttpApi();

  const results: unknown[] = [];
  results.push(await api.agents());
  results.push(await api.agentKeys());
  results.push(await api.createAgent(agentInput));
  results.push(await api.updateAgent("a/b c", { model: "gpt-test-2" }));
  results.push(await api.deleteAgent("agent-1"));
  results.push(await api.deleteAgent("agent-1", true));
  results.push(await api.chatSessions());
  results.push(await api.createChatSession({ agentId: "agent-1" }));
  results.push(await api.chatSession("session-1"));
  results.push(await api.updateChatSession("session-1", { title: "Renamed" }));
  results.push(await api.deleteChatSession("session-1"));
  results.push(await api.createChatTurn("session-1", "Hello", "turn-1"));
  results.push(await api.createChatTurn("session-1", "Hello again"));

  const calls = fetchMock.mock.calls.map(([url, init]) => ({
    url: String(url),
    method: (init as RequestInit | undefined)?.method ?? "GET",
    body:
      (init as RequestInit | undefined)?.body === undefined
        ? undefined
        : JSON.parse(String((init as RequestInit).body)),
  }));
  expect(calls).toEqual([
    { url: "/api/agents", method: "GET", body: undefined },
    { url: "/api/agents/keys", method: "GET", body: undefined },
    { url: "/api/agents", method: "POST", body: agentInput },
    {
      url: "/api/agents/a%2Fb%20c",
      method: "PATCH",
      body: { model: "gpt-test-2" },
    },
    { url: "/api/agents/agent-1", method: "DELETE", body: undefined },
    {
      url: "/api/agents/agent-1?force=1",
      method: "DELETE",
      body: undefined,
    },
    { url: "/api/chat/sessions", method: "GET", body: undefined },
    {
      url: "/api/chat/sessions",
      method: "POST",
      body: { agentId: "agent-1" },
    },
    { url: "/api/chat/sessions/session-1", method: "GET", body: undefined },
    {
      url: "/api/chat/sessions/session-1",
      method: "PATCH",
      body: { title: "Renamed" },
    },
    {
      url: "/api/chat/sessions/session-1",
      method: "DELETE",
      body: undefined,
    },
    {
      url: "/api/chat/sessions/session-1/turns",
      method: "POST",
      body: { message: "Hello", clientTurnId: "turn-1" },
    },
    {
      url: "/api/chat/sessions/session-1/turns",
      method: "POST",
      body: { message: "Hello again", clientTurnId: expect.any(String) },
    },
  ]);
  // The turn payload shape is exactly { message, clientTurnId }; when the
  // caller omits the key it is generated client-side (crypto.randomUUID()).
  const generated = (calls[12].body as { clientTurnId: string }).clientTurnId;
  expect(generated).toMatch(UUID);
  expect(generated).not.toBe("turn-1");
  // Every method resolves to the parsed JSON response body.
  expect(results).toEqual(
    Array.from({ length: 13 }, () => ({ marker: "payload" })),
  );
});

test("demo mode returns a non-empty session list and a turn with sources, without HTTP", async () => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  });
  const fetchMock = vi.fn().mockRejectedValue(new Error("HTTP selected"));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("VITE_DATA_MODE", "demo");
  vi.resetModules();
  const { api } = await import("../src/api");

  const agents = await api.agents();
  expect(agents.some((a) => a.name === "Demo · openai-compatible")).toBe(true);
  const sessions = await api.chatSessions();
  expect(sessions.length).toBeGreaterThan(0);
  const session = sessions[0];
  expect(session).toMatchObject({
    agentName: "Demo · openai-compatible",
    driver: "openai-compatible",
    providerThreadId: null,
  });

  const turn = await api.createChatTurn(session.id, "What is in my vault?");
  expect(turn.messages.length).toBe(2);
  const [userMsg, assistantMsg] = turn.messages;
  expect(userMsg).toMatchObject({
    role: "user",
    content: "What is in my vault?",
    model: null,
    toolEvents: [],
    clientTurnId: expect.any(String),
  });
  expect(userMsg.clientTurnId).toMatch(UUID);
  expect(assistantMsg.role).toBe("assistant");
  expect(assistantMsg.content.length).toBeGreaterThan(0);
  expect(assistantMsg.content).toMatch(/canned|no model ran/i);

  // Source chips come from tool events and point at demo workspace files
  // with real vault-shaped paths (Review Focus 3).
  expect(assistantMsg.toolEvents.length).toBeGreaterThan(0);
  const sources = assistantMsg.toolEvents.flatMap((event) => event.sources);
  expect(sources.length).toBe(2);
  const files = (await api.files("x-canonical")).map((file) => file.path);
  for (const source of sources) {
    expect(files).toContain(source.path);
    expect(source.path).toMatch(/^[^/]+\/.+\.md$/);
    expect(source.label).toBeTruthy();
  }
  expect(fetchMock).not.toHaveBeenCalled();
});

test("demo chat twin mirrors turn semantics: idempotent clientTurnId, drift 409, required fields", async () => {
  const api = createDemoApi(memoryStorage());
  const [session] = await api.chatSessions();
  const first = await api.createChatTurn(session.id, "Hello", "t-1");
  const replay = await api.createChatTurn(session.id, "Hello", "t-1");
  expect(replay).toEqual(first);
  const detail = await api.chatSession(session.id);
  expect(detail.messages.length).toBe(2);
  expect(detail.messages.map((m: ChatMessage) => m.clientTurnId)).toEqual([
    "t-1",
    "t-1",
  ]);

  await expect(api.createChatTurn(session.id, "x", "")).rejects.toMatchObject({
    status: 400,
  });
  await expect(api.createChatTurn(session.id, "", "t-2")).rejects.toMatchObject(
    { status: 400 },
  );
  await expect(api.createChatTurn("missing", "x", "t-3")).rejects.toMatchObject(
    { status: 404 },
  );
  await expect(
    api.createChatSession({ agentId: "missing" }),
  ).rejects.toMatchObject({ status: 404 });

  // Driver drift (Review Focus 1) is checked before dedupe and rejects.
  const [agent] = await api.agents();
  await api.updateAgent(agent.id, { driver: "hermes-local" });
  await expect(
    api.createChatTurn(session.id, "x", "t-1"),
  ).rejects.toMatchObject({ status: 409 });
});

test("demo agents/sessions twin the CRUD contract in memory", async () => {
  const api = createDemoApi(memoryStorage());
  const keys = await api.agentKeys();
  expect(keys.map((k) => k.driver)).toEqual([
    "openai-compatible",
    "hermes-cloud",
    "hermes-local",
  ]);
  for (const key of keys) {
    expect(key.set).toBe(false);
    expect(key.env).toBeTruthy();
  }

  await expect(
    api.createAgent({ ...agentInput, driver: "other" as never }),
  ).rejects.toMatchObject({ status: 400 });
  const created = await api.createAgent({
    ...agentInput,
    name: "Test helper",
    driver: "hermes-local",
  });
  // baseUrl is only meaningful for openai-compatible; hermes drivers carry "".
  expect(created.baseUrl).toBe("");
  const renamed = await api.updateAgent(created.id, { name: "Renamed" });
  expect(renamed).toMatchObject({ name: "Renamed" });
  await expect(api.updateAgent("missing", {})).rejects.toMatchObject({
    status: 404,
  });

  const session = await api.createChatSession({ agentId: created.id });
  expect(session).toMatchObject({
    agentId: created.id,
    agentName: "Renamed",
    driver: "hermes-local",
    title: "",
    providerThreadId: null,
  });

  // A bound session blocks deletion unless forced (server ?force=1).
  await expect(api.deleteAgent(created.id)).rejects.toMatchObject({
    status: 409,
  });
  expect(await api.deleteAgent(created.id, true)).toEqual({ id: created.id });
  expect((await api.chatSessions()).some((s) => s.id === session.id)).toBe(
    false,
  );

  const [seeded] = await api.chatSessions();
  const retitled = await api.updateChatSession(seeded.id, {
    title: "Renamed chat",
  } satisfies ChatSessionUpdateRequest);
  expect(retitled.title).toBe("Renamed chat");
  await expect(
    api.updateChatSession(seeded.id, {
      title: 42 as unknown as string,
    }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    api.updateChatSession("missing", { title: "x" }),
  ).rejects.toMatchObject({ status: 404 });
  await expect(api.deleteChatSession("missing")).rejects.toMatchObject({
    status: 404,
  });
  expect(await api.deleteChatSession(seeded.id)).toEqual({ id: seeded.id });
  expect(await api.chatSessions()).toEqual([]);
});
