import type {
  AgentConfig,
  AgentDriver,
  AgentToolId,
  ChatMessage,
  CredentialSummary,
  ReasoningEffort,
  Route,
  SourceId,
  ToolEvent,
} from "../../shared/types.js";
import {
  AGENT_TOOLS,
  runTool,
  toolWireName,
  wireToolId,
  type AgentToolContext,
  type CalendarEventReads,
  type Gate,
  type ProposalSink,
  type TierGate,
  type WriteGateLike,
} from "./agent-tools.js";
import { ApiError } from "../core/store.js";
import { CHAT_COMPLETIONS_BASE } from "./providers.js";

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
 * A route-dispatched turn's result: the plain turn result plus the route
 * identity for the transcript (agent-wiring plan, T3/T4). Routed turns set
 * `routeName` (and `fallbackFromRouteName` when a fallback answered); legacy
 * and hermes dispatch leave both unset.
 */
export type TurnResult = DriverTurnResult & {
  routeName?: string;
  fallbackFromRouteName?: string;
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
  /**
   * The write side of the tool loop. `note_write`/`note_propose` need all
   * three; a context without them advertises no write tool and refuses one by
   * name rather than writing outside the gate.
   */
  tiers?: TierGate;
  writer?: WriteGateLike;
  proposals?: ProposalSink;
  /** The turn's source, recorded on a proposal the agent files. */
  source?: SourceId;
  /**
   * The calendar reads the turn may make (the same `Events` service the
   * HTTP routes serve). Absent keeps the calendar tools failing closed by
   * name; the production app always supplies it (review finding 1).
   */
  calendar?: CalendarEventReads;
};

/**
 * The wire-level identity of one openai-compatible dispatch. Both the legacy
 * driver fields and the route table build this shape.
 */
export type RouteTurnSpec = {
  systemPrompt: string;
  playbook: string;
  tools: AgentToolId[];
  model: string;
  /** Requested base URL; the provider's own endpoint when no caller supplies one. */
  baseUrl: string;
  reasoning?: ReasoningEffort;
  /** Bearer from the route's credential; never logged, never returned. */
  apiKey?: string;
  /** Diagnostics only. */
  agentId: string;
};

/** Legacy driver fields expressed as a dispatch spec (the pre-route path). */
const turnSpecOf = (agent: AgentConfig): RouteTurnSpec => ({
  systemPrompt: agent.systemPrompt,
  playbook: agent.playbook,
  tools: agent.tools,
  model: agent.model,
  baseUrl: agent.baseUrl,
  ...(agent.reasoning ? { reasoning: agent.reasoning } : {}),
  agentId: agent.id,
});

export type DriverTurnDeps = {
  onToolStart?: () => void;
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
  extra: readonly string[] = [],
): { model?: unknown; message: OpenAIMessage } {
  const envelope =
    parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as { model?: unknown; choices?: { message?: unknown }[] })
      : null;
  const message = envelope?.choices?.[0]?.message as
    (OpenAIMessage & { content?: unknown }) | undefined;
  const content = message?.content;
  const toolCalls = message?.tool_calls;
  const valid =
    !!envelope &&
    !!message &&
    typeof message === "object" &&
    (content === null ||
      content === undefined ||
      typeof content === "string") &&
    (toolCalls === undefined ||
      (Array.isArray(toolCalls) && toolCalls.every(validToolCall)));
  if (!valid) {
    console.error(
      `[drivers] malformed upstream envelope from ${url}: ${redactSecrets(
        JSON.stringify(parsed) ?? String(parsed),
        extra,
      )}`,
    );
    throw new ApiError(502, "driver request failed", "driver-request-failed");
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
      return openAiCompatibleTurn(turnSpecOf(input.agent), input, deps);
    case "hermes-cloud":
    case "hermes-local":
      return hermesTurn(driver, input, deps);
    default:
      throw new ApiError(400, `Unsupported driver: ${driver}`);
  }
}

/* ------------------------------------------------------------------ *
 * Route dispatch (agent-wiring plan, T3/T4). The agent's turn runs on
 * its default route; the credential supplies the bearer, the route the
 * model and endpoint.
 * ------------------------------------------------------------------ */

