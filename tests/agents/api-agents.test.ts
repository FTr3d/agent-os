import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";

let root: string, server: Server, base: string;

type Recorded = { url: string; init: RequestInit };
type Reply = {
  status?: number;
  body: unknown;
  /** The upstream received the call (committed) but the response is lost. */
  loseResponse?: boolean;
};

/** Every app fixture is retained and settled before its directory is removed. */
type AppFixture = {
  app: ReturnType<typeof createApp>;
  server: Server;
};
let fixtures: AppFixture[] = [];

/**
 * Boot an app fixture on an ephemeral port and settle its initialization
 * before the test touches it: an unsettled app must never race the fixture's
 * directory removal (the CI ENOTEMPTY failure mode).
 */
async function startApp(
  options: Parameters<typeof createApp>[1] = {},
): Promise<{
  app: ReturnType<typeof createApp>;
  server: Server;
  base: string;
}> {
  const app = createApp(root, { fetchImpl, ...options });
  const newServer = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => newServer.once("listening", r));
  await app.locals.ready;
  fixtures.push({ app, server: newServer });
  return {
    app,
    server: newServer,
    base: `http://127.0.0.1:${(newServer.address() as { port: number }).port}`,
  };
}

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

let calls: Recorded[];
let reply: Reply | Reply[];

/** Injected driver transport: records calls and replays the current reply. */
const fetchImpl: typeof fetch = async (input, init) => {
  calls.push({ url: String(input), init: init ?? {} });
  const current = Array.isArray(reply)
    ? reply[Math.min(calls.length - 1, reply.length - 1)]
    : reply;
  if (current.loseResponse) throw new TypeError("response lost");
  return new Response(JSON.stringify(current.body), {
    status: current.status ?? 200,
    headers: { "content-type": "application/json" },
  });
};

/** A first reply asking for one native tool call, then a final reply. */
const toolTurn = (
  name: string,
  args: Record<string, unknown>,
  finalText = "Done",
): Reply[] => [
  {
    body: {
      model: "served-model",
      choices: [
        {
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call-1",
                type: "function",
                function: { name, arguments: JSON.stringify(args) },
              },
            ],
          },
        },
      ],
    },
  },
  completion(finalText),
];

const completion = (content: string, model = "served-model"): Reply => ({
  body: { model, choices: [{ message: { role: "assistant", content } }] },
});

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-agents-"));
  seedReviewedPolicySync(root);
  calls = [];
  reply = completion("Mock reply");
  fixtures = [];
  ({ server, base } = await startApp());
});
afterEach(async () => {
  // Retain-then-settle: every app's initialization is complete before any
  // server closes and before the fixture directory is removed.
  for (const fixture of fixtures.splice(0).reverse()) {
    await fixture.app.locals.ready.catch(() => {});
    await new Promise<void>((r) => fixture.server.close(() => r()));
  }
  await rmRetry(root);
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

/** The workspace the gate checks; grants must name exactly this id. */
const WORKSPACE_ID = "x-canonical";
const createGrant = async (
  principal: string,
  scope: Record<string, unknown>,
  verbs: string[],
) =>
  api("/grants", "POST", {
    principal,
    scope: { workspaceId: WORKSPACE_ID, globs: [], notePaths: [], ...scope },
    verbs,
  });

/* Env names and canary values assembled from parts so tool-side secret
 * redaction cannot mangle the literals (see domain/agents/drivers.ts). */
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
  // CHANGED (finding 4 ruling): the turn's user intent now persists BEFORE
  // dispatch, so a failed turn leaves exactly the intent message (no reply).
  const detail = await api(`/chat/sessions/${session.id}`);
  expect(detail.data.messages.length).toBe(1);
  expect(detail.data.messages[0]).toMatchObject({
    role: "user",
    content: "Hello",
    clientTurnId: "turn-1",
  });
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
  // The second app is retained and settled like every other fixture; its
  // teardown happens in afterEach before the directory is removed.
  const { base: authedBase } = await startApp({
    env: { AGENT_OS_PASSWORD: "pw" },
  });
  const getRes = await fetch(`${authedBase}/api/agents`);
  expect(getRes.status).toBe(401);
  const postRes = await fetch(`${authedBase}/api/agents`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(agentBody),
  });
  expect(postRes.status).toBe(401);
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
  expect(
    (await api("/chat/sessions", "POST", { agentId: "missing" })).status,
  ).toBe(404);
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

/* ------------------------------------------------------------------ *
 * Finding 1 regressions: chat tool calls carry the chat session binding
 * into every policy.effective call, so session-scoped grants apply.
 * ------------------------------------------------------------------ */

const toolAgentBody = { ...agentBody, tools: ["note_read"] };
const principalFor = (agent: { id: string }) =>
  `agent:openai-compatible:${agent.id}`;

test("a session-scoped allow grant takes effect for tool calls in that chat session", async () => {
  await mkdir(join(root, "workspace", "Projects"), { recursive: true });
  await writeFile(
    join(root, "workspace", "Projects", "alpha.md"),
    "# Alpha\n\nThe launch budget lives here.\n",
  );
  const agent = (await api("/agents", "POST", toolAgentBody)).data;
  const session = await createSession(agent.id);
  // Only a grant scoped to THIS chat session may read the note: without the
  // session binding the gate would deny every tool read.
  const granted = await createGrant(
    principalFor(agent),
    { notePaths: ["Projects/alpha.md"], sessionId: session.id },
    ["read"],
  );
  expect(granted.status).toBe(201);
  reply = toolTurn(
    "note_read",
    { path: "Projects/alpha.md" },
    "The launch budget lives here.",
  );
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Read alpha",
    clientTurnId: "turn-1",
  });
  expect(turn.status).toBe(200);
  const assistant = turn.data.messages[1];
  expect(assistant.toolEvents).toHaveLength(1);
  expect(assistant.toolEvents[0]).toMatchObject({
    tool: "note_read",
    sources: [{ path: "Projects/alpha.md" }],
  });
  expect(assistant.content).toBe("The launch budget lives here.");
  const messages = JSON.parse(String(calls[1].init.body)).messages;
  const toolReply = messages.find(
    (message: { role: string }) => message.role === "tool",
  );
  expect(toolReply.content).toContain(assistant.toolEvents[0].summary);
  expect(toolReply.content).toContain("revision ");
  expect(toolReply.content).toContain("The launch budget lives here.");
});

