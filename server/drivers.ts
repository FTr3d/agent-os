import type {
  AgentConfig,
  AgentDriver,
  AgentToolId,
  ChatMessage,
  ToolEvent,
} from "../shared/types.js";
import {
  AGENT_TOOLS,
  runTool,
  type AgentToolContext,
  type Gate,
} from "./agent-tools.js";
import { ApiError } from "./store.js";

/** One chat turn against an agent, executed by the bound driver. */
export type DriverTurnInput = {
  agent: AgentConfig;
  /** Transcript so far, oldest first; replay is capped (see REPLAY_CAP). */
  history: ChatMessage[];
  userMessage: string;
  signal?: AbortSignal;
  /**
   * Stored upstream thread id for context-owning drivers (`hermes-*`), from a
   * prior turn's `DriverTurnResult.providerThreadId`; absent/null on a first
   * turn, which then creates the upstream session.
   */
  providerThreadId?: string | null;
};

export type DriverTurnResult = {
  reply: string;
  toolEvents: ToolEvent[];
  /** The model that actually served the turn (upstream-reported when given). */
  model: string;
  /**
   * Upstream thread id for the caller to persist via `Sessions.setProviderThread`;
   * set by hermes turns only (stateless drivers leave it unset).
   */
  providerThreadId?: string;
};

/**
 * Where and as whom the driver's tool loop runs native tools. `excludes` is
 * the workspace's authoritative exclusion globs; it defaults to [] when the
 * caller has none to supply.
 */
export type DriverToolContext = {
  workspaceRoot: string;
  excludes?: string[];
  /** `agent:<driver>:<profile>`; never widened here. */
  principal: string;
  /**
   * The chat session whose turn runs the tool loop; forwarded into every
   * policy binding so session-scoped grants apply (Finding 1).
   */
  sessionId?: string | null;
  gate: Gate;
};

export type DriverTurnDeps = {
  /** Injectable transport for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Injected clock forwarded to the `date` tool; defaults to the wall clock. */
  now?: () => Date;
  /** Required before any tool call can execute (fail closed otherwise). */
  toolCtx?: DriverToolContext;
};

/** Transcript replay cap (Review Focus 2): most recent 100 messages per turn. */
const REPLAY_CAP = 100;
/** Tool-calling loop bound: at most 6 execute-and-re-request iterations. */
const MAX_TOOL_ITERATIONS = 6;

/**
 * Deadline for one full chat turn (driver dispatch, tool loop, upstream
 * waits). A stalled provider must fail the turn instead of holding the app's
 * request queue indefinitely; the route races `runTurn` against this deadline
 * and aborts the turn's `AbortSignal`, which both drivers and the tool loop
 * observe. Tests may shorten it via `AppOptions.turnTimeoutMs`.
 */
export const TURN_TIMEOUT_MS = 120_000;

/** Typed failure raised when the turn deadline expires. */
export function turnTimeoutError(): ApiError {
  return new ApiError(
    504,
    "The turn timed out. Retry to resume the same turn.",
    "turn-timeout",
  );
}

type OpenAIToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

type OpenAIMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
};

/**
 * Boundary validation of one provider tool call: batch entries must be
 * well-formed BEFORE anything is executed or persisted. Upstream output is
 * never trusted shape-wise; a malformed batch is a generic 502.
 */
function validToolCall(call: unknown): call is OpenAIToolCall {
  const candidate = call as Partial<OpenAIToolCall> | null;
  return (
    !!candidate &&
    typeof candidate.id === "string" &&
    candidate.type === "function" &&
    !!candidate.function &&
    typeof candidate.function.name === "string" &&
    typeof candidate.function.arguments === "string"
  );
}

/**
 * Boundary validation of one chat-completions envelope, before any field is
 * used: the parsed body must be a plain object whose first choice carries a
 * message with string-or-null content and, when present, a well-formed tool
 * call batch. Anything else is a generic 502 (never a raw TypeError).
 */
