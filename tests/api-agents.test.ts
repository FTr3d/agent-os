import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "./policy-fixture";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../server/app.js";

let root: string, server: Server, base: string;

type Recorded = { url: string; init: RequestInit };
type Reply = { status?: number; body: unknown };

let calls: Recorded[];
let reply: Reply;

/** Injected driver transport: records calls and replays the current reply. */
const fetchImpl: typeof fetch = async (input, init) => {
  calls.push({ url: String(input), init: init ?? {} });
  return new Response(JSON.stringify(reply.body), {
    status: reply.status ?? 200,
    headers: { "content-type": "application/json" },
  });
};

const completion = (content: string, model = "served-model"): Reply => ({
  body: { model, choices: [{ message: { role: "assistant", content } }] },
});

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-agents-"));
  seedReviewedPolicySync(root);
  calls = [];
  reply = completion("Mock reply");
  server = createApp(root, { fetchImpl }).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(async () => {
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  await rm(root, { recursive: true, force: true });
});

async function api(path: string, method = "GET", body?: unknown) {
  const res = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

const agentBody = {
  name: "Helper",
  driver: "openai-compatible",
  model: "gpt-test",
  baseUrl: "https://api.example.com/v1",
  systemPrompt: "You are helpful.",
  tools: ["date"],
};

const createAgent = async () => (await api("/agents", "POST", agentBody)).data;
const createSession = async (agentId: string) =>
  (await api("/chat/sessions", "POST", { agentId })).data;

/* Env names and canary values assembled from parts so tool-side secret
 * redaction cannot mangle the literals (see server/drivers.ts). */
const KEY_ENV = ["OPENAI", "API", "KEY"].join("_");
const TOKEN_ENV = ["HERMES", "TOKEN"].join("_");
const KEY_CANARY = ["sk", "canary", "not", "a", "real", "key"].join("-");
const LEAK_CANARY = ["sk", "canary", "upstream"].join("-");

test("create agent → create session → turn happy path persists 2 messages", async () => {
  reply = completion("Mock reply", "served-model");
  const agent = await createAgent();
  expect(agent.id).toBeTruthy();
  expect(agent).toMatchObject({
    name: "Helper",
    driver: "openai-compatible",
    tools: ["date"],
  });
  const session = await createSession(agent.id);
  expect(session).toMatchObject({
    agentId: agent.id,
    agentName: "Helper",
    driver: "openai-compatible",
    title: "",
    providerThreadId: null,
  });
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  expect(turn.status).toBe(200);
  expect(turn.data.messages.length).toBe(2);
  const [userMsg, assistantMsg] = turn.data.messages;
  expect(userMsg).toMatchObject({
    role: "user",
    content: "Hello",
    model: null,
    toolEvents: [],
    clientTurnId: "turn-1",
  });
  expect(assistantMsg).toMatchObject({
    role: "assistant",
    content: "Mock reply",
    model: "served-model",
    toolEvents: [],
    clientTurnId: "turn-1",
  });
  expect(userMsg.id).toBeTruthy();
  expect(assistantMsg.id).toBeTruthy();
  expect(calls.length).toBe(1);
  expect(calls[0].url).toBe("https://api.example.com/v1/chat/completions");
  const detail = await api(`/chat/sessions/${session.id}`);
  expect(detail.status).toBe(200);
  expect(detail.data.session).toMatchObject({ id: session.id });
  expect(detail.data.messages).toEqual(turn.data.messages);
  expect(detail.data.messages.length).toBe(2);
});

test("turn on a drifted session is 409 driver-drift before dedupe and never calls the driver", async () => {
  const agent = await createAgent();
  const session = await createSession(agent.id);
  const first = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  expect(first.status).toBe(200);
  expect(calls.length).toBe(1);
  const patched = await api(`/agents/${agent.id}`, "PATCH", {
    driver: "hermes-local",
  });
  expect(patched.status).toBe(200);
  // A retried (already-stored) turn must still be refused: drift is checked
  // before dedupe, so the pair is never replayed on the new driver.
  const retry = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  expect(retry.status).toBe(409);
  expect(retry.data.code).toBe("driver-drift");
  const fresh = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello again",
    clientTurnId: "turn-2",
  });
  expect(fresh.status).toBe(409);
  expect(fresh.data.code).toBe("driver-drift");
  expect(calls.length).toBe(1);
});

test("duplicate clientTurnId returns the stored pair without re-calling the driver", async () => {
  const agent = await createAgent();
  const session = await createSession(agent.id);
  const first = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  expect(first.status).toBe(200);
  expect(calls.length).toBe(1);
  const again = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  expect(again.status).toBe(200);
  expect(again.data.messages).toEqual(first.data.messages);
  expect(calls.length).toBe(1);
  const detail = await api(`/chat/sessions/${session.id}`);
  expect(detail.data.messages).toEqual(first.data.messages);
  expect(detail.data.messages.length).toBe(2);
});