test("a session-restrictive grant overrides a broad allow grant inside that session", async () => {
  await mkdir(join(root, "workspace", "Projects"), { recursive: true });
  await writeFile(
    join(root, "workspace", "Projects", "alpha.md"),
    "# Alpha\n\nThe launch budget lives here.\n",
  );
  const agent = (await api("/agents", "POST", toolAgentBody)).data;
  const session = await createSession(agent.id);
  // A broad allow grant would permit the read on its own...
  const broad = await createGrant(principalFor(agent), { globs: ["**"] }, [
    "read",
  ]);
  expect(broad.status).toBe(201);
  // ...but the more specific session grant does not include `read`, and the
  // most specific binding wins, so the tool call must be denied.
  const restrictive = await createGrant(
    principalFor(agent),
    { notePaths: ["Projects/alpha.md"], sessionId: session.id },
    ["write"],
  );
  expect(restrictive.status).toBe(201);
  reply = toolTurn("note_read", { path: "Projects/alpha.md" });
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Read alpha",
    clientTurnId: "turn-1",
  });
  expect(turn.status).toBe(403);
  expect(String(turn.data.error)).toContain("does not allow read");
});

/* ------------------------------------------------------------------ *
 * Finding 2 regressions: a bounded turn deadline plus a health probe
 * that stays responsive while a provider turn is stalled.
 * ------------------------------------------------------------------ */

