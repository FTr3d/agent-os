import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Gate } from "../../domain/agents/agent-tools.js";
import {
  AGENT_TOOL_IDS,
  AGENT_TOOLS,
  toolWireName,
  wireToolId,
  type CalendarEventReads,
} from "../../domain/agents/agent-tools.js";
import type {
  DriverToolContext,
  DriverTurnInput,
} from "../../domain/agents/drivers.js";
import { runTurn } from "../../domain/agents/drivers.js";
import { ApiError } from "../../domain/core/store.js";
import type {
  AgentConfig,
  AgentDriver,
  AgentToolId,
  ChatMessage,
  Event,
} from "../../shared/types.js";

const KEY = "sk-test-key-123";
const KEY_ENV = "OPENAI_API_KEY";
const URL = "https://api.example.com/v1/chat/completions";

let savedKey: string | undefined;
/** Assigned via a variable so tool-side secret redaction cannot mangle it. */
const setKey = (value: string | undefined) => {
  if (value === undefined) delete process.env[KEY_ENV];
  else process.env[KEY_ENV] = value;
};
beforeEach(() => {
  savedKey = process.env[KEY_ENV];
  setKey(KEY);
});
afterEach(() => {
  setKey(savedKey);
  vi.restoreAllMocks();
});

const agent = (overrides: Partial<AgentConfig> = {}): AgentConfig => ({
  id: "agent-1",
  name: "Helper",
  driver: "openai-compatible",
  model: "gpt-4o-mini",
  baseUrl: "https://api.example.com/v1",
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
  content: `msg-${i}`,
  model: i % 2 === 0 ? null : "gpt-4o-mini",
  toolEvents: [],
  clientTurnId: null,
  createdAt: "2026-12-08T00:00:00.000Z",
});

type RecordedCall = { url: string; init: RequestInit };
type MockReply = { status?: number; body: unknown };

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
      headers: { "content-type": "application/json" },
    });
  };
  return { calls, fetchImpl };
}

const requestBody = (call: RecordedCall): Record<string, unknown> =>
  JSON.parse(String(call.init.body)) as Record<string, unknown>;
const requestHeaders = (call: RecordedCall): Record<string, string> =>
  call.init.headers as Record<string, string>;

/** Date never touches the vault or the gate; this gate fails loudly if called. */
const untouchableGate: Gate = {
  effective: async () => {
    throw new Error("the date tool must not call the gate");
  },
};
const toolCtx: DriverToolContext = {
  workspaceRoot: "/nonexistent/agent-os-workspace",
  principal: "agent:openai-compatible:helper",
  gate: untouchableGate,
};

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: unknown) => error,
  );

test("plain reply: one request with system + user, reply and model from the response", async () => {
  const { calls, fetchImpl } = mockFetch([
    {
      body: {
        model: "gpt-4o-mini-2024-07-18",
        choices: [{ message: { role: "assistant", content: "Hello there." } }],
      },
    },
  ]);
  const input: DriverTurnInput = {
    agent: agent(),
    history: [],
    userMessage: "Hi",
  };
  const result = await runTurn("openai-compatible", input, { fetchImpl });

  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe(URL);
  expect(calls[0].init.method).toBe("POST");
  const headers = requestHeaders(calls[0]);
  expect(headers.Authorization).toBe(`Bearer ${KEY}`);
  expect(headers["Content-Type"]).toBe("application/json");
  const body = requestBody(calls[0]);
  expect(body.model).toBe("gpt-4o-mini");
  expect(body.messages).toEqual([
    { role: "system", content: "You are helpful.\n\nAlways cite sources." },
    { role: "user", content: "Hi" },
  ]);
  expect(result.reply).toBe("Hello there.");
  expect(result.model).toBe("gpt-4o-mini-2024-07-18");
  expect(result.toolEvents).toEqual([]);
});

test("trailing-slash baseUrl still targets a single /chat/completions path", async () => {
  const { calls, fetchImpl } = mockFetch([
    { body: { choices: [{ message: { role: "assistant", content: "ok" } }] } },
  ]);
  await runTurn(
    "openai-compatible",
    {
      agent: agent({ baseUrl: "https://api.example.com/v1/" }),
      history: [],
      userMessage: "Hi",
    },
    { fetchImpl },
  );
  expect(calls[0].url).toBe(URL);
});

