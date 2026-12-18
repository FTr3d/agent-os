import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DriverTurnInput } from "../../domain/agents/drivers.js";
import { runTurn } from "../../domain/agents/drivers.js";
import { ApiError } from "../../domain/core/store.js";
import type { AgentConfig, ChatMessage } from "../../shared/types.js";

/**
 * Hermes driver (cloud + local). Wire contract, verified against the installed
 * Hermes API server source (`gateway/platforms/api_server.py`):
 *   first turn: `POST ${base}/api/sessions` → `{ session: { id } }` (201);
 *   every turn: `POST ${base}/api/sessions/:id/chat` with `{ message, model? }`
 *   → `{ message: { role, content }, runtime: { model? } }` plus the
 *   `X-Hermes-Session-Id` response header (the authoritative thread id).
 * Hermes owns context: history is NEVER replayed; Hermes executes its own
 * tools, so `toolEvents` is always empty and its tool-summary text just rides
 * in the reply.
 */
const TOKEN = "hermes-test-token";
const TOKEN_ENV = "HERMES_TOKEN";
const URL_ENV = "HERMES_URL";
const PORT_ENV = "API_SERVER_PORT";
const KEY_ENV = "OPENAI_API_KEY";
const OPENAI_KEY = "openai-test-key-123";

const ENV_NAMES = [TOKEN_ENV, URL_ENV, PORT_ENV, KEY_ENV];
/** Assigned through a variable so tool-side secret redaction cannot mangle it. */
const setEnv = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
let savedEnv: Record<string, string | undefined> = {};
beforeEach(() => {
  savedEnv = {};
  for (const name of ENV_NAMES) {
    savedEnv[name] = process.env[name];
    setEnv(name, undefined);
  }
  setEnv(URL_ENV, "https://hermes.example.com");
  setEnv(TOKEN_ENV, TOKEN);
});
afterEach(() => {
  for (const name of ENV_NAMES) setEnv(name, savedEnv[name]);
  vi.restoreAllMocks();
});

const agent = (overrides: Partial<AgentConfig> = {}): AgentConfig => ({
  id: "agent-1",
  name: "Hermes Helper",
  driver: "hermes-cloud",
  model: "requested-model",
  baseUrl: "",
  systemPrompt: "You are helpful.",
  playbook: "Always cite sources.",
  tools: ["date"],
  createdAt: "2026-12-08T00:00:00.000Z",
  updatedAt: "2026-12-08T00:00:00.000Z",
  ...overrides,
});

const message = (i: number): ChatMessage => ({
  id: `m${i}`,
  role: i % 2 === 0 ? "user" : "assistant",
  content: `secret-history-${i}`,
  model: null,
  toolEvents: [],
  clientTurnId: null,
  createdAt: "2026-12-08T00:00:00.000Z",
});

type RecordedCall = { url: string; init: RequestInit };
type MockReply = {
  status?: number;
  body: unknown;
  headers?: Record<string, string>;
};

/** Mock fetch recording every call and replaying canned upstream replies. */
function mockFetch(replies: MockReply[]): {
  calls: RecordedCall[];
  fetchImpl: typeof fetch;
} {
  const calls: RecordedCall[] = [];
  let next = 0;
  const fetchImpl: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init: init ?? {} });
    const reply = replies[Math.min(next, replies.length - 1)];
    next += 1;
    const text =
      typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body);
    return new Response(text, {
      status: reply.status ?? 200,
      headers: { "content-type": "application/json", ...reply.headers },
    });
  };
  return { calls, fetchImpl };
}

const requestBody = (call: RecordedCall): Record<string, unknown> =>
  JSON.parse(String(call.init.body)) as Record<string, unknown>;
const requestHeaders = (call: RecordedCall): Record<string, string> =>
  call.init.headers as Record<string, string>;

const createdSession = (id: string): MockReply => ({
  status: 201,
  body: { object: "hermes.session", session: { id } },
});
const chatCompletion = (
  content: string,
  opts: { runtime?: unknown; sessionHeader?: string } = {},
): MockReply => ({
  body: {
    object: "hermes.session.chat.completion",
    status: "completed",
    message: { role: "assistant", content },
    usage: {},
    runtime: opts.runtime ?? {},
  },
  headers: opts.sessionHeader
    ? { "X-Hermes-Session-Id": opts.sessionHeader }
    : {},
});

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => error,
  );

