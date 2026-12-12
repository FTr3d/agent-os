/**
 * Minimal MCP client for lane-A connection probes (agent-wiring plan, T5).
 *
 * Speaks enough of the Model Context Protocol to discover tools:
 * `initialize` (protocol version + client info) -> read the server's
 * capabilities -> `notifications/initialized` -> `tools/list`. No
 * resources, no prompts, no sampling, no tools-* round trips.
 *
 * Two transports, matched by the connection row:
 * - "http" is Streamable HTTP (2025-03-26+): one URL, JSON-RPC over POST,
 *   responses as JSON or as an SSE event stream on the same POST, session
 *   kept via the `Mcp-Session-Id` response header.
 * - "sse" is the legacy HTTP+SSE transport (2024-11-05): a GET opens the
 *   event stream, the server names the POST endpoint in an `endpoint`
 *   event, requests ride POSTs, responses come back over the stream.
 *
 * Bounds: one AbortController covers the whole probe (default 10 s), every
 * response body is read under a byte cap, and the parsed tool list is
 * capped. Every failure surfaces as a typed `McpProbeFailure`
 * (mcp-unreachable | mcp-handshake-failed | mcp-timeout | mcp-unauthorized)
 * whose message never carries a credential: server-provided text passes
 * through `redactSecrets` with the bearer token in use before it can reach
 * an error or a log line. Only URL transports exist here — nothing in this
 * module ever spawns a local process.
 */
import { redactSecrets } from "./drivers.js";

/** Typed, bounded probe failure categories; none carry secret material. */
export type McpProbeErrorCode =
  | "mcp-unreachable"
  | "mcp-handshake-failed"
  | "mcp-timeout"
  | "mcp-unauthorized";

export type McpTransport = "http" | "sse";

export type McpToolInfo = { name: string; description: string };

/** One probe outcome; on failure `error` is a redacted, bounded sentence. */
export type McpProbeOutcome =
  | { ok: true; tools: McpToolInfo[]; toolCount: number }
  | {
      ok: false;
      tools: McpToolInfo[];
      error: string;
      code: McpProbeErrorCode;
    };

export const MCP_PROBE_TIMEOUT_MS = 10_000;
/** Hard bound on any single response body the probe will read. */
const MAX_RESPONSE_BYTES = 512 * 1024;
const MAX_LOGGED_BODY = 400;
const MAX_TOOLS = 500;
const MAX_TOOL_DESCRIPTION = 2_000;
const MAX_SERVER_ERROR = 200;

export class McpProbeFailure extends Error {
  constructor(
    public code: McpProbeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "McpProbeFailure";
  }
}

type JsonRpcRequest = {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: unknown;
};
type JsonRpcNotification = { jsonrpc: "2.0"; method: string; params?: unknown };
type JsonRpcOutbound = JsonRpcRequest | JsonRpcNotification;
type JsonRpcResponse = {
  id?: number | null;
  result?: unknown;
  error?: { code?: number; message?: unknown; data?: unknown } | null;
};

export type McpClientOptions = {
  transport: McpTransport;
  url: string;
  /** Bearer token for the Authorization header; omitted for open servers. */
  bearer?: string;
  /** Whole-probe deadline, initialize through tools/list. */
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  clientInfo?: { name: string; version: string };
  /** Offered in initialize; the server picks the actual protocol version. */
  protocolVersion?: string;
};

export const DEFAULT_MCP_CLIENT_INFO = { name: "agent-os", version: "0.1.0" };

const TRANSPORT_ERRNOS = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNABORTED",
]);

const TLS_ERRNOS = new Set([
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "CERT_HAS_EXPIRED",
]);

export class McpClient {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxBytes = MAX_RESPONSE_BYTES;
  private readonly transport: McpTransport;
  private readonly url: string;
  private readonly bearer: string | undefined;
  private readonly clientInfo: { name: string; version: string };
  private readonly offeredProtocolVersion: string;
  /** Session id from `Mcp-Session-Id`, kept for the follow-up requests. */
  private sessionId: string | null = null;
  /** The negotiated version; echoed as `MCP-Protocol-Version` afterwards. */
  private protocolVersion: string;
  private nextId = 1;