test("a stalled provider cannot hold the app: health responds while the turn is pending and the turn fails with the typed timeout", async () => {
  // This app's transport stalls every driver call until the turn's
  // AbortSignal (its deadline) fires.
  const stallFetch: typeof fetch = async (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      const fail = () => reject(signal?.reason ?? new Error("aborted"));
      if (signal?.aborted) fail();
      else signal?.addEventListener("abort", fail);
    });
  const { base: stalledBase } = await startApp({
    fetchImpl: stallFetch,
    turnTimeoutMs: 1500,
  });
  const origin = stalledBase;
  const agentRes = await fetch(`${origin}/api/agents`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(agentBody),
  });
  const agent = await agentRes.json();
  const sessionRes = await fetch(`${origin}/api/chat/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agentId: agent.id }),
  });
  const session = await sessionRes.json();
  const turnPromise = fetch(`${origin}/api/chat/sessions/${session.id}/turns`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Hello", clientTurnId: "turn-1" }),
  }).then(async (res) => ({ status: res.status, data: await res.json() }));
  // The health probe answers well before the turn's deadline while the
  // turn is still pending: a stalled provider never blocks it.
  const health = await fetch(`${origin}/api/health`, {
    signal: AbortSignal.timeout(1000),
  });
  expect(health.status).toBe(200);
  const settled = await Promise.race([
    turnPromise.then(() => "turn"),
    new Promise((r) => setTimeout(() => r("pending"), 300)),
  ]);
  expect(settled).toBe("pending");
  const turn = await turnPromise;
  expect(turn.status).toBe(504);
  expect(turn.data.code).toBe("turn-timeout");
});

/* ------------------------------------------------------------------ *
 * Finding 3 regressions: chat-session trash records discriminate by
 * kind — they restore into the session store and never become notes.
 * ------------------------------------------------------------------ */

test("a deleted chat session restores from trash into the sessions/messages stores", async () => {
  const agent = await createAgent();
  const session = await createSession(agent.id);
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  expect(turn.status).toBe(200);
  expect((await api(`/chat/sessions/${session.id}`, "DELETE")).status).toBe(
    200,
  );
  const trashed = (await api("/trash")).data;
  expect(trashed.length).toBe(1);
  expect(trashed[0].kind).toBe("chat-session");
  const restored = await api("/restore", "POST", { id: trashed[0].id });
  expect(restored.status).toBe(200);
  expect(restored.data.id).toBe(session.id);
  const detail = await api(`/chat/sessions/${session.id}`);
  expect(detail.status).toBe(200);
  expect(detail.data.session).toMatchObject({ id: session.id });
  expect(detail.data.messages).toEqual(turn.data.messages);
  expect((await api("/trash")).data).toEqual([]);
  // The serialized transcript never leaked into the vault as a note.
  const files = (await api("/files")).data;
  expect(
    files.some((entry: { path: string }) =>
      entry.path.startsWith("chat-sessions/"),
    ),
  ).toBe(false);
});

test("restoring a chat-session record with a file target override is rejected", async () => {
  const agent = await createAgent();
  const session = await createSession(agent.id);
  await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  await api(`/chat/sessions/${session.id}`, "DELETE");
  const trashed = (await api("/trash")).data;
  expect(trashed.length).toBe(1);
  const refused = await api("/restore", "POST", {
    id: trashed[0].id,
    to: "leaked.md",
  });
  expect(refused.status).toBe(400);
  expect(String(refused.data.error)).toContain("file target is not accepted");
  // Nothing was written to the vault and the record was not consumed.
  const files = (await api("/files")).data;
  expect(
    files.some((entry: { path: string }) => entry.path === "leaked.md"),
  ).toBe(false);
  expect((await api("/trash")).data.length).toBe(1);
});

/* ------------------------------------------------------------------ *
 * Finding 4 regressions: turn intent persists before dispatch; a turn
 * whose intent exists without a completed reply is outcome-unknown and
 * is NEVER re-dispatched — no double-send, ever (residual ruling).
 * ------------------------------------------------------------------ */

test("an outcome-unknown turn is never re-dispatched: resume:true and plain retries return the typed contract with zero driver calls", async () => {
  // The upstream receives (commits) the first send but the response is lost.
  reply = { body: {}, loseResponse: true };
  const agent = await createAgent();
  const session = await createSession(agent.id);
  const first = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  expect(first.status).toBe(502);
  // The intent was persisted before dispatch: the transcript already holds
  // the user message, and the outcome is now unknown.
  const afterFailure = await api(`/chat/sessions/${session.id}`);
  expect(afterFailure.data.messages.length).toBe(1);
  expect(afterFailure.data.messages[0]).toMatchObject({
    role: "user",
    content: "Hello",
    clientTurnId: "turn-1",
  });
  // A plain duplicate is never re-dispatched automatically: it gets the
  // in-flight/unknown state instead of a second upstream send.
  const duplicate = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  expect(duplicate.status).toBe(409);
  expect(duplicate.data.code).toBe("turn-outcome-unknown");
  expect(calls.length).toBe(1);
  // CHANGED (residual fix): `resume: true` no longer re-dispatches — it
  // returns the SAME typed outcome-unknown contract with ZERO driver calls.
  // The old contract (exactly one more upstream send on resume) WAS the
  // double-send bug: the first dispatch's upstream commit is uncertain, so a
  // re-dispatch could post the same message twice. (This test previously
  // pinned that two-send contract.)
  const resumed = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
    resume: true,
  });
  expect(resumed.status).toBe(409);
  expect(resumed.data.code).toBe("turn-outcome-unknown");
  expect(calls.length).toBe(1);
  // Still exactly one stored message: the failed message is never silently
  // re-sent and never duplicated.
  const still = await api(`/chat/sessions/${session.id}`);
  expect(still.data.messages.length).toBe(1);
  expect(
    still.data.messages.filter((m: { role: string }) => m.role === "user")
      .length,
  ).toBe(1);
  // Recovery is a NEW turn under a fresh clientTurnId: it dispatches exactly
  // once, and only a completed pair is ever replayed afterwards.
  reply = completion("Recovered");
  const fresh = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello again",
    clientTurnId: "turn-2",
  });
  expect(fresh.status).toBe(200);
  expect(fresh.data.messages[1]).toMatchObject({
    role: "assistant",
    content: "Recovered",
    clientTurnId: "turn-2",
  });
  expect(calls.length).toBe(2);
  // A completed turn replays on any repeat (resume included) without another
  // dispatch.
  const replay = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello again",
    clientTurnId: "turn-2",
    resume: true,
  });
  expect(replay.status).toBe(200);
  expect(replay.data.messages).toEqual(fresh.data.messages);
  expect(calls.length).toBe(2);
});

/* ------------------------------------------------------------------ *
 * Finding 5 regressions: an upstream thread gone (404/410) clears the
 * stored providerThreadId and surfaces the typed context-lost error.
 * ------------------------------------------------------------------ */

test("an upstream thread gone clears providerThreadId and fails with the typed provider-context-lost error", async () => {
  /** Hermes chat replies are `{ message: { content }, runtime }` shaped. */
  const hermesChat = (content: string): Reply => ({
    body: { message: { role: "assistant", content }, runtime: {} },
  });
  // Turn 1: create upstream session thread-1 and serve a reply. Turn 2:
  // the stored thread is gone upstream (session-not-found class).
  reply = [
    { status: 201, body: { session: { id: "thread-1" } } },
    hermesChat("Hi there"),
    { status: 404, body: { error: "session not found" } },
  ];
  const agent = (
    await api("/agents", "POST", { ...agentBody, driver: "hermes-local" })
  ).data;
  const session = await createSession(agent.id);
  const first = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  expect(first.status).toBe(200);
  expect(
    (await api(`/chat/sessions/${session.id}`)).data.session,
  ).toMatchObject({ providerThreadId: "thread-1" });
  const second = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Are you there?",
    clientTurnId: "turn-2",
  });
  expect(second.status).toBe(409);
  expect(second.data.code).toBe("provider-context-lost");
  expect(second.data.error).toBe(
    "provider context lost — continue in a new session",
  );
  // The stored thread id is cleared; the next turn will start a fresh
  // upstream session instead of silently resending to a dead thread.
  expect(
    (await api(`/chat/sessions/${session.id}`)).data.session,
  ).toMatchObject({ providerThreadId: null });
  // No silent resend: the dead thread was addressed exactly once.
  expect(calls.length).toBe(3);
});

test("the production chat path executes a selected calendar read over the wired Events service (findings 1 and 3)", async () => {
  // Seed the store through the same HTTP API the calendar UI reads.
  const calendar = (await api("/calendars", "POST", { name: "Work" })).data;
  await api("/events", "POST", {
    calendar_id: calendar.id,
    title: "Standup",
    starts_at: "2026-12-14T09:00:00Z",
    ends_at: "2026-12-14T09:30:00Z",
  });
  reply = toolTurn(
    "calendar_list_events",
    { from: "2026-12-13", to: "2026-12-15" },
    "Only the standup is on the 14th.",
  );
  const agent = (
    await api("/agents", "POST", {
      ...agentBody,
      tools: ["calendar.list_events"],
    })
  ).data;
  const session = await createSession(agent.id);
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "What is on the 14th?",
    clientTurnId: "turn-1",
  });
  expect(turn.status).toBe(200);
  const [, assistant] = turn.data.messages;
  // The tool ran on the app's own Events service (same data the API serves)
  // and was recorded under its internal id.
  expect(assistant.toolEvents[0].tool).toBe("calendar.list_events");
  expect(assistant.toolEvents[0].summary).toContain("Listed 1 calendar event");
  expect(assistant.toolEvents[0].sources).toEqual([]);
  expect(assistant.content).toBe("Only the standup is on the 14th.");
  // The advertisement used the provider wire name (no "." in the request).
  const first = JSON.parse(String(calls[0].init.body));
  expect(
    (first.tools as { function: { name: string } }[]).map(
      (tool) => tool.function.name,
    ),
  ).toEqual(["calendar_list_events"]);
  // The follow-up request carried the tool result for the model.
  const second = JSON.parse(String(calls[1].init.body));
  const messages = second.messages as { role: string; content?: unknown }[];
  const toolMessage = messages.at(-1);
  expect(toolMessage?.role).toBe("tool");
  const payload = JSON.parse(String(toolMessage?.content)) as {
    total: number;
    truncated: boolean;
    events: { title: string }[];
  };
  expect(payload.total).toBe(1);
  expect(payload.truncated).toBe(false);
  expect(payload.events[0].title).toBe("Standup");
});