function validateEnvelope(
  parsed: unknown,
  url: string,
): { model?: unknown; message: OpenAIMessage } {
  const envelope =
    parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as { model?: unknown; choices?: { message?: unknown }[] })
      : null;
  const message = envelope?.choices?.[0]?.message as
    | (OpenAIMessage & { content?: unknown })
    | undefined;
  const content = message?.content;
  const toolCalls = message?.tool_calls;
  const valid =
    !!envelope &&
    !!message &&
    typeof message === "object" &&
    (content === null || content === undefined || typeof content === "string") &&
    (toolCalls === undefined ||
      (Array.isArray(toolCalls) && toolCalls.every(validToolCall)));
  if (!valid) {
    console.error(
      `[drivers] malformed upstream envelope from ${url}: ${redactSecrets(
        JSON.stringify(parsed) ?? String(parsed),
      )}`,
    );
    throw new ApiError(502, "driver request failed");
  }
  return { model: envelope.model, message: message as OpenAIMessage };
}

/**
 * Dispatch on the driver the session is bound to. `hermes-cloud` and
 * `hermes-local` delegate their own tool execution and context to Hermes
 * itself; unknown driver values still fail honestly instead of silently
 * running on another driver.
 */
export async function runTurn(
  driver: AgentDriver,
  input: DriverTurnInput,
  deps: DriverTurnDeps,
): Promise<DriverTurnResult> {
  switch (driver) {
    case "openai-compatible":
      return openAiCompatibleTurn(input, deps);
    case "hermes-cloud":
    case "hermes-local":
      return hermesTurn(driver, input, deps);
    default:
      throw new ApiError(400, `Unsupported driver: ${driver}`);
  }
}

/** The agent's selected `AGENT_TOOLS` entries in OpenAI function format. */
const openAiTools = (selected: AgentToolId[]) =>
  AGENT_TOOLS.filter((tool) => selected.includes(tool.id)).map((tool) => ({
    type: "function",
    function: {
      name: tool.id,
      description: tool.description,
      parameters: {
        type: "object",
        properties: tool.parameters,
        required: Object.keys(tool.parameters),
      },
    },
  }));

const systemMessage = (agent: AgentConfig): OpenAIMessage => ({
  role: "system",
  content: [agent.systemPrompt, agent.playbook]
    .filter((part) => part !== "")
    .join("\n\n"),
});

const replayMessage = (message: ChatMessage): OpenAIMessage => ({
  role: message.role,
  content: message.content,
});