  constructor(options: McpClientOptions) {
    this.transport = options.transport;
    this.url = options.url;
    this.bearer =
      options.bearer && options.bearer !== "" ? options.bearer : undefined;
    this.timeoutMs = options.timeoutMs ?? MCP_PROBE_TIMEOUT_MS;
    this.clientInfo = options.clientInfo ?? DEFAULT_MCP_CLIENT_INFO;
    this.offeredProtocolVersion = options.protocolVersion ?? "2025-06-18";
    this.protocolVersion = this.offeredProtocolVersion;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  /**
   * initialize -> capabilities -> notifications/initialized -> tools/list.
   * The single AbortController bounds the whole exchange; every failure is
   * a typed McpProbeFailure whose message is redacted against the bearer.
   */
  async listTools(): Promise<McpToolInfo[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    // Never hold the process open on a dead socket once the outcome is in.
    timer.unref?.();
    try {
      return this.transport === "sse"
        ? await this.toolsViaLegacySse(controller.signal)
        : await this.toolsViaStreamableHttp(controller.signal);
    } catch (error) {
      throw this.classify(error, controller.signal);
    } finally {
      controller.abort();
      clearTimeout(timer);
    }
  }

  /** Map any thrown value onto the four typed probe failures. */
  private classify(error: unknown, signal: AbortSignal): McpProbeFailure {
    if (signal.aborted || isAbortLike(error))
      return new McpProbeFailure(
        "mcp-timeout",
        `mcp probe exceeded its ${this.timeoutMs} ms bound`,
      );
    if (error instanceof McpProbeFailure) return error;
    const errno = (error as { code?: unknown } | null)?.code;
    if (typeof errno === "string" && TRANSPORT_ERRNOS.has(errno))
      return new McpProbeFailure(
        "mcp-unreachable",
        "mcp server is unreachable",
      );
    if (typeof errno === "string" && TLS_ERRNOS.has(errno))
      return new McpProbeFailure(
        "mcp-unreachable",
        "mcp server TLS certificate could not be trusted",
      );
    // Unlisted transport-layer faults (proxy failures, DNS oddities…) are
    // still "cannot reach the server"; protocol faults throw typed above.
    return new McpProbeFailure("mcp-unreachable", "mcp server is unreachable");
  }

  /* ------------------------------------------------------------ *
   * Streamable HTTP (transport: "http")
   * ---------------------------------------------------------- */

  private async toolsViaStreamableHttp(
    signal: AbortSignal,
  ): Promise<McpToolInfo[]> {
    const initId = this.nextId++;
    const initResponse = await this.jsonPost(
      this.url,
      {
        jsonrpc: "2.0",
        id: initId,
        method: "initialize",
        params: initializeParams(this.clientInfo, this.offeredProtocolVersion),
      },
      signal,
    );
    this.keepSession(initResponse);
    const initText = await readBodyBounded(
      initResponse,
      this.maxBytes,
      "initialize",
    );
    const initResult = pickResult(
      parsePayload(
        initText,
        initResponse.headers.get("content-type"),
        this.bearer,
        "initialize",
      ),
      initId,
      "initialize",
      this.bearer,
    );
    this.protocolVersion =
      typeof initResult.protocolVersion === "string"
        ? initResult.protocolVersion
        : this.offeredProtocolVersion;
    const capabilities = initResult["capabilities"];
    if (!capabilities || typeof capabilities !== "object")
      throw new McpProbeFailure(
        "mcp-handshake-failed",
        "initialize result carried no capabilities",
      );

    const notification = await this.jsonPost(
      this.url,
      { jsonrpc: "2.0", method: "notifications/initialized" },
      signal,
    );
    // Notifications answer empty (or not at all): release the body now, the
    // socket stays reusable for tools/list.
    discardBody(notification);

    const toolsId = this.nextId++;
    const toolsResponse = await this.jsonPost(
      this.url,
      { jsonrpc: "2.0", id: toolsId, method: "tools/list", params: {} },
      signal,
    );
    this.keepSession(toolsResponse);
    const toolsText = await readBodyBounded(
      toolsResponse,
      this.maxBytes,
      "tools/list",
    );
    const toolsResult = pickResult(
      parsePayload(
        toolsText,
        toolsResponse.headers.get("content-type"),
        this.bearer,
        "tools/list",
      ),
      toolsId,
      "tools/list",
      this.bearer,
    );
    return extractTools(toolsResult, "tools/list");
  }

  /* ------------------------------------------------------------ *
   * Legacy HTTP + SSE (transport: "sse")
   * ---------------------------------------------------------- */

  private async toolsViaLegacySse(signal: AbortSignal): Promise<McpToolInfo[]> {
    // The GET stream is the response channel; it names the POST endpoint.
    const streamResponse = await this.fetchImpl(this.url, {
      method: "GET",
      headers: {
        ...this.authHeaders(),
        Accept: "text/event-stream",
        "Cache-Control": "no-cache",
      },
      signal,
    });
    await requireOk(streamResponse, "sse stream", this.bearer);
    const contentType = streamResponse.headers.get("content-type") ?? "";
    if (!contentType.includes("text/event-stream"))
      throw new McpProbeFailure(
        "mcp-handshake-failed",
        "sse endpoint did not return an event stream",
      );
    this.keepSession(streamResponse);

    const stream = new SseEventStream();
    const reader = streamResponse.body?.getReader();
    if (!reader)
      throw new McpProbeFailure(
        "mcp-handshake-failed",
        "sse stream had no readable body",
      );
    const pump = (async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) stream.push(value);
        }
      } catch (error) {
        stream.close(error);
        return;
      }
      stream.close();
    })();

    try {
      const endpointEvent = await stream.waitFor(
        (event) => event.event === "endpoint",
      );
      let endpoint: URL;
      try {
        endpoint = new URL(endpointEvent.data.trim(), this.url);
      } catch {
        throw new McpProbeFailure(
          "mcp-handshake-failed",
          "sse endpoint event carried no usable URL",
        );
      }

      const initId = this.nextId++;
      const initPost = await this.post(
        endpoint,
        {
          jsonrpc: "2.0",
          id: initId,
          method: "initialize",
          params: initializeParams(
            this.clientInfo,
            this.offeredProtocolVersion,
          ),
        },
        signal,
      );
      await requireOk(initPost, "initialize", this.bearer);
      discardBody(initPost);
      const initResult = await takeJsonRpcResult(
        stream,
        initId,
        "initialize",
        this.bearer,
      );
      this.protocolVersion =
        typeof initResult.protocolVersion === "string"
          ? initResult.protocolVersion
          : this.offeredProtocolVersion;
      const capabilities = initResult["capabilities"];
      if (!capabilities || typeof capabilities !== "object")
        throw new McpProbeFailure(
          "mcp-handshake-failed",
          "initialize result carried no capabilities",
        );

      const initNotification = await this.post(
        endpoint,
        {
          jsonrpc: "2.0",
          method: "notifications/initialized",
        },
        signal,
      );
      await requireOk(
        initNotification,
        "notifications/initialized",
        this.bearer,
      );
      discardBody(initNotification);

      const toolsId = this.nextId++;
      const toolsPost = await this.post(
        endpoint,
        {
          jsonrpc: "2.0",
          id: toolsId,
          method: "tools/list",
          params: {},
        },
        signal,
      );
      await requireOk(toolsPost, "tools/list", this.bearer);
      discardBody(toolsPost);
      const toolsResult = await takeJsonRpcResult(
        stream,
        toolsId,
        "tools/list",
        this.bearer,
      );
      return extractTools(toolsResult, "tools/list");
    } finally {
      // The event stream stays open by design; cancel the reader so the
      // pump's pending read settles and awaiting it cannot outlive the
      // probe (a success must not wait on the server to close its stream).
      await reader.cancel().catch(() => {});
      await pump.catch(() => {});
    }
  }

  /* ------------------------------------------------------------ *
   * Shared HTTP plumbing
   * ---------------------------------------------------------- */

  /** Record `Mcp-Session-Id` when a response carries one. */
  private keepSession(response: Response): void {
    const session = response.headers.get("mcp-session-id");
    if (session) this.sessionId = session;
  }

  private authHeaders(): Record<string, string> {
    return this.bearer ? { Authorization: `Bearer ${this.bearer}` } : {};
  }

  private bodyHeaders(): Record<string, string> {
    return {
      "Content-Type": "application/json",
      ...(this.sessionId ? { "Mcp-Session-Id": this.sessionId } : {}),
      // Version echoing applies from the follow-up requests onward; senders
      // that have not initialized yet simply offer theirs in initialize.
      "MCP-Protocol-Version": this.protocolVersion,
      ...this.authHeaders(),
    };
  }

  private async jsonPost(
    url: string,
    message: JsonRpcOutbound,
    signal: AbortSignal,
  ): Promise<Response> {
    const response = await this.fetchImpl(url, {
      method: "POST",
      headers: this.bodyHeaders(),
      body: JSON.stringify(message),
      signal,
    });
    await requireOk(response, message.method, this.bearer);
    // The caller reads this body — initialize and tools/list responses
    // carry the JSON-RPC replies. Only notification bodies are released.
    return response;
  }

  /** One POST on the legacy sse endpoint; the response rides the stream. */
  private post(
    endpoint: URL,
    message: JsonRpcOutbound,
    signal: AbortSignal,
  ): Promise<Response> {
    return this.fetchImpl(endpoint, {
      method: "POST",
      headers: this.bodyHeaders(),
      body: JSON.stringify(message),
      signal,
    });
  }
}

