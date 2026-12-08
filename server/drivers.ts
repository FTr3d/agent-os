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
};

export type DriverTurnResult = {
  reply: string;
  toolEvents: ToolEvent[];
  /** The model that actually served the turn (upstream-reported when given). */
  model: string;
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
 * Dispatch on the driver the session is bound to. `hermes-cloud` and
 * `hermes-local` branch here in the follow-up task; until then they fail
 * honestly instead of silently running on another driver.
 */
export async function runTurn(
  driver: AgentDriver,
  input: DriverTurnInput,
  deps: DriverTurnDeps,
): Promise<DriverTurnResult> {
  switch (driver) {
    case "openai-compatible":
      return openAiCompatibleTurn(input, deps);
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
    gate: toolCtx.gate,
  };
}

/**
 * One `POST ${baseUrl}/chat/completions` request. Upstream error bodies are
 * logged server-side only and never reach the thrown error message: 401/403
 * map to a generic 502 "driver authentication failed" (Review Focus 4), any
 * other non-2xx to 502 "driver request failed".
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
  if (agent.tools.length > 0) body.tools = openAiTools(agent.tools);

  const response = await fetchImpl(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal,
  });
  const text = await response.text();
  if (response.status === 401 || response.status === 403) {
    console.error(`[drivers] upstream ${response.status} from ${url}: ${text}`);
    throw new ApiError(502, "driver authentication failed");
  }
  if (!response.ok) {
    console.error(`[drivers] upstream ${response.status} from ${url}: ${text}`);
    throw new ApiError(502, "driver request failed");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    console.error(`[drivers] unparseable upstream body from ${url}: ${text}`);
    throw new ApiError(502, "driver request failed");
  }
  const envelope = parsed as {
    model?: unknown;
    choices?: { message?: OpenAIMessage }[];
  };
  const message = envelope.choices?.[0]?.message;
  if (!message) {
    console.error(
      `[drivers] upstream response without a message from ${url}: ${text}`,
    );
    throw new ApiError(502, "driver request failed");
  }
  const model =
    typeof envelope.model === "string" && envelope.model !== ""
      ? envelope.model
      : agent.model;
  return { model, message };
}

/** Execute one upstream tool call through the native read-only tool layer. */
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
    const toolCalls = message.tool_calls ?? [];
    if (toolCalls.length === 0) break;
    messages.push({
      role: "assistant",
      content: message.content ?? null,
      tool_calls: toolCalls,
    });
    for (const call of toolCalls) {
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
  return { reply: message.content ?? "", toolEvents, model };
}