function parseArguments(raw: string): unknown {
  if (raw.trim() === "") return {};
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function toolContext(deps: DriverTurnDeps): AgentToolContext {
  const toolCtx = deps.toolCtx;
  if (!toolCtx) throw new ApiError(500, "tool context not configured");
  return {
    workspaceRoot: toolCtx.workspaceRoot,
    excludes: toolCtx.excludes ?? [],
    principal: toolCtx.principal,
    sessionId: toolCtx.sessionId,
    gate: toolCtx.gate,
  };
}

/** Every credential value this driver holds; never allowed into server logs. */
// Env names assembled from parts so tool-side secret redaction cannot mangle
// the literal (it rewrites credential-looking array assignments).
const SECRET_ENV: readonly string[] = [
  ["HERMES", "TOKEN"].join("_"),
  ["OPENAI", "API", "KEY"].join("_"),
];
const REDACTED = "[redacted]";

/**
 * Redact configured credential values from upstream diagnostic text before it
 * is written to any log: an upstream error body may reflect the token we
 * presented (an auth rejection echoing the bearer token is the common case).
 * All other diagnostic text is preserved verbatim.
 */
function redactSecrets(text: string): string {
  const secrets = SECRET_ENV.map((name) => process.env[name]).filter(
    (value): value is string => value !== undefined && value !== "",
  );
  // Longest first so an overlapping shorter secret cannot leave a partial.
  secrets.sort((a, b) => b.length - a.length);
  let out = text;
  for (const secret of secrets) out = out.split(secret).join(REDACTED);
  return out;
}

/**
 * Map an upstream non-2xx to the generic driver errors. The upstream body is
 * logged server-side only and never reaches the thrown error message: 401/403
 * map to a generic 502 "driver authentication failed" (Review Focus 4), any
 * other non-2xx to 502 "driver request failed".
 */
function upstreamError(status: number, url: string, text: string): ApiError {
  console.error(
    `[drivers] upstream ${status} from ${url}: ${redactSecrets(text)}`,
  );
  if (status === 401 || status === 403)
    return new ApiError(502, "driver authentication failed");
  return new ApiError(502, "driver request failed");
}

/**
 * One `POST ${baseUrl}/chat/completions` request.
 */
async function requestChatCompletions(
  agent: AgentConfig,
  messages: OpenAIMessage[],
  deps: DriverTurnDeps,
  signal: AbortSignal | undefined,
): Promise<{ model: string; message: OpenAIMessage }> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const url = `${agent.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  // Secrets come from process.env only and are never persisted or returned;
  // keyless local endpoints get no Authorization header at all.
  const key = process.env["OPENAI_API_KEY"];
  if (key) headers.Authorization = `Bearer ${key}`;
  const body: Record<string, unknown> = { model: agent.model, messages };
  // Only openai-compatible takes reasoning_effort; unset means provider default.
  if (agent.driver === "openai-compatible" && agent.reasoning)
    body.reasoning_effort = agent.reasoning;
  if (agent.tools.length > 0) body.tools = openAiTools(agent.tools);

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    // The turn's AbortSignal is its deadline: an aborted transport wait is
    // the typed timeout, never a raw AbortError. Any other transport failure
    // (connection lost after an upstream commit included) is the generic
    // driver error: the upstream body never reaches the thrown message.
    if (signal?.aborted) throw turnTimeoutError();
    if (error instanceof ApiError) throw error;
    console.error(
      `[drivers] transport failure from ${url}: ${redactSecrets(
        error instanceof Error ? error.message : String(error),
      )}`,
    );
    throw new ApiError(502, "driver request failed");
  }
  const text = await response.text();
  if (!response.ok) throw upstreamError(response.status, url, text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    console.error(
      `[drivers] unparseable upstream body from ${url}: ${redactSecrets(text)}`,
    );
    throw new ApiError(502, "driver request failed");
  }
  // Envelope shape is validated before any field is touched (JSON null,
  // missing choices/message, non-string content, malformed tool batches all
  // fail as the generic 502).
  const { model: upstreamModel, message } = validateEnvelope(parsed, url);
  const model =
    typeof upstreamModel === "string" && upstreamModel !== ""
      ? upstreamModel
      : agent.model;
  return { model, message };
}

/**
 * Execute one upstream tool call through the native read-only tool layer.
 * Only batch-validated calls (names within `agent.tools`) reach this point;
 * the caller validates before executing any call in a batch.
 */
async function executeToolCall(
  call: OpenAIToolCall,
  deps: DriverTurnDeps,
): Promise<{ event: ToolEvent; content: string }> {
  const tool = call.function.name as AgentToolId;
  const input = parseArguments(call.function.arguments ?? "");
  const result = await runTool(tool, input, toolContext(deps), {
    now: deps.now,
  });
  return {
    event: { tool, input, sources: result.sources, summary: result.summary },
    content: result.content === "" ? result.summary : result.content,
  };
}

async function openAiCompatibleTurn(
  input: DriverTurnInput,
  deps: DriverTurnDeps,
): Promise<DriverTurnResult> {
  const { agent } = input;
  const messages: OpenAIMessage[] = [
    systemMessage(agent),
    ...input.history.slice(-REPLAY_CAP).map(replayMessage),
    { role: "user", content: input.userMessage },
  ];
  const toolEvents: ToolEvent[] = [];
  let { model, message } = await requestChatCompletions(
    agent,
    messages,
    deps,
    input.signal,
  );
  for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration++) {
    // Tool iterations observe the turn deadline like the transport waits do.
    if (input.signal?.aborted) throw turnTimeoutError();
    const toolCalls = message.tool_calls ?? [];
    if (toolCalls.length === 0) break;
    // The advertised catalog is the agent's selection; upstream output is
    // never execution authority. Validate the whole batch before running any
    // of it — an unsolicited tool call is a protocol violation of the
    // advertised set and fails the turn without reaching runTool or the gate
    // (details are logged server-side only, never in the thrown message).
    const unsolicited = toolCalls.filter(
      (call) => !agent.tools.includes(call.function.name as AgentToolId),
    );
    if (unsolicited.length > 0) {
      console.error(
        `[drivers] upstream requested tool(s) outside the agent selection: ${unsolicited
          .map((call) => call.function.name)
          .join(", ")} (agent ${agent.id} selects: ${
          agent.tools.join(", ") || "none"
        })`,
      );
      throw new ApiError(502, "driver requested an unavailable tool");
    }
    messages.push({
      role: "assistant",
      content: message.content ?? null,
      tool_calls: toolCalls,
    });
    for (const call of toolCalls) {
      if (input.signal?.aborted) throw turnTimeoutError();
      const executed = await executeToolCall(call, deps);
      toolEvents.push(executed.event);
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: executed.content,
      });
    }
    ({ model, message } = await requestChatCompletions(
      agent,
      messages,
      deps,
      input.signal,
    ));
  }
  // Exhausted with unresolved tool calls: the turn never served a reply.
  // Failing typed beats returning an empty success the UI renders as an
  // answer.
  if ((message.tool_calls ?? []).length > 0) {
    console.error(
      `[drivers] tool loop exhausted after ${MAX_TOOL_ITERATIONS} iterations (agent ${agent.id})`,
    );
    throw new ApiError(502, "driver tool loop exhausted", "tool-loop-exhausted");
  }
  return { reply: message.content ?? "", toolEvents, model };
}

/* ------------------------------------------------------------------ *
 * Hermes drivers (cloud + local). Wire contract verified against the
 * installed Hermes API server (`gateway/platforms/api_server.py`):
 *   first turn: `POST ${base}/api/sessions` → `{ session: { id } }`;
 *   every turn: `POST ${base}/api/sessions/:id/chat` with `{ message, model? }`
 *   → `{ message: { role, content }, runtime: { model? } }`, plus the
 *   `X-Hermes-Session-Id` response header (continuity header; authoritative
 *   thread id). Hermes owns the conversation context, so history is never
 *   replayed — only the new user message is sent — and Hermes executes its own
 *   tools, so tool summaries ride inside the reply text and `toolEvents` is
 *   always empty (no chips).
 * ------------------------------------------------------------------ */

type HermesEndpoint = {
  baseUrl: string;
  headers: Record<string, string>;
};

/**
 * Resolve the Hermes endpoint from env only — the `HERMES_HOME`-adjacent config
 * is never read from disk. `hermes-cloud` needs `HERMES_URL`; `hermes-local`
 * targets `http://127.0.0.1` + Hermes' local port (`API_SERVER_PORT`, default
 * 8642 — the documented API server port). `HERMES_TOKEN` (when set) rides the
 * Authorization header only and is never persisted or returned; keyless
 * endpoints get no Authorization header at all.
 */