/* ------------------------------------------------------------ *
 * Protocol framing helpers
 * ---------------------------------------------------------- */

function initializeParams(
  clientInfo: { name: string; version: string },
  protocolVersion: string,
) {
  return {
    // No client capabilities: this probe reads tools and nothing else.
    capabilities: {},
    clientInfo,
    protocolVersion,
  };
}

/** Release a response body we do not need; sockets stay reusable. */
function discardBody(response: Response): void {
  response.body?.cancel().catch(() => {});
}

/**
 * Map a non-2xx onto a typed failure. The body is logged redacted, bounded,
 * one line, and never embedded in the thrown message: auth rejections are
 * exactly the responses that echo the presented bearer token back.
 */
async function requireOk(
  response: Response,
  label: string,
  bearer: string | undefined,
): Promise<void> {
  if (response.ok) return;
  const body = await readBodyBoundedSilent(response, 8 * 1024);
  console.error(
    `[mcp] ${label} → HTTP ${response.status}: ${redactSecrets(
      body.trim().slice(0, MAX_LOGGED_BODY),
      [bearer ?? ""],
    )}`,
  );
  if (response.status === 401 || response.status === 403)
    throw new McpProbeFailure(
      "mcp-unauthorized",
      `mcp server rejected the credentials (HTTP ${response.status})`,
    );
  throw new McpProbeFailure(
    "mcp-handshake-failed",
    `mcp server answered HTTP ${response.status} to ${label}`,
  );
}