test("tool loop executes date and returns tool events plus the final reply", async () => {
  const toolCall = {
    id: "call_1",
    type: "function",
    function: { name: "date", arguments: "{}" },
  };
  const { calls, fetchImpl } = mockFetch([
    {
      body: {
        model: "gpt-4o-mini",
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [toolCall],
            },
          },
        ],
      },
    },
    {
      body: {
        model: "gpt-4o-mini",
        choices: [
          { message: { role: "assistant", content: "Today is 2026-12-08." } },
        ],
      },
    },
  ]);
  const result = await runTurn(
    "openai-compatible",
    { agent: agent(), history: [], userMessage: "What day is it?" },
    {
      fetchImpl,
      now: () => new Date("2026-12-08T12:00:00.000Z"),
      toolCtx,
    },
  );

  expect(calls).toHaveLength(2);
  const second = requestBody(calls[1]);
  const secondMessages = second.messages as Record<string, unknown>[];
  expect(secondMessages.at(-2)).toEqual({
    role: "assistant",
    content: null,
    tool_calls: [toolCall],
  });
  const toolMessage = secondMessages.at(-1);
  expect(toolMessage?.role).toBe("tool");
  expect(toolMessage?.tool_call_id).toBe("call_1");
  expect(String(toolMessage?.content)).toContain("ISO date: 2026-12-08");
  expect(result.reply).toBe("Today is 2026-12-08.");
  expect(result.toolEvents).toEqual([
    {
      tool: "date",
      input: {},
      sources: [],
      summary: "Current date: 2026-12-08",
    },
  ]);
});

test("replay cap: a 150-message history sends exactly system + last 100 + user", async () => {
  const history = Array.from({ length: 150 }, (_, i) => message(i));
  const { calls, fetchImpl } = mockFetch([
    { body: { choices: [{ message: { role: "assistant", content: "ok" } }] } },
  ]);
  await runTurn(
    "openai-compatible",
    { agent: agent(), history, userMessage: "new question" },
    { fetchImpl },
  );

  const body = requestBody(calls[0]);
  const messages = body.messages as Record<string, unknown>[];
  expect(messages).toHaveLength(102);
  expect(messages[0].role).toBe("system");
  for (let i = 0; i < 100; i++) {
    expect(messages[1 + i]).toEqual({
      role: history[50 + i].role,
      content: `msg-${50 + i}`,
    });
  }
  expect(messages[101]).toEqual({ role: "user", content: "new question" });
});

test.each([401, 403])(
  "upstream %i becomes 502 driver authentication failed, body logged but never in the error",
  async (status) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { fetchImpl } = mockFetch([
      {
        status,
        body: {
          error: { message: "Incorrect API key provided: sk-leak-123" },
        },
      },
    ]);
    const error = await failure(
      runTurn(
        "openai-compatible",
        { agent: agent(), history: [], userMessage: "Hi" },
        { fetchImpl },
      ),
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(502);
    expect((error as ApiError).message).toBe("driver authentication failed");
    expect((error as ApiError).message).not.toContain("sk-leak-123");
    expect(String(error)).not.toContain("sk-leak-123");
    const loggedText = logged.mock.calls
      .flat()
      .map((part) => String(part))
      .join(" ");
    expect(loggedText).toContain("sk-leak-123");
  },
);

test.each([400, 429, 500])(
  "upstream %i becomes 502 driver request failed, body logged but never in the error",
  async (status) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { fetchImpl } = mockFetch([
      { status, body: { error: { message: "upstream says sk-leak-123" } } },
    ]);
    const error = await failure(
      runTurn(
        "openai-compatible",
        { agent: agent(), history: [], userMessage: "Hi" },
        { fetchImpl },
      ),
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(502);
    expect((error as ApiError).message).toBe("driver request failed");
    expect((error as ApiError).message).not.toContain("sk-leak-123");
    expect(String(error)).not.toContain("sk-leak-123");
    const loggedText = logged.mock.calls
      .flat()
      .map((part) => String(part))
      .join(" ");
    expect(loggedText).toContain("sk-leak-123");
  },
);