/** What the driver layer needs from the wiring layer to dispatch a route. */
export type TurnRouting = {
  resolveRoute: (id: string) => Promise<Route | undefined>;
  resolveCredential: (id: string) => Promise<CredentialSummary | undefined>;
  /** Opens the stored credential; refuses unset rows (never logged). */
  secret: (id: string) => Promise<string>;
  /** Records credential use; must not throw and must not block the turn. */
  touch: (id: string) => Promise<void>;
  /**
   * Live bearer for `kind: "oauth"` credentials (T8): the OpenAI plan
   * refresh single-flight resolves the access token and persists every
   * rotated refresh token. A capped refresh surfaces as the typed
   * `provider-rate-limited`, which the fallback hop below treats like any
   * other provider failure. Optional so hand-built routing (tests, hermes
   * paths) is unaffected; an oauth credential without one errors typed.
   */
  accessToken?: (credential: CredentialSummary) => Promise<string>;
};

/**
 * One agent turn. Without a default route: the legacy driver path, unchanged.
 *
 * With one, the turn runs on the route: a set credential supplies the bearer;
 * an unset one falls back to the agent's legacy openai-compatible mirror
 * (identical endpoint/model, env bearer) so migrated agents behave exactly as
 * before until their generated credential gets a key. On a provider-side
 * failure (429, quota, transport — any 502 that is not an authentication
 * failure) the turn is retried ONCE, on the route's first `fallbackRouteIds`
 * entry; the result names the failed route via `fallbackFromRouteName`.
 */
export async function runAgentTurn(
  agent: AgentConfig,
  input: DriverTurnInput,
  deps: DriverTurnDeps,
  routing: TurnRouting,
): Promise<TurnResult> {
  if (!agent.defaultRouteId) return runTurn(agent.driver, input, deps);
  const primary = await routing.resolveRoute(agent.defaultRouteId);
  if (!primary)
    throw new ApiError(
      400,
      "The agent's default route no longer exists",
      "default-route-missing",
    );
  // Once a tool starts, retrying the original history can replay writes
  // or proposals even when the subsequent provider call fails.
  let startedTool = false;
  const routedDeps = {
    ...deps,
    onToolStart: () => {
      startedTool = true;
      deps.onToolStart?.();
    },
  };
  const dispatch = async (route: Route): Promise<TurnResult> => {
    const credential = await routing.resolveCredential(route.credentialId);
    /** The legacy mirror keeps migrated agents working before a key exists. */
    const mirror = agent.driver === "openai-compatible" && agent.baseUrl !== "";
    if (!credential && !mirror)
      throw new ApiError(
        400,
        `Route "${route.name}" points at a credential that does not exist`,
        "route-credential-missing",
      );
    if (credential && !credential.set && !mirror)
      throw new ApiError(
        409,
        `Route "${route.name}" points at a credential with no key set`,
        "route-credential-unset",
      );
    // Unset or missing credential on a legacy-mirrored agent: dispatch exactly
    // the pre-migration request (agent's own endpoint/model, env bearer).
    if (!credential || !credential.set)
      return runTurn(agent.driver, input, routedDeps);

    // A set credential: the route's endpoint (provider default when the route
    // does not override it), the route's model, the stored bearer.
    const baseUrl = route.baseUrl || CHAT_COMPLETIONS_BASE[credential.provider];
    if (!baseUrl)
      throw new ApiError(
        400,
        `Route "${route.name}" needs a baseUrl: provider ${credential.provider} has no chat endpoint wired`,
        "route-endpoint-missing",
      );
    // The bearer: an api_key credential opens its stored key; an oauth
    // credential resolves the live plan access token through the refresh
    // single-flight (rotation persisted there), never the sealed bundle.
    const apiKey = await (credential.kind === "oauth" && routing.accessToken
      ? routing.accessToken(credential)
      : routing.secret(credential.id));
    void routing.touch(credential.id).catch(() => {});
    const result = await openAiCompatibleTurn(
      {
        systemPrompt: agent.systemPrompt,
        playbook: agent.playbook,
        tools: agent.tools,
        model: route.model,
        baseUrl,
        ...(route.params.reasoning_effort
          ? { reasoning: route.params.reasoning_effort }
          : {}),
        apiKey,
        agentId: agent.id,
      },
      input,
      routedDeps,
    );
    return { ...result, routeName: route.name };
  };
  /** Provider-side failures trigger the single fallback hop (agent-wiring T4). */
  const retryable = (error: unknown): boolean =>
    error instanceof ApiError &&
    error.status === 502 &&
    error.code !== "driver-authentication-failed";
  try {
    return await dispatch(primary);
  } catch (error) {
    if (startedTool || !retryable(error)) throw error;
    const fallbackId = primary.fallbackRouteIds[0];
    if (!fallbackId) throw error;
    const fallbackRoute = await routing.resolveRoute(fallbackId);
    // A fallback id that no longer resolves is a broken table, not a
    // provider failure: surface the original error.
    if (!fallbackRoute) throw error;
    const result = await dispatch(fallbackRoute);
    return {
      ...result,
      routeName: result.routeName ?? fallbackRoute.name,
      fallbackFromRouteName: primary.name,
    };
  }
}