/**
 * Parse one POST response body: JSON (single object or a batch) or an SSE
 * event stream. Malformed JSON is a typed handshake failure.
 */
function parsePayload(
  text: string,
  contentType: string | null,
  bearer: string | undefined,
  label: string,
): unknown[] {
  const trimmed = text.trim();
  if (!trimmed) {
    console.error(`[mcp] ${label}: empty response body`);
    throw new McpProbeFailure(
      "mcp-handshake-failed",
      `${label} response carried no body`,
    );
  }
  if (contentType?.includes("text/event-stream")) {
    const parser = new SseParser();
    const messages: unknown[] = [];
    for (const event of [...parser.pushText(trimmed), ...parser.flush()])
      messages.push(...tryParseEvent(event, bearer));
    return messages;
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    throw new McpProbeFailure(
      "mcp-handshake-failed",
      `${label} response was not valid JSON`,
    );
  }
}

/** Find the response matching `id` in a parsed payload batch. */
function findResponse(messages: unknown[], id: number): JsonRpcResponse | null {
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    if ((message as JsonRpcResponse).id === id)
      return message as JsonRpcResponse;
  }
  return null;
}

/**
 * Pull the result of the response with `id` out of a parsed payload,
 * validating the JSON-RPC error slot. Responses to other ids (or
 * notifications) are skipped; a server error message is bounded and
 * bearer-redacted before it becomes a failure message.
 */