test("first turn creates the upstream session and maps providerThreadId from X-Hermes-Session-Id", async () => {
  const { calls, fetchImpl } = mockFetch([
    createdSession("sess-1"),
    chatCompletion("Hello from Hermes.", { sessionHeader: "sess-1" }),
  ]);
  const input: DriverTurnInput = {
    agent: agent(),
    history: [message(0)],
    userMessage: "Hi",
  };
  const result = await runTurn("hermes-cloud", input, { fetchImpl });

  expect(calls).toHaveLength(2);
  expect(calls[0].url).toBe("https://hermes.example.com/api/sessions");
  expect(calls[0].init.method).toBe("POST");
  const createHeaders = requestHeaders(calls[0]);
  expect(createHeaders.Authorization).toBe(`Bearer ${TOKEN}`);
  expect(createHeaders["Content-Type"]).toBe("application/json");
  const createBody = requestBody(calls[0]);
  expect(createBody.system_prompt).toBe(
    "You are helpful.\n\nAlways cite sources.",
  );

  expect(calls[1].url).toBe(
    "https://hermes.example.com/api/sessions/sess-1/chat",
  );
  expect(calls[1].init.method).toBe("POST");
  const chatBody = requestBody(calls[1]);
  expect(chatBody.message).toBe("Hi");
  expect(chatBody.model).toBe("requested-model");
  // Hermes owns context: the new user message is the only message sent.
  expect(chatBody.messages).toBeUndefined();
  expect(JSON.stringify(chatBody)).not.toContain("secret-history");

  expect(result.reply).toBe("Hello from Hermes.");
  expect(result.providerThreadId).toBe("sess-1");
  expect(result.toolEvents).toEqual([]);
  // Secrets ride only the Authorization header, never a request body.
  for (const call of calls) {
    expect(String(call.init.body)).not.toContain(TOKEN);
  }
});

test("providerThreadId is the X-Hermes-Session-Id header value even when it differs from the created id", async () => {
  const { fetchImpl } = mockFetch([
    createdSession("sess-created"),
    chatCompletion("ok", { sessionHeader: "sess-effective" }),
  ]);
  const result = await runTurn(
    "hermes-cloud",
    { agent: agent(), history: [], userMessage: "Hi" },
    { fetchImpl },
  );
  expect(result.providerThreadId).toBe("sess-effective");
});

test("second turn reuses the stored provider thread id and does not resend history", async () => {
  const { calls, fetchImpl } = mockFetch([chatCompletion("Welcome back.")]);
  const result = await runTurn(
    "hermes-cloud",
    {
      agent: agent(),
      history: [message(0), message(1), message(2)],
      userMessage: "new question",
      providerThreadId: "sess-9",
    },
    { fetchImpl },
  );

  // Reuse means reuse: one chat call at the stored id, no session creation.
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe(
    "https://hermes.example.com/api/sessions/sess-9/chat",
  );
  const body = requestBody(calls[0]);
  expect(body.message).toBe("new question");
  expect(JSON.stringify(body)).not.toContain("secret-history");
  expect(result.providerThreadId).toBe("sess-9");
});

test("Hermes tool summaries ride in the reply verbatim; toolEvents stay empty on every turn", async () => {
  const summary =
    "I checked the vault: note_read docs/a.md, then note_search 'plans'.\nDone.";
  const { fetchImpl } = mockFetch([
    createdSession("sess-1"),
    chatCompletion(summary, { sessionHeader: "sess-1" }),
    chatCompletion(summary),
  ]);
  // No toolCtx is passed: Hermes executes its own tools, Agent OS runs none.
  const first = await runTurn(
    "hermes-cloud",
    { agent: agent(), history: [], userMessage: "Hi" },
    { fetchImpl },
  );
  const second = await runTurn(
    "hermes-cloud",
    {
      agent: agent(),
      history: [message(0)],
      userMessage: "again",
      providerThreadId: "sess-1",
    },
    { fetchImpl },
  );

  expect(first.reply).toBe(summary);
  expect(first.reply).toContain("note_read docs/a.md");
  expect(first.toolEvents).toEqual([]);
  expect(second.toolEvents).toEqual([]);
});