/**
 * The agent's selected `AGENT_TOOLS` entries in OpenAI function format.
 * The advertised name is the provider wire form (`toolWireName`: a "."
 * is not a legal function-name character, review finding 3), the
 * catalogue's `required` flags become a proper schema `required` array
 * and are stripped from the property descriptors (a boolean `required`
 * on a subschema is malformed JSON Schema, review finding 5).
 */
const openAiTools = (selected: AgentToolId[]) =>
  AGENT_TOOLS.filter((tool) => selected.includes(tool.id)).map((tool) => ({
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
  }));

const systemMessage = (
  spec: Pick<AgentConfig, "systemPrompt" | "playbook">,
): OpenAIMessage => ({
  role: "system",
  content: [spec.systemPrompt, spec.playbook]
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
    tiers: toolCtx.tiers,
    writer: toolCtx.writer,
    proposals: toolCtx.proposals,
    source: toolCtx.source,
    calendar: toolCtx.calendar,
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
 * `extra` adds the credential secrets in use by the current dispatch beyond
 * the env keys; all other diagnostic text is preserved verbatim. Reused by
 * the MCP client (T5) so a probe error can never carry a connection token.
 */
export function redactSecrets(
  text: string,
  extra: readonly string[] = [],
): string {
  const secrets = [
    ...SECRET_ENV.map((name) => process.env[name]).filter(
      (value): value is string => value !== undefined && value !== "",
    ),
    ...extra.filter((value) => value !== ""),
  ];
  // Longest first so an overlapping shorter secret cannot leave a partial.
  secrets.sort((a, b) => b.length - a.length);
  let out = text;
  for (const secret of secrets) out = out.split(secret).join(REDACTED);
  return out;
}

/**
 * Map an upstream non-2xx to the generic driver errors. The upstream body is
 * logged server-side only and never reaches the thrown error message: 401/403
 * map to a generic 502 "driver authentication failed" (Review Focus 4), a 429
 * becomes the typed `provider-rate-limited` (the fallback trigger, T4) and any
 * other non-2xx to 502 "driver request failed". Reused by domain/agents/oauth-openai.ts
 * so the token endpoint maps caps to exactly the same typed error.
 */
export function upstreamError(
  status: number,
  url: string,
  text: string,
  extra: readonly string[] = [],
): ApiError {
  console.error(
    `[drivers] upstream ${status} from ${url}: ${redactSecrets(text, extra)}`,
  );
  if (status === 401 || status === 403)
    return new ApiError(
      502,
      "driver authentication failed",
      "driver-authentication-failed",
    );
  if (status === 429)
    return new ApiError(502, "driver request failed", "provider-rate-limited");
  // Generic provider failures stay uncoded: transport faults and unparseable
  // bodies throw uncoded 502s too, and T4 classifies fallback-ability by the
  // ABSENCE of the auth code rather than the presence of a retry code.
  return new ApiError(502, "driver request failed");
}

/**
 * One `POST ${baseUrl}/chat/completions` request for a dispatch spec.
 */
async function requestChatCompletions(
  spec: RouteTurnSpec,
  messages: OpenAIMessage[],
  deps: DriverTurnDeps,
  signal: AbortSignal | undefined,
): Promise<{ model: string; message: OpenAIMessage }> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const url = `${spec.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  // The bearer comes from the route's credential when the dispatch carries
  // one, else from the instance env (the legacy path). Keyless endpoints get
  // no Authorization header. Secrets are never persisted or returned.
  const key = spec.apiKey ?? process.env["OPENAI_API_KEY"];
  if (key) headers.Authorization = `Bearer ${key}`;
  // Every log line in this dispatch redacts the credential in use as well as
  // the env keys: an upstream echo must never leak a stored secret.
  const logExtras: readonly string[] = [key ?? ""];
  const body: Record<string, unknown> = { model: spec.model, messages };
  // Only openai-compatible takes reasoning_effort; unset means provider default.
  if (spec.reasoning) body.reasoning_effort = spec.reasoning;
  if (spec.tools.length > 0) body.tools = openAiTools(spec.tools);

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
        logExtras,
      )}`,
    );
    throw new ApiError(502, "driver request failed", "driver-request-failed");
  }
  const text = await response.text();
  if (!response.ok) throw upstreamError(response.status, url, text, logExtras);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    console.error(
      `[drivers] unparseable upstream body from ${url}: ${redactSecrets(text, logExtras)}`,
    );
    throw new ApiError(502, "driver request failed", "driver-request-failed");
  }
  // Envelope shape is validated before any field is touched (JSON null,
  // missing choices/message, non-string content, malformed tool batches all
  // fail as the generic 502).
  const { model: upstreamModel, message } = validateEnvelope(
    parsed,
    url,
    logExtras,
  );
  const model =
    typeof upstreamModel === "string" && upstreamModel !== ""
      ? upstreamModel
      : spec.model;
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
  // Upstream names arrive in the provider's wire form; execution keys on
  // the exact internal id the catalogue registered (review finding 3).
  const tool = wireToolId(call.function.name);
  if (!tool) throw new ApiError(502, "driver requested an unavailable tool");
  const input = parseArguments(call.function.arguments ?? "");
  deps.onToolStart?.();
  const result = await runTool(tool, input, toolContext(deps), {
    now: deps.now,
  });
  return {
    event: { tool, input, sources: result.sources, summary: result.summary },
    content:
      result.content === ""
        ? result.summary
        : tool === "note_read"
          ? result.summary + "\n\n" + result.content
          : result.content,
  };
}