function pickResult(
  messages: unknown[],
  id: number,
  label: string,
  bearer: string | undefined,
): Record<string, unknown> {
  const response = findResponse(messages, id);
  if (!response)
    throw new McpProbeFailure(
      "mcp-handshake-failed",
      `${label} response did not match the request`,
    );
  if (response.error) {
    const raw =
      typeof response.error.message === "string" ? response.error.message : "";
    const message = redactSecrets(raw.slice(0, MAX_SERVER_ERROR), [
      bearer ?? "",
    ]);
    console.error(`[mcp] ${label} server error: ${message}`);
    throw new McpProbeFailure(
      "mcp-handshake-failed",
      `${label} failed: ${message || "server error"}`,
    );
  }
  if (!response.result || typeof response.result !== "object")
    throw new McpProbeFailure(
      "mcp-handshake-failed",
      `${label} response carried no result`,
    );
  return response.result as Record<string, unknown>;
}

/** Normalize tools/list result entries into the persisted row shape. */
function extractTools(result: unknown, label: string): McpToolInfo[] {
  const tools = (result as { tools?: unknown } | null)?.tools;
  if (!Array.isArray(tools))
    throw new McpProbeFailure(
      "mcp-handshake-failed",
      `${label} result carried no tools array`,
    );
  const out: McpToolInfo[] = [];
  for (const entry of tools.slice(0, MAX_TOOLS)) {
    if (!entry || typeof entry !== "object") continue;
    const { name, description } = entry as {
      name?: unknown;
      description?: unknown;
    };
    if (typeof name !== "string" || !name.trim()) continue;
    out.push({
      name,
      description:
        typeof description === "string"
          ? description.slice(0, MAX_TOOL_DESCRIPTION)
          : "",
    });
  }
  return out;
}

function isAbortLike(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" ||
      error.name === "TimeoutError" ||
      /aborted/i.test(error.message))
  );
}

/* ------------------------------------------------------------ *
 * Bounded body reads
 * ---------------------------------------------------------- */

/**
 * Read a response body under a byte cap so a verbose server cannot make a
 * probe absorb unboundedly much. Abort signals surface as reader
 * rejections; `classify` maps them to the typed timeout.
 */
async function readBodyBounded(
  response: Response,
  maxBytes: number,
  label: string,
): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new McpProbeFailure(
        "mcp-handshake-failed",
        `${label} response exceeded the ${maxBytes} byte bound`,
      );
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString(
    "utf8",
  );
}

/** Used only to bound a body that is about to be logged and discarded. */
async function readBodyBoundedSilent(
  response: Response,
  maxBytes: number,
): Promise<string> {
  try {
    return await readBodyBounded(response, maxBytes, "body");
  } catch {
    return "";
  }
}

/* ------------------------------------------------------------ *
 * SSE parsing
 * ---------------------------------------------------------- */

export type SseEvent = { event: string; data: string };

/**
 * Incremental SSE parser (RFC 7330 field rules, trimmed to what a probe
 * needs: `event:`, `data:`, comments, blank-line dispatch). Feeds on byte
 * chunks and only decodes complete lines, so chunk boundaries cannot split
 * a multibyte character.
 */
export class SseParser {
  private pending: Buffer[] = [];
  private eventName = "message";
  private dataLines: string[] = [];

  push(chunk: Uint8Array): SseEvent[] {
    this.pending.push(Buffer.from(chunk));
    const buffered = Buffer.concat(this.pending);
    const lastNewline = buffered.lastIndexOf(0x0a);
    if (lastNewline === -1) return [];
    const complete = buffered.subarray(0, lastNewline).toString("utf8");
    this.pending = [Buffer.from(buffered.subarray(lastNewline + 1))];
    return this.consumeLines(complete.split("\n"));
  }