test("model: agent.model is passed through, and the upstream-reported model wins when Hermes serves another", async () => {
  const { calls, fetchImpl } = mockFetch([
    createdSession("sess-1"),
    chatCompletion("ok", {
      runtime: { provider: "anthropic", model: "hermes-default-model" },
      sessionHeader: "sess-1",
    }),
  ]);
  const result = await runTurn(
    "hermes-cloud",
    { agent: agent(), history: [], userMessage: "Hi" },
    { fetchImpl },
  );
  expect(requestBody(calls[1]).model).toBe("requested-model");
  expect(result.model).toBe("hermes-default-model");
});

test("model: agent.model stands when Hermes accepts it without reporting a model of its own", async () => {
  const { fetchImpl } = mockFetch([
    createdSession("sess-1"),
    chatCompletion("ok", { runtime: {}, sessionHeader: "sess-1" }),
  ]);
  const result = await runTurn(
    "hermes-cloud",
    { agent: agent(), history: [], userMessage: "Hi" },
    { fetchImpl },
  );
  expect(result.model).toBe("requested-model");
});

test("model: no model is requested when agent.model is empty; the result says hermes-default", async () => {
  const { calls, fetchImpl } = mockFetch([
    createdSession("sess-1"),
    chatCompletion("ok", { runtime: { model: "" }, sessionHeader: "sess-1" }),
  ]);
  const result = await runTurn(
    "hermes-cloud",
    { agent: agent({ model: "" }), history: [], userMessage: "Hi" },
    { fetchImpl },
  );
  expect(requestBody(calls[1]).model).toBeUndefined();
  expect(result.model).toBe("hermes-default");
});

test("trailing-slash HERMES_URL still targets a single /api path", async () => {
  setEnv(URL_ENV, "https://hermes.example.com/");
  const { calls, fetchImpl } = mockFetch([
    createdSession("sess-1"),
    chatCompletion("ok", { sessionHeader: "sess-1" }),
  ]);
  await runTurn(
    "hermes-cloud",
    { agent: agent(), history: [], userMessage: "Hi" },
    { fetchImpl },
  );
  expect(calls[0].url).toBe("https://hermes.example.com/api/sessions");
  expect(calls[1].url).toBe(
    "https://hermes.example.com/api/sessions/sess-1/chat",
  );
});

test("hermes-local targets http://127.0.0.1 + Hermes' local port from env", async () => {
  setEnv(URL_ENV, undefined);
  setEnv(PORT_ENV, "9999");
  const { calls, fetchImpl } = mockFetch([
    createdSession("sess-1"),
    chatCompletion("ok", { sessionHeader: "sess-1" }),
  ]);
  await runTurn(
    "hermes-local",
    {
      agent: agent({ driver: "hermes-local" }),
      history: [],
      userMessage: "Hi",
    },
    { fetchImpl },
  );
  expect(calls[0].url).toBe("http://127.0.0.1:9999/api/sessions");
  expect(calls[1].url).toBe("http://127.0.0.1:9999/api/sessions/sess-1/chat");
  expect(requestHeaders(calls[0]).Authorization).toBe(`Bearer ${TOKEN}`);
});

test("hermes-local falls back to the documented local port and skips Authorization when no token is set", async () => {
  setEnv(URL_ENV, undefined);
  setEnv(PORT_ENV, undefined);
  setEnv(TOKEN_ENV, undefined);
  const { calls, fetchImpl } = mockFetch([
    createdSession("sess-1"),
    chatCompletion("ok", { sessionHeader: "sess-1" }),
  ]);
  await runTurn(
    "hermes-local",
    {
      agent: agent({ driver: "hermes-local" }),
      history: [],
      userMessage: "Hi",
    },
    { fetchImpl },
  );
  expect(calls[0].url).toBe("http://127.0.0.1:8642/api/sessions");
  expect(requestHeaders(calls[0]).Authorization).toBeUndefined();
});

test("hermes-cloud without HERMES_URL fails as a configuration error, never a fabricated endpoint", async () => {
  setEnv(URL_ENV, undefined);
  const error = await failure(
    runTurn(
      "hermes-cloud",
      { agent: agent(), history: [], userMessage: "Hi" },
      { fetchImpl: mockFetch([]).fetchImpl },
    ),
  );
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(500);
  expect((error as ApiError).message).toContain("HERMES_URL");
});