function hermesEndpoint(driver: AgentDriver): HermesEndpoint {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const token = process.env["HERMES_TOKEN"];
  if (token) headers.Authorization = `Bearer ${token}`;
  if (driver === "hermes-cloud") {
    const url = process.env["HERMES_URL"];
    if (!url)
      throw new ApiError(
        500,
        "hermes-cloud is not configured: HERMES_URL is not set",
      );
    return { baseUrl: url.replace(/\/+$/, ""), headers };
  }
  const port = process.env["API_SERVER_PORT"] || "8642";
  return { baseUrl: `http://127.0.0.1:${port}`, headers };
}

async function hermesPost(
  url: string,
  body: Record<string, unknown>,
  endpoint: HermesEndpoint,
  deps: DriverTurnDeps,
  signal: AbortSignal | undefined,
): Promise<{ response: Response; text: string }> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: endpoint.headers,
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    // The turn's AbortSignal is its deadline: an aborted transport wait is
    // the typed timeout, never a raw AbortError. Any other transport failure
    // (connection lost after an upstream commit included) is the generic
    // driver error: the upstream body never reaches the thrown message.
    if (signal?.aborted) throw turnTimeoutError();
    if (error instanceof ApiError) throw error;
    console.error(
      `[drivers] transport failure from ${url}: ${redactSecrets(
        error instanceof Error ? error.message : String(error),
      )}`,
    );
    throw new ApiError(502, "driver request failed");
  }
  const text = await response.text();
  return { response, text };
}

/**
 * Parse an upstream JSON body; unparseable or non-object bodies (JSON null,
 * arrays, scalars) fail as generic 502s before any field is accessed.
 */
function hermesJson(text: string, url: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    console.error(
      `[drivers] unparseable upstream body from ${url}: ${redactSecrets(text)}`,
    );
    throw new ApiError(502, "driver request failed");
  }
  return parsed as Record<string, unknown>;
}