test("tools ride only the agent-selected tools in OpenAI function format", async () => {
  const { calls, fetchImpl } = mockFetch([
    { body: { choices: [{ message: { role: "assistant", content: "ok" } }] } },
  ]);
  await runTurn(
    "openai-compatible",
    { agent: agent({ tools: ["date"] }), history: [], userMessage: "Hi" },
    { fetchImpl },
  );

  const body = requestBody(calls[0]);
  const tools = body.tools as { function: { name: string } }[];
  expect(tools.map((tool) => tool.function.name)).toEqual(["date"]);
  // The provider schema carries the catalogue's advertised truth: wire
  // name (no "."), required parameters as the schema `required` array,
  // and the flag stripped from every property descriptor (a boolean
  // `required` on a subschema would be malformed JSON Schema).
  expect(body.tools).toEqual(
    AGENT_TOOLS.filter((tool) => tool.id === "date").map((tool) => ({
      type: "function",
      function: {
        name: toolWireName(tool.id),
        description: tool.description,
        parameters: {
          type: "object",
          properties: Object.fromEntries(
            Object.entries(tool.parameters).map(([name, parameter]) => [
              name,
              { type: parameter.type, description: parameter.description },
            ]),
          ),
          required: Object.keys(tool.parameters).filter(
            (name) => tool.parameters[name].required === true,
          ),
        },
      },
    })),
  );
});

test("no tools field when agent.tools is empty; model falls back to agent.model", async () => {
  const { calls, fetchImpl } = mockFetch([
    { body: { choices: [{ message: { role: "assistant", content: "ok" } }] } },
  ]);
  const result = await runTurn(
    "openai-compatible",
    { agent: agent({ tools: [] }), history: [], userMessage: "Hi" },
    { fetchImpl },
  );

  const body = requestBody(calls[0]);
  expect(body.tools).toBeUndefined();
  expect(result.model).toBe("gpt-4o-mini");
});