test.each([401, 403])(
  "upstream %i becomes 502 driver authentication failed, body logged but never in the error",
  async (status) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { fetchImpl } = mockFetch([
      {
        status,
        body: {
          error: { message: "Invalid gateway API key: tok-leak-123" },
        },
      },
    ]);
    const error = await failure(
      runTurn(
        "hermes-cloud",
        { agent: agent(), history: [], userMessage: "Hi" },
        { fetchImpl },
      ),
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(502);
    expect((error as ApiError).message).toBe("driver authentication failed");
    expect((error as ApiError).message).not.toContain("tok-leak-123");
    expect(String(error)).not.toContain("tok-leak-123");
    const loggedText = logged.mock.calls
      .flat()
      .map((part) => String(part))
      .join(" ");
    expect(loggedText).toContain("tok-leak-123");
  },
);

test.each([400, 429, 500])(
  "chat upstream %i becomes 502 driver request failed, body logged but never in the error",
  async (status) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { fetchImpl } = mockFetch([
      createdSession("sess-1"),
      {
        status,
        body: { error: { message: "upstream says tok-leak-123" } },
      },
    ]);
    const error = await failure(
      runTurn(
        "hermes-cloud",
        { agent: agent(), history: [], userMessage: "Hi" },
        { fetchImpl },
      ),
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(502);
    expect((error as ApiError).message).toBe("driver request failed");
    expect((error as ApiError).message).not.toContain("tok-leak-123");
    expect(String(error)).not.toContain("tok-leak-123");
    const loggedText = logged.mock.calls
      .flat()
      .map((part) => String(part))
      .join(" ");
    expect(loggedText).toContain("tok-leak-123");
  },
);

test("a malformed 2xx chat body fails as 502 driver request failed, logged server-side only", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { fetchImpl } = mockFetch([
    createdSession("sess-1"),
    { body: { object: "hermes.session.chat.completion" } },
  ]);
  const error = await failure(
    runTurn(
      "hermes-cloud",
      { agent: agent(), history: [], userMessage: "Hi" },
      { fetchImpl },
    ),
  );
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(502);
  expect((error as ApiError).message).toBe("driver request failed");
  expect(logged).toHaveBeenCalled();
});

test('upstream turn failure (status "failed" with HTTP 200) fails the turn as 502 driver request failed', async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { fetchImpl } = mockFetch([
    createdSession("sess-1"),
    {
      body: {
        object: "hermes.session.chat.completion",
        status: "failed",
        session_id: "sess-1",
        message: {
          role: "assistant",
          content: "turn failed: upstream says tok-leak-123",
        },
        usage: {},
        runtime: {},
      },
      headers: { "X-Hermes-Session-Id": "sess-1" },
    },
  ]);
  const error = await failure(
    runTurn(
      "hermes-cloud",
      { agent: agent(), history: [], userMessage: "Hi" },
      { fetchImpl },
    ),
  );

  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(502);
  expect((error as ApiError).message).toBe("driver request failed");
  expect((error as ApiError).message).not.toContain("tok-leak-123");
  expect(String(error)).not.toContain("tok-leak-123");
  // The upstream failure message text is logged server-side only.
  const loggedText = logged.mock.calls
    .flat()
    .map((part) => String(part))
    .join(" ");
  expect(loggedText).toContain("tok-leak-123");
});

test("the configured credentials never reach server logs when an upstream auth body reflects them", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  setEnv(KEY_ENV, OPENAI_KEY);
  const { fetchImpl } = mockFetch([
    {
      status: 401,
      body: {
        error: {
          message: `Invalid bearer token presented: Bearer ${TOKEN} rejected (also saw ${OPENAI_KEY}); check API_SERVER_KEY`,
        },
      },
    },
  ]);
  const error = await failure(
    runTurn(
      "hermes-cloud",
      { agent: agent(), history: [], userMessage: "Hi" },
      { fetchImpl },
    ),
  );

  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(502);
  expect((error as ApiError).message).toBe("driver authentication failed");
  expect((error as ApiError).message).not.toContain(TOKEN);
  expect(String(error)).not.toContain(TOKEN);
  const loggedText = logged.mock.calls
    .flat()
    .map((part) => String(part))
    .join(" ");
  // The body reflects the real configured token — it must never be logged…
  expect(loggedText).not.toContain(TOKEN);
  expect(loggedText).not.toContain(OPENAI_KEY);
  // …while every other diagnostic character survives verbatim.
  expect(loggedText).toContain(
    "Invalid bearer token presented: Bearer [redacted] rejected (also saw [redacted]); check API_SERVER_KEY",
  );
});