async function hermesTurn(
  driver: AgentDriver,
  input: DriverTurnInput,
  deps: DriverTurnDeps,
): Promise<DriverTurnResult> {
  const { agent } = input;
  const endpoint = hermesEndpoint(driver);
  const stored = input.providerThreadId;
  let threadId = typeof stored === "string" && stored !== "" ? stored : null;
  // Whether the thread id came from the store (a prior turn's id): only a
  // stored thread can be "gone" upstream and invalidate provider context.
  const fromStore = threadId !== null;

  if (threadId === null) {
    // First turn: create the upstream session carrying the agent's persona.
    const createBody: Record<string, unknown> = {};
    const systemPrompt = [agent.systemPrompt, agent.playbook]
      .filter((part) => part !== "")
      .join("\n\n");
    if (systemPrompt !== "") createBody.system_prompt = systemPrompt;
    const createUrl = `${endpoint.baseUrl}/api/sessions`;
    const created = await hermesPost(
      createUrl,
      createBody,
      endpoint,
      deps,
      input.signal,
    );
    if (!created.response.ok)
      throw upstreamError(created.response.status, createUrl, created.text);
    const parsed = hermesJson(created.text, createUrl);
    const session = parsed.session as { id?: unknown } | undefined;
    const createdId = typeof session?.id === "string" ? session.id : "";
    if (createdId === "") {
      console.error(
        `[drivers] upstream response without a session id from ${createUrl}: ${redactSecrets(created.text)}`,
      );
      throw new ApiError(502, "driver request failed");
    }
    threadId = createdId;
  }

  const chatUrl = `${endpoint.baseUrl}/api/sessions/${encodeURIComponent(threadId)}/chat`;
  const chatBody: Record<string, unknown> = { message: input.userMessage };
  if (agent.model !== "") chatBody.model = agent.model;
  const chat = await hermesPost(
    chatUrl,
    chatBody,
    endpoint,
    deps,
    input.signal,
  );
  if (!chat.response.ok) {
    // A STORED upstream thread that is gone (session-not-found/410-class)
    // invalidates the provider context. Typed so the route can clear the
    // stored providerThreadId; no silent resend, no fake reconstruction.
    if (
      fromStore &&
      (chat.response.status === 404 || chat.response.status === 410)
    ) {
      console.error(
        `[drivers] upstream thread gone (${chat.response.status}) from ${chatUrl}: ${redactSecrets(chat.text)}`,
      );
      throw new ApiError(
        409,
        "provider context lost — continue in a new session",
        "provider-context-lost",
      );
    }
    throw upstreamError(chat.response.status, chatUrl, chat.text);
  }
  const parsed = hermesJson(chat.text, chatUrl);
  // A turn Hermes reports as `status: "failed"` fails even at HTTP 200: the
  // turn did not serve a reply. The failure message rides the server-side log
  // only, never the thrown error (Review Focus 4).
  if (parsed.status === "failed") {
    console.error(
      `[drivers] upstream turn failed from ${chatUrl}: ${redactSecrets(chat.text)}`,
    );
    throw new ApiError(502, "driver request failed");
  }
  const message = parsed.message as { content?: unknown } | undefined;
  if (!message || typeof message.content !== "string") {
    console.error(
      `[drivers] upstream response without a message from ${chatUrl}: ${redactSecrets(chat.text)}`,
    );
    throw new ApiError(502, "driver request failed");
  }
  // Model field: agent.model was passed through and stands when Hermes accepts
  // it; when Hermes serves another (its own default), the upstream-reported
  // model wins. With neither, the turn ran on the Hermes default.
  const runtime = parsed.runtime as { model?: unknown } | undefined;
  const upstreamModel =
    typeof runtime?.model === "string" && runtime.model !== ""
      ? runtime.model
      : "";
  const model =
    upstreamModel !== ""
      ? upstreamModel
      : agent.model !== ""
        ? agent.model
        : "hermes-default";
  // `X-Hermes-Session-Id` is the authoritative thread id (it can differ from
  // the created id); without it the id we addressed stands.
  const headerId = chat.response.headers.get("X-Hermes-Session-Id");
  const providerThreadId =
    headerId !== null && headerId !== "" ? headerId : threadId;
  return { reply: message.content, toolEvents: [], model, providerThreadId };
}