  /** Emit any event queued when the stream ends mid-frame. */
  flush(): SseEvent[] {
    const tail = Buffer.concat(this.pending);
    this.pending = [];
    return this.consumeLines([tail.toString("utf8"), "\n"]);
  }

  /** Parse whole text (used for complete POST response streams). */
  pushText(text: string): SseEvent[] {
    return this.consumeLines(text.split("\n"));
  }

  private consumeLines(lines: string[]): SseEvent[] {
    const events: SseEvent[] = [];
    for (const rawLine of lines) {
      const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
      if (line === "") {
        if (this.dataLines.length > 0)
          events.push({
            event: this.eventName,
            data: this.dataLines.join("\n"),
          });
        this.eventName = "message";
        this.dataLines = [];
        continue;
      }
      if (line.startsWith(":")) continue; // comment / keep-alive
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
      if (field === "event") this.eventName = value || "message";
      else if (field === "data") this.dataLines.push(value);
      // id:, retry: and unknown fields are irrelevant to the probe.
    }
    return events;
  }
}

/**
 * A running SSE stream reduced to an event queue with id-based matching.
 * `waitFor` resolves with the first event satisfying `test` (queue first),
 * and every pending waiter is rejected once the stream closes under us.
 */
class SseEventStream {
  private parser = new SseParser();
  private queue: SseEvent[] = [];
  private waiters: Array<{
    test: (event: SseEvent) => boolean;
    resolve: (event: SseEvent) => void;
    reject: (error: unknown) => void;
  }> = [];
  /** null while open; a reason (Error or "closed") once finished. */
  private closed: unknown = null;

  push(chunk: Uint8Array): void {
    for (const event of this.parser.push(chunk)) this.dispatch(event);
  }

  close(reason?: unknown): void {
    if (this.closed !== null) return;
    this.closed = reason ?? "closed";
    for (const event of this.parser.flush()) this.dispatch(event);
    const error =
      this.closed instanceof Error
        ? this.closed
        : new McpProbeFailure(
            "mcp-handshake-failed",
            "sse stream closed before the response arrived",
          );
    for (const waiter of this.waiters.splice(0, this.waiters.length))
      waiter.reject(error);
  }

  private dispatch(event: SseEvent): void {
    if (this.closed !== null) return;
    const index = this.waiters.findIndex((waiter) => waiter.test(event));
    if (index >= 0) {
      const [waiter] = this.waiters.splice(index, 1);
      waiter.resolve(event);
      return;
    }
    // Bound the queue: a chatty server must not grow it unboundedly.
    this.queue.push(event);
    if (this.queue.length > 100) this.queue.shift();
  }

  waitFor(test: (event: SseEvent) => boolean): Promise<SseEvent> {
    const index = this.queue.findIndex(test);
    if (index >= 0) {
      const [event] = this.queue.splice(index, 1);
      return Promise.resolve(event);
    }
    if (this.closed !== null) {
      const error =
        this.closed instanceof Error
          ? this.closed
          : new McpProbeFailure(
              "mcp-handshake-failed",
              "sse stream closed before the response arrived",
            );
      return Promise.reject(error);
    }
    return new Promise<SseEvent>((resolve, reject) => {
      this.waiters.push({ test, resolve, reject });
    });
  }
}

/**
 * Await the `message` event whose data holds the JSON-RPC response with
 * `id` (batches tolerated), then validate it like any other response.
 */
async function takeJsonRpcResult(
  stream: SseEventStream,
  id: number,
  label: string,
  bearer: string | undefined,
): Promise<Record<string, unknown>> {
  const event = await stream.waitFor((candidate) => {
    if (candidate.event !== "message") return false;
    return findResponse(tryParseEvent(candidate, bearer), id) !== null;
  });
  return pickResult(tryParseEvent(event, bearer), id, label, bearer);
}

/** Non-JSON events (keep-alives, odd payloads) are ignored, never echoed. */
function tryParseEvent(event: SseEvent, bearer: string | undefined): unknown[] {
  if (!event.data.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(event.data);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}