test("tool loop exhaustion with outstanding tool calls fails the turn typed, never a silent empty success", async () => {
  const toolCall = {
    id: "call_x",
    type: "function",
    function: { name: "date", arguments: "{}" },
  };
  let requests = 0;
  const fetchImpl: typeof fetch = async () => {
    requests += 1;
    return new Response(
      JSON.stringify({
        model: "gpt-4o-mini",
        choices: [
          {
            message: {
              role: "assistant",
              content: `round ${requests}`,
              tool_calls: [toolCall],
            },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  const error = await failure(
    runTurn(
      "openai-compatible",
      { agent: agent(), history: [], userMessage: "loop" },
      { fetchImpl, now: () => new Date("2026-12-08T12:00:00.000Z"), toolCtx },
    ),
  );

  // 1 initial request + 6 execute-and-re-request iterations, then the cap.
  expect(requests).toBe(7);
  // CHANGED (finding 8 ruling): exhaustion with unresolved tool calls is a
  // typed failure — the old behavior returned an empty successful reply.
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(502);
  expect((error as ApiError).message).toBe("driver tool loop exhausted");
  expect((error as ApiError).code).toBe("tool-loop-exhausted");
});

test("an unknown driver value still fails honestly: 400 unsupported driver", async () => {
  const error = await failure(
    runTurn(
      "codex" as AgentDriver,
      {
        agent: agent({ driver: "hermes-cloud", baseUrl: "" }),
        history: [],
        userMessage: "Hi",
      },
      {},
    ),
  );
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(400);
  expect((error as ApiError).message).toContain("codex");
});

test("a tool call without a configured tool context fails closed with 500", async () => {
  const toolCall = {
    id: "call_1",
    type: "function",
    function: { name: "date", arguments: "{}" },
  };
  const { fetchImpl } = mockFetch([
    {
      body: {
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [toolCall],
            },
          },
        ],
      },
    },
  ]);
  const error = await failure(
    runTurn(
      "openai-compatible",
      { agent: agent(), history: [], userMessage: "What day is it?" },
      { fetchImpl },
    ),
  );
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(500);
});

/** A gate that records calls and fails loudly if the tool layer ever reaches it. */
function countingGate(): { gate: Gate; calls: () => number } {
  let calls = 0;
  return {
    gate: {
      effective: async () => {
        calls += 1;
        throw new Error("the gate must not be reached by an unsolicited tool");
      },
    },
    calls: () => calls,
  };
}

test.each([
  {
    selected: ["date"] as AgentToolId[],
    called: "note_read",
    args: '{"path":"Projects/alpha.md"}',
  },
  { selected: [] as AgentToolId[], called: "date", args: "{}" },
])(
  "unsolicited tool call: $called outside the agent selection is rejected without touching gate or workspace",
  async ({ selected, called, args }) => {
    const toolCall = {
      id: "call_1",
      type: "function",
      function: { name: called, arguments: args },
    };
    let nowCalls = 0;
    const { gate, calls: gateCalls } = countingGate();
    const { calls, fetchImpl } = mockFetch([
      {
        body: {
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [toolCall],
              },
            },
          ],
        },
      },
    ]);
    const error = await failure(
      runTurn(
        "openai-compatible",
        { agent: agent({ tools: selected }), history: [], userMessage: "Hi" },
        {
          fetchImpl,
          now: () => {
            nowCalls += 1;
            return new Date("2026-12-08T12:00:00.000Z");
          },
          toolCtx: { ...toolCtx, gate },
        },
      ),
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(502);
    expect((error as ApiError).message).toBe(
      "driver requested an unavailable tool",
    );
    // Upstream-derived tool names never reach the thrown error message.
    expect((error as ApiError).message).not.toContain(called);
    // Nothing executed: no tool clock tick, no gate call, no follow-up request.
    expect(nowCalls).toBe(0);
    expect(gateCalls()).toBe(0);
    expect(calls).toHaveLength(1);
  },
);

test("batch validation runs before execution: a selected call ahead of an unsolicited one never runs", async () => {
  const toolCalls = [
    {
      id: "call_1",
      type: "function",
      function: { name: "date", arguments: "{}" },
    },
    {
      id: "call_2",
      type: "function",
      function: {
        name: "note_read",
        arguments: '{"path":"Projects/alpha.md"}',
      },
    },
  ];
  let nowCalls = 0;
  const { gate, calls: gateCalls } = countingGate();
  const { calls, fetchImpl } = mockFetch([
    {
      body: {
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: toolCalls,
            },
          },
        ],
      },
    },
  ]);
  const error = await failure(
    runTurn(
      "openai-compatible",
      { agent: agent({ tools: ["date"] }), history: [], userMessage: "Hi" },
      {
        fetchImpl,
        now: () => {
          nowCalls += 1;
          return new Date("2026-12-08T12:00:00.000Z");
        },
        toolCtx: { ...toolCtx, gate },
      },
    ),
  );

  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(502);
  expect((error as ApiError).message).toBe(
    "driver requested an unavailable tool",
  );
  // The whole batch is validated first: the valid `date` call never executed.
  expect(nowCalls).toBe(0);
  expect(gateCalls()).toBe(0);
  expect(calls).toHaveLength(1);
});

test.each([
  ["JSON null envelope", "null"],
  ["envelope without choices", {}],
  ["envelope without a message", { model: "m", choices: [] }],
  [
    "non-string content",
    { model: "m", choices: [{ message: { role: "assistant", content: 42 } }] },
  ],
  [
    "malformed tool batch: entry without function arguments",
    {
      model: "m",
      choices: [
        {
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              { id: "c1", type: "function", function: { name: "date" } },
            ],
          },
        },
      ],
    },
  ],
  [
    "malformed tool batch: non-string arguments",
    {
      model: "m",
      choices: [
        {
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "c1",
                type: "function",
                function: { name: "date", arguments: 5 },
              },
            ],
          },
        },
      ],
    },
  ],
])(
  "malformed upstream envelope (%s) fails as the generic 502 before any field is used",
  async (_label, body) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { fetchImpl } = mockFetch([{ body }]);
    const error = await failure(
      runTurn(
        "openai-compatible",
        { agent: agent(), history: [], userMessage: "Hi" },
        { fetchImpl, toolCtx },
      ),
    );
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(502);
    expect((error as ApiError).message).toBe("driver request failed");
  },
);

/* ------------------------------------------------------------------ *
 * Calendar reads through the dispatch chain (Task 11 fix round 1,
 * findings 1, 3, 5 and 6): wire names, required/optional advertisement,
 * and a round trip that executes over the read-half context.
 * ------------------------------------------------------------------ */