test("the configured token never reaches server logs when a failed turn body reflects it", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { fetchImpl } = mockFetch([
    createdSession("sess-1"),
    {
      body: {
        object: "hermes.session.chat.completion",
        status: "failed",
        session_id: "sess-1",
        message: {
          role: "assistant",
          content: `turn failed: upstream saw Bearer ${TOKEN} and refused`,
        },
        usage: {},
        runtime: {},
      },
      headers: { "X-Hermes-Session-Id": "sess-1" },
    },
  ]);
  const error = await failure(
    runTurn(
      "hermes-cloud",
      { agent: agent(), history: [], userMessage: "Hi" },
      { fetchImpl },
    ),
  );

  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(502);
  expect((error as ApiError).message).toBe("driver request failed");
  expect(String(error)).not.toContain(TOKEN);
  const loggedText = logged.mock.calls
    .flat()
    .map((part) => String(part))
    .join(" ");
  expect(loggedText).not.toContain(TOKEN);
  expect(loggedText).toContain(
    "turn failed: upstream saw Bearer [redacted] and refused",
  );
});

test("a stored upstream thread gone (404/410) fails as the typed provider-context-lost error", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  for (const status of [404, 410]) {
    const { fetchImpl, calls } = mockFetch([
      { status, body: { error: { message: "session not found" } } },
    ]);
    const error = await failure(
      runTurn(
        "hermes-cloud",
        {
          agent: agent(),
          history: [],
          userMessage: "Hi",
          providerThreadId: "thread-gone",
        },
        { fetchImpl },
      ),
    );
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(409);
    expect((error as ApiError).code).toBe("provider-context-lost");
    expect((error as ApiError).message).toBe(
      "provider context lost — continue in a new session",
    );
    // No silent resend and no fake reconstruction: the stored thread was
    // addressed exactly once and no new session was created.
    expect(calls.length).toBe(1);
  }
  expect(logged).toHaveBeenCalled();
});

test("a 404 on session CREATE is a generic driver error, never provider-context-lost", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { fetchImpl } = mockFetch([
    { status: 404, body: { error: { message: "no such route" } } },
  ]);
  const error = await failure(
    runTurn(
      "hermes-cloud",
      { agent: agent(), history: [], userMessage: "Hi" },
      { fetchImpl },
    ),
  );
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(502);
  expect((error as ApiError).message).toBe("driver request failed");
  expect((error as ApiError).code).toBeUndefined();
});

test.each([
  ["JSON null envelope", "null"],
  ["JSON array envelope", "[]"],
  ["JSON scalar envelope", '"hermes"'],
  [
    "non-string message content",
    JSON.stringify({ message: { role: "assistant", content: 5 }, runtime: {} }),
  ],
])(
  "malformed upstream envelope (%s) fails as the generic 502 before any field is used",
  async (_label, body) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // The chat call: a stored thread makes this turn skip session creation.
    const { fetchImpl } = mockFetch([{ body }]);
    const error = await failure(
      runTurn(
        "hermes-cloud",
        {
          agent: agent(),
          history: [],
          userMessage: "Hi",
          providerThreadId: "thread-1",
        },
        { fetchImpl },
      ),
    );
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(502);
    expect((error as ApiError).message).toBe("driver request failed");
    expect((error as ApiError).code).toBeUndefined();
  },
);

test("a malformed envelope on session CREATE also fails as the generic 502", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { fetchImpl } = mockFetch([{ body: "null" }, { body: "null" }]);
  const error = await failure(
    runTurn(
      "hermes-cloud",
      { agent: agent(), history: [], userMessage: "Hi" },
      { fetchImpl },
    ),
  );
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(502);
  expect((error as ApiError).message).toBe("driver request failed");
});