test("turns require clientTurnId and message", async () => {
  const agent = await createAgent();
  const session = await createSession(agent.id);
  expect(
    (await api(`/chat/sessions/${session.id}/turns`, "POST", { message: "Hi" }))
      .status,
  ).toBe(400);
  expect(
    (
      await api(`/chat/sessions/${session.id}/turns`, "POST", {
        clientTurnId: "turn-1",
      })
    ).status,
  ).toBe(400);
  expect(calls.length).toBe(0);
});

test("upstream 401 fails the turn with a generic 502 and never surfaces the upstream body", async () => {
  reply = {
    status: 401,
    body: { error: "invalid bearer " + LEAK_CANARY },
  };
  const agent = await createAgent();
  const session = await createSession(agent.id);
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  expect(turn.status).toBe(502);
  expect(turn.data.error).toBe("driver authentication failed");
  expect(JSON.stringify(turn.data)).not.toContain(LEAK_CANARY);
  expect(JSON.stringify(turn.data)).not.toContain("invalid bearer");
  // A failed turn persists nothing.
  const detail = await api(`/chat/sessions/${session.id}`);
  expect(detail.data.messages).toEqual([]);
});

test("/agents/keys reports set/unset without values", async () => {
  const savedKey = process.env[KEY_ENV];
  const savedToken = process.env[TOKEN_ENV];
  process.env[KEY_ENV] = KEY_CANARY;
  delete process.env[TOKEN_ENV];
  try {
    const res = await api("/agents/keys");
    expect(res.status).toBe(200);
    expect(res.data).toEqual([
      { driver: "openai-compatible", env: "OPENAI_API_KEY", set: true },
      { driver: "hermes-cloud", env: "HERMES_TOKEN", set: false },
      { driver: "hermes-local", env: "HERMES_TOKEN", set: false },
    ]);
    expect(JSON.stringify(res.data)).not.toContain(KEY_CANARY);
  } finally {
    if (savedKey === undefined) delete process.env[KEY_ENV];
    else process.env[KEY_ENV] = savedKey;
    if (savedToken === undefined) delete process.env[TOKEN_ENV];
    else process.env[TOKEN_ENV] = savedToken;
  }
});

test("unauthenticated requests are 401 when a password is configured", async () => {
  const authed = createApp(root, { env: { AGENT_OS_PASSWORD: "pw" } }).listen(
    0,
    "127.0.0.1",
  );
  await new Promise<void>((r) => authed.once("listening", r));
  try {
    const port = (authed.address() as { port: number }).port;
    const getRes = await fetch(`http://127.0.0.1:${port}/api/agents`);
    expect(getRes.status).toBe(401);
    const postRes = await fetch(`http://127.0.0.1:${port}/api/agents`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(agentBody),
    });
    expect(postRes.status).toBe(401);
  } finally {
    await new Promise<void>((r) => authed.close(() => r()));
  }
});

test("deleting an agent with sessions is 409 unless force=1, which trashes the sessions", async () => {
  const agent = await createAgent();
  const session = await createSession(agent.id);
  const refused = await api(`/agents/${agent.id}`, "DELETE");
  expect(refused.status).toBe(409);
  expect(refused.data.code).toBe("agent-in-use");
  expect((await api("/agents")).data.length).toBe(1);
  expect((await api("/chat/sessions")).data.length).toBe(1);
  const forced = await api(`/agents/${agent.id}?force=1`, "DELETE");
  expect(forced.status).toBe(200);
  expect((await api("/agents")).data).toEqual([]);
  expect((await api("/chat/sessions")).data).toEqual([]);
  const trash = (await api("/trash")).data;
  expect(trash.length).toBe(1);
  expect(trash[0].kind).toBe("chat-session");
  expect(JSON.parse(trash[0].content).session.id).toBe(session.id);
});

test("session rename and delete route through the trash", async () => {
  const agent = await createAgent();
  expect((await api("/chat/sessions", "POST", {})).status).toBe(400);
  expect((await api("/chat/sessions", "POST", { agentId: "missing" })).status).toBe(
    404,
  );
  const session = await createSession(agent.id);
  const renamed = await api(`/chat/sessions/${session.id}`, "PATCH", {
    title: "My thread",
  });
  expect(renamed.status).toBe(200);
  expect(renamed.data.title).toBe("My thread");
  const removed = await api(`/chat/sessions/${session.id}`, "DELETE");
  expect(removed.status).toBe(200);
  expect((await api(`/chat/sessions/${session.id}`)).status).toBe(404);
  const trash = (await api("/trash")).data;
  expect(trash.length).toBe(1);
  expect(trash[0].kind).toBe("chat-session");
  expect(JSON.parse(trash[0].content).session.title).toBe("My thread");
});