const calendarEvent = (i: number): Event => ({
  id: `evt-${i}`,
  calendar_id: "wire-calendar",
  uid: `uid-${i}`,
  title: `Block ${i}`,
  description: "",
  location: "",
  starts_at: "2026-12-14T09:00:00Z",
  ends_at: "2026-12-14T10:00:00Z",
  all_day: false,
  timezone: "UTC",
  rrule: null,
  exdates: [],
  rdates: [],
  recurrence_id: null,
  status: "confirmed",
  type: "meeting",
  source: "local",
  etag: null,
  revision: 1,
  task_id: null,
  note_path: null,
  created_at: "2026-12-08T00:00:00.000Z",
  updated_at: "2026-12-08T00:00:00.000Z",
});

/**
 * An in-memory read-half double: exactly the `CalendarEventReads`
 * interface, with the API's overlap/filter semantics for the shapes the
 * tests use (and the reversed-window refusal at the shared boundary).
 */
const calendarReadsStub = (rows: Event[]): CalendarEventReads => {
  const overlap = (row: Event, options: Record<string, unknown>): boolean => {
    const from =
      typeof options.from === "string" ? Date.parse(options.from) : null;
    const to = typeof options.to === "string" ? Date.parse(options.to) : null;
    if (from !== null && to !== null && from > to) return false;
    if (
      typeof options.calendar === "string" &&
      row.calendar_id !== options.calendar
    )
      return false;
    if (typeof options.type === "string" && row.type !== options.type)
      return false;
    const start = Date.parse(row.starts_at);
    const end = Date.parse(row.ends_at);
    if (from !== null && end < from) return false;
    if (to !== null && start > to) return false;
    return true;
  };
  return {
    list: async (options = {}) =>
      rows.filter((row) => overlap(row, options ?? {})),
    listDetailed: async (options = {}) => {
      const events = rows.filter((row) => overlap(row, options ?? {}));
      return {
        events,
        expansion: {
          budget: 1000,
          accepted: events.length,
          skippedSeries: 0,
          complete: true,
        },
      };
    },
    get: async (id: string) => {
      const found = rows.find((row) => row.id === id);
      if (!found) throw new ApiError(404, "Event not found");
      return found;
    },
  };
};

test("wire names are valid provider function names, collide-free, and round-trip (finding 3)", () => {
  const names = AGENT_TOOL_IDS.map((id) => toolWireName(id));
  expect(new Set(names).size).toBe(names.length);
  for (const name of names) expect(name).toMatch(/^[A-Za-z0-9_-]+$/);
  for (const id of AGENT_TOOL_IDS)
    expect(wireToolId(toolWireName(id))).toBe(id);
  expect(names.filter((name) => name.startsWith("calendar_"))).toEqual([
    "calendar_list_events",
    "calendar_get_event",
    "calendar_free_busy",
  ]);
  // A dotted internal id never resolves as a wire name again, and a name
  // the catalogue never advertised stays null (never a guessed id).
  expect(wireToolId("calendar.list_events")).toBe(null);
  expect(wireToolId("calendar_write_events")).toBe(null);
});

test("calendar tool schemas advertise optional filters and exactly free_busy's two bounds (finding 5)", async () => {
  const { calls, fetchImpl } = mockFetch([
    { body: { choices: [{ message: { role: "assistant", content: "ok" } }] } },
  ]);
  await runTurn(
    "openai-compatible",
    {
      agent: agent({
        tools: [
          "calendar.list_events",
          "calendar.get_event",
          "calendar.free_busy",
        ],
      }),
      history: [],
      userMessage: "Hi",
    },
    {
      fetchImpl,
      toolCtx: { ...toolCtx, calendar: calendarReadsStub([]) },
    },
  );
  const schemas = requestBody(calls[0]).tools as {
    function: {
      name: string;
      parameters: { required: string[]; properties: unknown };
    };
  }[];
  const schemaByName = Object.fromEntries(
    schemas.map((entry) => [entry.function.name, entry.function.parameters]),
  );
  // Listing: every parameter is optional for the model.
  expect(schemaByName["calendar_list_events"].required).toEqual([]);
  // Free/busy: exactly the two bounds; the calendar filter stays optional.
  expect(schemaByName["calendar_free_busy"].required).toEqual(["from", "to"]);
  expect(schemaByName["calendar_get_event"].required).toEqual(["id"]);
  // The catalogue's flags never leak into the property descriptors: a
  // boolean `required` there would be malformed JSON Schema.
  expect(schemaByName["calendar_free_busy"].properties).toEqual({
    from: { type: "string", description: expect.any(String) },
    to: { type: "string", description: expect.any(String) },
    calendar: { type: "string", description: expect.any(String) },
  });
  expect(schemaByName["calendar_get_event"].properties).toEqual({
    id: { type: "string", description: expect.any(String) },
  });
});