async function openAiCompatibleTurn(
  spec: RouteTurnSpec,
  input: DriverTurnInput,
  deps: DriverTurnDeps,
): Promise<DriverTurnResult> {
  const messages: OpenAIMessage[] = [
    systemMessage(spec),
    ...input.history.slice(-REPLAY_CAP).map(replayMessage),
    { role: "user", content: input.userMessage },
  ];
  const toolEvents: ToolEvent[] = [];
  let { model, message } = await requestChatCompletions(
    spec,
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
    // Upstream names arrive in the provider's wire form, so they map back
    // to the product's internal ids before anything is checked or executed
    // (review finding 3); a name the catalogue never advertised is
    // unsolicited by definition.
    const unsolicited = toolCalls.filter((call) => {
      const id = wireToolId(call.function.name);
      return id === null || !spec.tools.includes(id);
    });
    if (unsolicited.length > 0) {
      console.error(
        `[drivers] upstream requested tool(s) outside the agent selection: ${unsolicited
          .map((call) => call.function.name)
          .join(", ")} (agent ${spec.agentId} selects: ${
          spec.tools.join(", ") || "none"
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
      spec,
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
      `[drivers] tool loop exhausted after ${MAX_TOOL_ITERATIONS} iterations (agent ${spec.agentId})`,
    );
    throw new ApiError(
      502,
      "driver tool loop exhausted",
      "tool-loop-exhausted",
    );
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