test("the wire name round-trips: an upstream calendar_list_events call executes over the wired reads (findings 1 and 3)", async () => {
  const toolCall = {
    id: "call_cal",
    type: "function",
    function: {
      name: "calendar_list_events",
      arguments: '{"from":"2026-12-13","to":"2026-12-15"}',
    },
  };
  const { calls, fetchImpl } = mockFetch([
    {
      body: {
        model: "gpt-4o-mini",
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [toolCall],
            },
          },
        ],
      },
    },
    {
      body: {
        model: "gpt-4o-mini",
        choices: [
          {
            message: {
              role: "assistant",
              content: "One block on the 14th.",
            },
          },
        ],
      },
    },
  ]);
  const result = await runTurn(
    "openai-compatible",
    {
      agent: agent({ tools: ["calendar.list_events"] }),
      history: [],
      userMessage: "Anything on the 14th?",
    },
    {
      fetchImpl,
      now: () => new Date("2026-12-08T12:00:00.000Z"),
      toolCtx: { ...toolCtx, calendar: calendarReadsStub([calendarEvent(1)]) },
    },
  );
  // Execution keyed on the internal id; the recorded event carries it.
  expect(result.toolEvents).toEqual([
    {
      tool: "calendar.list_events",
      input: { from: "2026-12-13", to: "2026-12-15" },
      sources: [],
      summary: expect.stringContaining("Listed 1 calendar event"),
    },
  ]);
  const second = requestBody(calls[1]);
  const messages = second.messages as {
    role: string;
    content?: unknown;
    tool_call_id?: string;
    tool_calls?: { function: { name: string } }[];
  }[];
  const toolMessage = messages.at(-1);
  expect(toolMessage?.role).toBe("tool");
  expect(toolMessage?.tool_call_id).toBe("call_cal");
  // The model-visible listing payload rode the tool message.
  const payload = JSON.parse(String(toolMessage?.content));
  expect(payload.total).toBe(1);
  expect(payload.shown).toBe(1);
  expect(payload.truncated).toBe(false);
  expect(payload.expansion.complete).toBe(true);
  // The replayed assistant turn still carries the provider's wire name.
  expect(messages.at(-2)?.tool_calls?.[0].function.name).toBe(
    "calendar_list_events",
  );
});

test("a capped listing tells the model about the truncation in the tool content (finding 6)", async () => {
  const rows = Array.from({ length: 150 }, (_, i) => calendarEvent(i));
  const toolCall = {
    id: "call_cal",
    type: "function",
    function: {
      name: "calendar_list_events",
      arguments: '{"from":"2026-12-13","to":"2026-12-15"}',
    },
  };
  const { calls, fetchImpl } = mockFetch([
    {
      body: {
        model: "gpt-4o-mini",
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [toolCall],
            },
          },
        ],
      },
    },
    {
      body: {
        model: "gpt-4o-mini",
        choices: [
          {
            message: {
              role: "assistant",
              content: "First 100 of 150 shown.",
            },
          },
        ],
      },
    },
  ]);
  await runTurn(
    "openai-compatible",
    {
      agent: agent({ tools: ["calendar.list_events"] }),
      history: [],
      userMessage: "Anything on the 14th?",
    },
    {
      fetchImpl,
      now: () => new Date("2026-12-08T12:00:00.000Z"),
      toolCtx: { ...toolCtx, calendar: calendarReadsStub(rows) },
    },
  );
  const second = requestBody(calls[1]);
  const messages = second.messages as {
    role: string;
    content?: unknown;
  }[];
  const payload = JSON.parse(String(messages.at(-1)?.content)) as {
    total: number;
    shown: number;
    truncated: boolean;
    expansion: { complete: boolean };
  };
  expect(payload.total).toBe(150);
  expect(payload.shown).toBe(100);
  expect(payload.truncated).toBe(true);
  expect(payload.expansion.complete).toBe(true);
});
