import express from "express";
import { existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { Tasks } from "./tasks/tasks.js";
import { Deadlines } from "./calendar/deadlines.js";
import { Agents } from "./agents/agents.js";
import { Credentials } from "./agents/credentials.js";
import { Routes } from "./agents/routes.js";
import { Sessions } from "./agents/sessions.js";
import {
  runAgentTurn,
  TURN_TIMEOUT_MS,
  turnTimeoutError,
  type DriverTurnResult,
  type TurnResult,
} from "./agents/drivers.js";
import { Store, ApiError, NOTE_READ_MAX, required } from "./core/store.js";
import { Calendars, Events, EventTypes } from "./calendar/calendar.js";
import { IcsImporter } from "./calendar/ics.js";
import { Views } from "./calendar/views.js";
import {
  WorkspaceFiles,
  WorkspaceRegistry,
  isActiveFormat,
} from "./workspace/files.js";
import { WorkspaceTransfer } from "./workspace/workspace-transfer.js";
import { History, HistoryError } from "./workspace/history.js";
import { Recovery } from "./workspace/recovery.js";
import { Repositories } from "./repositories/repositories.js";
import { CloneJobs, type CloneJobsOptions } from "./repositories/clone-jobs.js";
import { handleHistoryRoute } from "./workspace/history-routes.js";
import { loadWorkspace, dailyPath } from "./workspace/workspace.js";
import { readLinkSettingsDetail } from "./workspace/links.js";
import {
  RecoveryPolicyError,
  RecoveryPolicyStore,
} from "./workspace/recovery-policy.js";
import { Policy } from "./core/policy.js";
import { WriteGate } from "./core/gate.js";
import {
  Proposals,
  ProposalDecisionError,
  liveApprovalEnabled,
} from "./agents/proposals.js";
import { Ingestion } from "./ingest/service.js";
import { resolveSources, type SourcesConfig } from "./ingest/readers.js";
import { McpConnections } from "./agents/mcp-connections.js";
import { HermesImporter } from "./import/hermes-config.js";
import {
  OpenAiPlanOAuth,
  handoffFromCookieHeader,
} from "./agents/oauth-openai.js";
import {
  authConfig,
  authMiddleware,
  authenticated,
  clearCookie,
  issueCookie,
  requestIsSecure,
  verifyPassword,
} from "./core/auth.js";
import {
  AgentDriver,
  AgentKeyStatus,
  ChatMessage,
  ChatSessionCreateRequest,
  ChatSessionDetail,
  ChatTurnRequest,
  ChatTurnResponse,
  SourceId,
  TrashItem,
  Workspace,
} from "../shared/types.js";
import { SOURCE_IDS, isChatSessionTrashItem } from "../shared/types.js";

/**
 * Driver credential env names, assembled from parts (same idiom as
 * domain/agents/drivers.ts) so tool-side secret redaction cannot mangle the literals.
 * Values are read at request time and only ever reported as set/unset.
 */
const KEY_ENV: Record<AgentDriver, string> = {
  "openai-compatible": ["OPENAI", "API", "KEY"].join("_"),
  "hermes-cloud": ["HERMES", "TOKEN"].join("_"),
  "hermes-local": ["HERMES", "TOKEN"].join("_"),
};

export type AppOptions = {
  workspaceRoot?: string;
  sources?: Partial<SourcesConfig>;
  env?: NodeJS.ProcessEnv;
  /** Absolute private history store; defaults to `<dataRoot>/history`. */
  historyStore?: string;
  /** Test seam only: internal clone transport/executor injection. */
  cloneJobsOptions?: CloneJobsOptions;
  /** Test seam only: injected transport for the agent chat drivers. */
  fetchImpl?: typeof fetch;
  /**
   * Test seam only: deadline for one full chat turn. Defaults to
   * `TURN_TIMEOUT_MS` (120s).
   */
  turnTimeoutMs?: number;
};

function workspaceIdFromPath(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new ApiError(400, "Invalid workspace id");
  }
}

/** General file writes stay JSON-safe for binary by using explicit base64. */
function bodyBytes(body: Record<string, unknown>): Buffer {
  if (typeof body.content !== "string")
    throw new ApiError(400, "content is required");
  if (body.encoding === undefined || body.encoding === "utf8") {
    if (typeof body.content !== "string")
      throw new ApiError(400, "content must be text");
    return Buffer.from(body.content, "utf8");
  }
  if (body.encoding !== "base64")
    throw new ApiError(400, "encoding must be utf8 or base64");
  if (
    body.content.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(body.content)
  )
    throw new ApiError(400, "content is not valid base64");
  return Buffer.from(body.content, "base64");
}

/** Optional positive bounded-read limit from a query string. */
function queryMaxBytes(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (value === "")
    throw new ApiError(400, "maxBytes must be a positive integer");
  if (typeof value !== "string" || !/^\d+$/.test(value))
    throw new ApiError(400, "maxBytes must be a positive integer");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1)
    throw new ApiError(400, "maxBytes must be a positive integer");
  return parsed;
}

/** Safe MIME/disposition for authenticated byte responses. */
function fileResponseHeaders(file: {
  path: string;
  kind: "text" | "binary";
  mediaType: string;
  revision: string;
  size: number;
}) {
  const active = isActiveFormat(file.path, file.mediaType);
  const declared =
    active || file.kind === "binary"
      ? "application/octet-stream"
      : file.mediaType;
  const contentType =
    !active &&
    file.kind === "text" &&
    !declared.toLowerCase().includes("charset")
      ? `${declared}; charset=utf-8`
      : declared;
  const name = basename(file.path);
  const fallback =
    name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_") || "download";
  return {
    "Content-Type": contentType,
    "Content-Disposition": `${active || file.kind === "binary" ? "attachment" : "inline"}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name).replace(/'/g, "%27")}`,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
    "Cache-Control": "no-store",
    "X-Agent-OS-File-Kind": file.kind,
    "X-Agent-OS-File-Revision": file.revision,
    "X-Agent-OS-File-Size": String(file.size),
    "X-Agent-OS-File-Media-Type": file.mediaType,
  };
}

export function createApp(root: string, options: AppOptions = {}) {
  const app = express(),
    store = new Store(root, { workspaceRoot: options.workspaceRoot });
  const env = options.env ?? process.env;
  const historyStore = resolve(
    options.historyStore ?? env.AGENT_OS_HISTORY_DIR ?? join(root, "history"),
  );
  const workspaces = new WorkspaceRegistry(root, {
    protectedPaths: [historyStore],
  });
  const workspaceTransfer = new WorkspaceTransfer(root, workspaces, {
    protectedPaths: [historyStore],
  });
  /**
   * Per-workspace note stores. The canonical workspace keeps the one Store
   * built above; every other registered workspace gets a lazy Store over its
   * own root with its own exclusions. Creating a Store is side-effect free,
   * so nothing is written until a file is actually touched.
   */
  const scopedStores = new Map<string, Store>();
  const recoveryPolicy = new RecoveryPolicyStore(root);
  const workspaceFiles = new WorkspaceFiles(workspaces, {
    policy: recoveryPolicy,
  });
  const history = new History(root, workspaces, {
    storeRoot: historyStore,
    policy: recoveryPolicy,
  });
  const recovery = new Recovery(root, workspaces, workspaceFiles, history, {
    policy: recoveryPolicy,
  });
  const repositories = new Repositories(root, workspaces, { history });
  const cloneJobs = new CloneJobs(
    root,
    workspaces,
    repositories,
    recovery,
    options.cloneJobsOptions,
  );
  const config = authConfig(env);
  const allowedHosts = (env.AGENT_OS_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  const allowedOrigins = (env.AGENT_OS_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  // Generated deadline rows (calendar plan Task 10): the due path and the
  // ordinary update ride the deadlines service upsert; the system calendar
  // and a boot-time reconcile arrive with the store's own readiness.
  const deadlineRows = new Deadlines(store);
  const tasks = new Tasks(store, undefined, deadlineRows);
  // Calendar surface (calendar plan Task 1): the events service shares the
  // calendars service so lookups and write gates answer the same rows.
  const calendars = new Calendars(store, deadlineRows);
  const events = new Events(store, calendars);
  // ICS import (calendar plan Task 6): the read-only snapshot importer rides
  // the same services (and the injected fetch, when a test provides one).
  const icsImporter = new IcsImporter(calendars, events, {
    fetchImpl: options.fetchImpl,
  });
  // Saved views (calendar plan Task 4) share the calendars service so the
  // live reads can prune calendar ids that a deletion has since removed.
  const views = new Views(store, calendars);
  // Event types (calendar plan Task 5) own their store key; the built-ins
  // seed on first list.
  const eventTypes = new EventTypes(store);
  const credentials = new Credentials(store, env.AGENT_OS_SECRET, {
    fetchImpl: options.fetchImpl,
  });
  const routes = new Routes(store, credentials);
  const agents = new Agents(store, { credentials, routes, env });
  const chatSessions = new Sessions(store);
  const mcpConnections = new McpConnections(store, credentials, {
    fetchImpl: options.fetchImpl,
  });
  /** T8: OpenAI plan credential (Sign in with ChatGPT), browser-facing flow. */
  const openaiOAuth = new OpenAiPlanOAuth(store, credentials, {
    env,
    fetchImpl: options.fetchImpl,
  });
  const hermesImport = new HermesImporter(routes, credentials, mcpConnections);
  const ready = (async () => {
    await store.init();
    // Generated deadline rows (calendar plan Task 10): the system Deadlines
    // calendar seeds once here — every calendar list and every due write
    // sees it immediately — and a boot-time reconcile derives the stored
    // fixtures' rows, so a store written before Task 10 lands complete.
    await deadlineRows.reconcileAll();
    // Load-time repair (T3): legacy openai-compatible agents gain a generated
    // route before anything can read or dispatch them.
    await agents.migrateRoutes();
    const workspace = await loadWorkspace(
      root,
      options.workspaceRoot ? { root: options.workspaceRoot } : {},
    );
    // The canonical store was built before the workspace file was read; its
    // sidecars follow the id the workspace actually carries.
    store.workspaceId = workspace.id;
    await workspaces.init(workspace);
    // A vault registered by editing state/workspaces.json — or restored from a
    // backup — never passed through POST /workspaces, so it never received the
    // reviewed default that route seeds. Seed it here, once, for any
    // non-canonical workspace that has never had a policy: otherwise every save
    // in it is blocked and the review route only ever serves the canonical
    // workspace. An existing policy is left alone.
    for (const registered of workspaces.list()) {
      if (registered.id === store.workspaceId) continue;
      const policy = await recoveryPolicy.get(registered.id);
      if (policy.updatedAt === null)
        await recoveryPolicy.seedReviewedDefault(registered.id);
    }
    await repositories.init();
    let historyInitError: string | null = null;
    try {
      await history.init();
    } catch (error) {
      // Unsafe storage locations are fatal configuration errors. A store that
      // is merely unavailable/unwritable/corrupt degrades to history health so
      // ordinary authenticated note/task reads can still start. Protected
      // writes are refused by Recovery while history is unhealthy.
      if (error instanceof HistoryError && error.code === "UNSAFE_STORE")
        throw error;
      historyInitError =
        error instanceof Error ? error.message : "History store unavailable";
    }
    app.locals.historyInitError = historyInitError;
    try {
      await recovery.init();
    } catch (error) {
      app.locals.recoveryInitError =
        error instanceof Error ? error.message : "Recovery journal unavailable";
    }
    await cloneJobs.init();
    store.excludes = workspace.excludes;
    const policy = new Policy(store, workspace.id);
    const gate = new WriteGate(store, policy, recovery, workspace.id);
    const proposals = new Proposals(store, policy, gate, workspace, {
      approvalEnabled: liveApprovalEnabled(env),
    });
    const sources: SourcesConfig = {
      ...resolveSources(env),
      ...options.sources,
    };
    const ingestion = new Ingestion(store, workspace, sources, proposals);
    return { workspace, policy, gate, proposals, ingestion };
  })();
  app.locals.history = history;
  app.locals.workspaces = workspaces;
  app.locals.recovery = recovery;
  app.locals.repositories = repositories;
  app.locals.cloneJobs = cloneJobs;
  app.locals.ready = ready;
  // Readiness failures are surfaced to the awaiting request; this handler only
  // prevents an unhandled rejection when a caller never issues a request.
  void ready.catch(() => {});
  let queue = Promise.resolve();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const origin = req.get("origin");
    // T8: OpenAI's authorize redirect is a top-level cross-site navigation
    // that some browsers tag with an Origin header. The callback does not
    // rely on same-host Origin checking — its CSRF defence is the single-use
    // per-flow state plus the handoff cookie binding — so exactly that one
    // navigation is waived here.
    const oauthCallback =
      req.method === "GET" && req.path === "/oauth/openai/callback";
    if (origin && !oauthCallback) {
      let sameHost = false;
      try {
        sameHost = new URL(origin).host === req.get("host");
      } catch {
        sameHost = false;
      }
      const loopbackDev =
        /^http:\/\/(127\.0\.0\.1|localhost):(5173|3001)$/.test(origin);
      if (!loopbackDev && !sameHost && !allowedOrigins.includes(origin)) {
        res.status(403).json({ error: "Origin not allowed" });
        return;
      }
    }
    next();
  });
  app.use((req, res, next) => {
    const host = req.get("host") ?? "";
    const loopback = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host);
    if (!loopback && !allowedHosts.includes(host)) {
      res
        .status(403)
        .json({ error: "Loopback or an allowed Host is required" });
      return;
    }
    if (
      ["POST", "PUT", "PATCH"].includes(req.method) &&
      !req.is("application/json")
    ) {
      res.status(415).json({ error: "application/json required" });
      return;
    }
    next();
  });
  // The ICS import route (calendar plan Task 6) carries up to a 5 MB feed
  // in its JSON body. JSON escaping can multiply a decoded in-limit string
  // several-fold on the wire (quotes double, \uXXXX escapes reach six
  // bytes per character), so this route's parser accepts the bounded
  // worst-case envelope of a full 5 MB feed; the decoded-byte check in the
  // importer stays the authoritative 5 MB limit. Every other route keeps
  // the 1 MB cap and its oversize refusal untouched.
  app.use("/api/calendars/import", express.json({ limit: "32mb" }));
  app.use(express.json({ limit: "1mb" }));
  // body-parser embeds fragments of the raw bytes in its parse error message
  // ("Unexpected token 'x', ... is not valid JSON"); those bytes must never
  // reach a response. Intercept the typed parse failure with a fixed message,
  // and translate an import-path envelope overflow to the named contract
  // error instead of a generic payload-too-large.
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if ((err as { type?: string } | null)?.type === "entity.parse.failed") {
        res.status(400).json({ error: "Request body is not valid JSON" });
        return;
      }
      if (
        (err as { type?: string } | null)?.type === "entity.too.large" &&
        req.path === "/api/calendars/import"
      ) {
        res.status(413).json({
          error: "The calendar file is larger than 5 MB",
          code: "ics-too-large",
        });
        return;
      }
      next(err);
    },
  );
  // --------------------------------------------------------------------
  // T8 — OpenAI plan credential ("Sign in with ChatGPT"). The two routes
  // live at top level, not under /api: the authorize redirect lands as a
  // browser navigation in which the SameSite=Strict session cookie is
  // absent. Start is session-gated here explicitly; the callback is gated
  // by the single-use flow state plus the Lax handoff cookie issued at
  // start, so no auth bypass exists for the exchange it performs. Redirect
  // URI origin comes from AGENT_OS_PUBLIC_URL / AGENT_OS_ALLOWED_ORIGINS
  // (see domain/agents/oauth-openai.ts runbook) — never from the Host header.
  // --------------------------------------------------------------------
  // One shared credential store per app. Bound work before the store lock,
  // independently of proxy headers, labels and session rotation.
  const startTimes: number[] = [];
  app.post("/oauth/openai/start", (req, res, next) => {
    if (!authenticated(config, req)) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const now = performance.now();
    while (startTimes.length && now - startTimes[0] >= 60_000)
      startTimes.shift();
    if (startTimes.length >= 10) {
      res.setHeader(
        "Retry-After",
        String(Math.ceil((60_000 - (now - startTimes[0])) / 1000)),
      );
      res
        .status(429)
        .json({ error: "Too many connection attempts. Try again shortly." });
      return;
    }
    startTimes.push(now);
    openaiOAuth
      .start(req.body as { label?: unknown })
      .then((started) => {
        res.setHeader("Set-Cookie", started.setCookie);
        res.json({ authorizeUrl: started.authorizeUrl });
      })
      .catch(next);
  });
  app.get("/oauth/openai/callback", (req, res, next) => {
    openaiOAuth
      .callback(
        req.query as Record<string, unknown>,
        handoffFromCookieHeader(req.headers.cookie),
      )
      .then((outcome) => {
        // Retire the handoff binding; the person sees the app's panel with
        // a short result flag — never a token anywhere in the URL.
        res.setHeader("Set-Cookie", openaiOAuth.clearHandoffCookie());
        res.redirect(302, outcome.location);
      })
      .catch((error) => {
        // The person's browser is mid-navigation: an unexpected failure
        // still lands on the app with a short typed flag, never a stack.
        console.error(
          "[oauth-openai] callback failed:",
          error instanceof Error ? error.message : String(error),
        );
        res.redirect(
          302,
          `/?oauthOpenAI=error&code=${encodeURIComponent("oauth-callback-failed")}`,
        );
      });
  });
  app.use("/api", authMiddleware(config));
  app.use("/api", async (req, res, next) => {
    const run = async () => {
      await ready;
      await store.assertStorage();
      if (
        ["POST", "PUT", "PATCH"].includes(req.method) &&
        (!req.body || typeof req.body !== "object" || Array.isArray(req.body))
      )
        throw new ApiError(400, "JSON object required");
      await route(req, res);
    };
    // The health probe is a pure status read: it never touches the store's
    // read-modify-write state, and a chat turn stalled on a provider must not
    // block it, so the probe skips the serialization queue entirely.
    if (req.method === "GET" && req.path === "/health") {
      try {
        await run();
      } catch (e) {
        next(e);
      }
      return;
    }
    let release!: () => void;
    const previous = queue;
    queue = new Promise<void>((r) => {
      release = r;
    });
    await previous;
    try {
      await run();
    } catch (e) {
      next(e);
    } finally {
      release();
    }
  });
  /**
   * The stored transcript for one chat session (oldest first). The
   * `chat_messages` store key is part of the Task 2 storage contract.
   */
  const transcriptFor = async (sessionId: string): Promise<ChatMessage[]> =>
    (await store.json<Record<string, ChatMessage[]>>("chat_messages", {}))[
      sessionId
    ] ?? [];
  async function route(req: express.Request, res: express.Response) {
    if (req.path === "/session" && req.method === "GET") {
      res.json({
        required: config.enabled,
        authenticated: authenticated(config, req),
        user: authenticated(config, req) ? "local operator" : null,
      });
      return;
    }
    if (req.path === "/login" && req.method === "POST") {
      if (!config.enabled) {
        res.json({ required: false, authenticated: true });
        return;
      }
      if (!verifyPassword(config, req.body?.password)) {
        res.status(401).json({ error: "Wrong password" });
        return;
      }
      res.setHeader(
        "Set-Cookie",
        issueCookie(config, { secure: requestIsSecure(req) }),
      );
      res.json({ required: true, authenticated: true });
      return;
    }
    if (req.path === "/logout" && req.method === "POST") {
      res.setHeader(
        "Set-Cookie",
        clearCookie({ secure: requestIsSecure(req) }),
      );
      res.json({ required: config.enabled, authenticated: false });
      return;
    }
    const { workspace, policy, gate, proposals, ingestion } = await ready;
    /**
     * The notes API keeps its single-store default: no workspace name means
     * the canonical store built at startup, exactly as before workspaces
     * existed. A named workspace resolves through the registry and a Store
     * over that workspace's root; an unknown id is a 404, never a silent
     * fallback to the canonical root.
     */
    const notesScope = (
      raw: unknown,
    ): { workspace: Workspace; store: Store } => {
      if (raw === undefined || raw === null || raw === "")
        return { workspace, store };
      if (typeof raw !== "string")
        throw new ApiError(400, "Invalid workspace id");
      const selected = workspaces.get(raw);
      if (selected.id === workspace.id) return { workspace, store };
      let scoped = scopedStores.get(selected.id);
      if (!scoped) {
        scoped = new Store(root, {
          workspaceRoot: selected.root,
          excludes: selected.excludes,
          workspaceId: selected.id,
        });
        scopedStores.set(selected.id, scoped);
      }
      return { workspace: selected, store: scoped };
    };
    const notesWorkspaceParam = (): unknown =>
      req.method === "GET"
        ? req.query.workspace
        : (req.body as Record<string, unknown> | undefined)?.workspace;
    /**
     * A note read that found nothing answers with the rename it recorded
     * (`moved.json`, spec §1/Q17) as ONE 307 to the same route with the new
     * path. Only a missing path redirects (the error is ENOENT; the store's
     * `movedTo` additionally refuses a path that exists again or a target
     * that is gone), and the map is flattened so a→b→c is a single hop.
     */
    const redirectMoved = async (
      scopeStore: Store,
      error: unknown,
    ): Promise<boolean> => {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return false;
      const moved = await scopeStore.movedTo(req.query.path);
      if (moved === null) return false;
      const url = new URL(req.originalUrl, "http://agent-os.local");
      url.searchParams.set("path", moved);
      // A bare 307: `res.redirect` writes a plain-text
      // "Temporary Redirect. Redirecting to …" body, and every API client
      // (including the note loader's `noteBounded`) parses the response as
      // JSON — the redirect must carry the Location header and nothing else.
      res.status(307);
      res.setHeader("Location", url.pathname + url.search);
      res.end();
      return true;
    };
    if (
      await handleHistoryRoute(req, res, {
        history,
        recovery,
      })
    )
      return;
    if (req.path === "/workspace" && req.method === "GET") {
      const scope = notesScope(req.query.workspace);
      res.json({
        ...scope.workspace,
        dailyPath: dailyPath(scope.workspace.dailyPattern),
      });
      return;
    }
    if (req.path === "/workspace/links" && req.method === "GET") {
      const scope = notesScope(req.query.workspace);
      const detail = await readLinkSettingsDetail(scope.workspace.root);
      res.json({
        workspaceId: scope.workspace.id,
        useMarkdownLinks: detail.settings.useMarkdownLinks,
        newLinkFormat: detail.settings.newLinkFormat,
        source: detail.source,
        detail: detail.detail,
      });
      return;
    }
    const workspaceLinks = /^\/workspaces\/([^/]+)\/links$/.exec(req.path);
    if (workspaceLinks && req.method === "GET") {
      const registered = workspaces.get(workspaceIdFromPath(workspaceLinks[1]));
      const detail = await readLinkSettingsDetail(registered.root);
      res.json({
        workspaceId: registered.id,
        useMarkdownLinks: detail.settings.useMarkdownLinks,
        newLinkFormat: detail.settings.newLinkFormat,
        source: detail.source,
        detail: detail.detail,
      });
      return;
    }
    const recoveryPolicyRoute =
      /^\/workspaces\/([^/]+)\/recovery\/policy$/.exec(req.path);
    if (recoveryPolicyRoute) {
      const id = workspaceIdFromPath(recoveryPolicyRoute[1]);
      workspaces.get(id);
      if (req.method === "GET") {
        res.json(await recoveryPolicy.policy(id));
        return;
      }
      if (req.method === "PUT") {
        try {
          await recoveryPolicy.update(
            id,
            req.body?.includes,
            req.body?.acknowledge === true,
          );
        } catch (error) {
          if (error instanceof RecoveryPolicyError)
            throw new ApiError(error.status, error.message);
          throw error;
        }
        res.json(await recoveryPolicy.policy(id));
        return;
      }
    }
    if (req.path === "/workspaces" && req.method === "GET") {
      if (!authenticated(config, req))
        throw new ApiError(401, "Authentication required");
      res.json(workspaces.list());
      return;
    }
    if (req.path === "/workspaces" && req.method === "POST") {
      if (!authenticated(config, req))
        throw new ApiError(401, "Authentication required");
      const registered = await workspaces.register(req.body);
      // Registered workspaces get the reviewed empty-include default so a
      // scoped save is admitted; only the canonical workspace is reachable
      // from the recovery settings UI, so nothing else could review them.
      await recoveryPolicy.seedReviewedDefault(registered.id);
      res.status(201).json(registered);
      return;
    }
    const workspaceImportRoute = /^\/workspaces\/([^/]+)\/import$/.exec(
      req.path,
    );
    if (workspaceImportRoute && req.method === "POST") {
      if (!authenticated(config, req))
        throw new ApiError(401, "Authentication required");
      res
        .status(201)
        .json(
          await workspaceTransfer.importWorkspace(
            workspaceIdFromPath(workspaceImportRoute[1]),
            req.body,
          ),
        );
      return;
    }
    const workspaceExportRoute = /^\/workspaces\/([^/]+)\/export$/.exec(
      req.path,
    );
    if (workspaceExportRoute && req.method === "POST") {
      if (!authenticated(config, req))
        throw new ApiError(401, "Authentication required");
      res.json(
        await workspaceTransfer.exportWorkspace(
          workspaceIdFromPath(workspaceExportRoute[1]),
          req.body,
        ),
      );
      return;
    }
    const repositoriesRoute = /^\/workspaces\/([^/]+)\/repositories$/.exec(
      req.path,
    );
    if (repositoriesRoute) {
      if (!authenticated(config, req))
        throw new ApiError(401, "Authentication required");
      const id = workspaceIdFromPath(repositoriesRoute[1]);
      if (req.method === "GET") {
        res.json(repositories.listRepositories(id));
        return;
      }
      if (req.method === "POST") {
        res
          .status(201)
          .json(await repositories.registerRepository(id, req.body?.path));
        return;
      }
    }
    const clonesRoute = /^\/workspaces\/([^/]+)\/clones$/.exec(req.path);
    if (clonesRoute && req.method === "POST") {
      if (!authenticated(config, req))
        throw new ApiError(401, "Authentication required");
      res.status(202).json(
        await cloneJobs.startClone({
          workspaceId: workspaceIdFromPath(clonesRoute[1]),
          path: req.body?.path,
          url: req.body?.url,
        }),
      );
      return;
    }
    const cloneRoute = /^\/clones\/([^/]+)$/.exec(req.path);
    if (cloneRoute && req.method === "GET") {
      if (!authenticated(config, req))
        throw new ApiError(401, "Authentication required");
      res.json(await cloneJobs.cloneJob(decodeURIComponent(cloneRoute[1])));
      return;
    }
    const cloneActionRoute = /^\/clones\/([^/]+)\/(cancel|retry)$/.exec(
      req.path,
    );
    if (cloneActionRoute && req.method === "POST") {
      if (!authenticated(config, req))
        throw new ApiError(401, "Authentication required");
      const cloneId = decodeURIComponent(cloneActionRoute[1]);
      res.json(
        cloneActionRoute[2] === "cancel"
          ? await cloneJobs.cancelClone(cloneId)
          : await cloneJobs.retryClone(cloneId),
      );
      return;
    }
    const workspaceFilesPageRoute = /^\/workspaces\/([^/]+)\/files\/page$/.exec(
      req.path,
    );
    if (workspaceFilesPageRoute && req.method === "GET") {
      const cursor = req.query.cursor;
      if (cursor !== undefined && typeof cursor !== "string")
        throw new ApiError(400, "Invalid listing cursor");
      const rawLimit = req.query.limit;
      if (rawLimit !== undefined && typeof rawLimit !== "string")
        throw new ApiError(400, "Invalid page limit");
      const limit =
        rawLimit === undefined || rawLimit === ""
          ? undefined
          : /^\d+$/.test(rawLimit)
            ? Number(rawLimit)
            : NaN;
      if (limit !== undefined && !Number.isSafeInteger(limit))
        throw new ApiError(400, "Invalid page limit");
      res.json(
        await workspaceFiles.page(
          workspaceIdFromPath(workspaceFilesPageRoute[1]),
          { cursor, limit },
        ),
      );
      return;
    }
    const workspaceFilesRoute = /^\/workspaces\/([^/]+)\/files$/.exec(req.path);
    if (workspaceFilesRoute && req.method === "GET") {
      res.json(
        await workspaceFiles.list(workspaceIdFromPath(workspaceFilesRoute[1])),
      );
      return;
    }
    if (workspaceFilesRoute && req.method === "POST") {
      const id = workspaceIdFromPath(workspaceFilesRoute[1]);
      const body = req.body as Record<string, unknown>;
      if (typeof body.path !== "string")
        throw new ApiError(400, "path is required");
      const file = await recovery.createFile(id, body.path, bodyBytes(body));
      res.status(201).json(file);
      return;
    }
    const workspaceFileMeta = /^\/workspaces\/([^/]+)\/file\/meta$/.exec(
      req.path,
    );
    if (workspaceFileMeta && req.method === "GET") {
      res.json(
        await workspaceFiles.metadata(
          workspaceIdFromPath(workspaceFileMeta[1]),
          req.query.path,
        ),
      );
      return;
    }
    const workspaceFileRoute = /^\/workspaces\/([^/]+)\/file$/.exec(req.path);
    if (workspaceFileRoute && req.method === "GET") {
      const maxBytes = queryMaxBytes(req.query.maxBytes);
      const { file, bytes, readLimit } = await workspaceFiles.read(
        workspaceIdFromPath(workspaceFileRoute[1]),
        req.query.path,
        { maxBytes },
      );
      for (const [name, value] of Object.entries(fileResponseHeaders(file)))
        res.setHeader(name, value);
      res.setHeader("X-Agent-OS-Read-Limit", String(readLimit));
      res.status(200).send(bytes);
      return;
    }
    if (workspaceFileRoute && req.method === "PUT") {
      const id = workspaceIdFromPath(workspaceFileRoute[1]);
      const body = req.body as Record<string, unknown>;
      if (typeof body.path !== "string")
        throw new ApiError(400, "path is required");
      if (typeof body.revision !== "string")
        throw new ApiError(400, "revision is required");
      const file = await recovery.writeFile(
        id,
        body.path,
        bodyBytes(body),
        body.revision,
      );
      res.json(file);
      return;
    }
    if (req.path === "/search/notes" && req.method === "GET") {
      const rawLimit = req.query.limit;
      if (rawLimit !== undefined && typeof rawLimit !== "string")
        throw new ApiError(400, "Invalid search limit");
      const limit =
        rawLimit === undefined || rawLimit === ""
          ? undefined
          : /^\d+$/.test(rawLimit)
            ? Number(rawLimit)
            : NaN;
      if (limit !== undefined && !Number.isSafeInteger(limit))
        throw new ApiError(400, "Invalid search limit");
      const scope = notesScope(req.query.workspace);
      res.json(
        await scope.store.searchResult(String(req.query.q ?? ""), { limit }),
      );
      return;
    }
    if (req.path === "/search" && req.method === "GET") {
      const scope = notesScope(req.query.workspace);
      res.json(await scope.store.search(String(req.query.q ?? "")));
      return;
    }
    if (req.path === "/daily" && req.method === "POST") {
      const scope = notesScope(notesWorkspaceParam());
      res
        .status(201)
        .json(
          await recovery.mutate(
            scope.workspace.id,
            { cause: "daily:create", actor: "user" },
            () => scope.store.daily(scope.workspace.dailyPattern),
          ),
        );
      return;
    }
    if (req.path === "/sources" && req.method === "GET") {
      res.json(await ingestion.status());
      return;
    }
    if (req.path === "/sync" && req.method === "POST") {
      const requested = req.body.source as SourceId | "all" | undefined;
      if (requested === "all" || requested === undefined) {
        const results = [];
        for (const source of SOURCE_IDS)
          results.push(await ingestion.sync(source));
        res.json(results);
        return;
      }
      if (!SOURCE_IDS.includes(requested))
        throw new ApiError(400, "Unknown source");
      res.json([await ingestion.sync(requested)]);
      return;
    }
    if (req.path === "/sessions" && req.method === "GET") {
      const source = req.query.source as SourceId | undefined;
      if (source && !SOURCE_IDS.includes(source))
        throw new ApiError(400, "Unknown source");
      res.json(await ingestion.sessions(source));
      return;
    }
    const sessionRoute = /^\/sessions\/(.+)$/.exec(req.path);
    if (sessionRoute && req.method === "GET") {
      res.json(await ingestion.session(decodeURIComponent(sessionRoute[1])));
      return;
    }
    if (req.path === "/proposals" && req.method === "GET") {
      const status = req.query.status as string | undefined;
      res.json(
        await proposals.list(
          status === "pending" ||
            status === "applied" ||
            status === "rejected" ||
            status === "conflict"
            ? status
            : undefined,
        ),
      );
      return;
    }
    const proposalRoute =
      /^\/proposals\/([^/]+)\/(apply|review|approve|reject|rebase)$/.exec(
        req.path,
      );
    if (proposalRoute && req.method === "POST") {
      const [, id, action] = proposalRoute;
      try {
        if (action === "reject") {
          res.json(await proposals.reject(id));
          return;
        }
        if (action === "rebase") {
          res.json(await proposals.rebase(id));
          return;
        }
        if (action === "review") {
          res.json(await proposals.review(id));
          return;
        }
        if (action === "approve") {
          res.json(await proposals.approve(id, req.body.reviewToken));
          return;
        }
        const result = await proposals.apply(id);
        if (result.outcome === "applied") {
          res.json(result);
          return;
        }
        res.status(result.outcome === "denied" ? 403 : 409).json({
          error: result.detail,
          code: result.outcome,
          proposal: result.proposal,
        });
        return;
      } catch (error) {
        if (error instanceof ProposalDecisionError) {
          res.status(error.status).json({
            error: error.message,
            code: error.code,
            ...(error.proposal ? { proposal: error.proposal } : {}),
          });
          return;
        }
        throw error;
      }
    }
    if (req.path === "/agent-policy" && req.method === "GET") {
      res.json(await policy.agentPolicy());
      return;
    }
    if (req.path === "/agent-policy" && req.method === "PUT") {
      res.json(await policy.setDefaultTier(req.body));
      return;
    }
    if (req.path === "/agent-policy/rules" && req.method === "POST") {
      res.status(201).json(await policy.createTierRule(req.body));
      return;
    }
    const tierRuleRoute = /^\/agent-policy\/rules\/([^/]+)\/revoke$/.exec(
      req.path,
    );
    if (tierRuleRoute && req.method === "POST") {
      res.json(await policy.revokeTierRule(tierRuleRoute[1]));
      return;
    }
    if (req.path === "/grants" && req.method === "GET") {
      res.json(await policy.list());
      return;
    }
    if (req.path === "/grants" && req.method === "POST") {
      res.status(201).json(await policy.create(req.body));
      return;
    }
    const grantRoute = /^\/grants\/([^/]+)\/revoke$/.exec(req.path);
    if (grantRoute && req.method === "POST") {
      res.json(await policy.revoke(grantRoute[1]));
      return;
    }
    if (req.path === "/audit" && req.method === "GET") {
      res.json(await policy.auditLog(Number(req.query.limit) || 100));
      return;
    }
    if (req.path === "/permissions" && req.method === "GET") {
      res.json(
        await policy.inspect({
          principal: req.query.principal,
          path: req.query.path,
          verb: req.query.verb,
          sessionId: req.query.sessionId,
          taskId: req.query.taskId,
        }),
      );
      return;
    }
    if (req.path === "/tasks" && req.method === "GET") {
      res.json(await tasks.list());
      return;
    }
    if (req.path === "/tasks" && req.method === "POST") {
      res.status(201).json(await tasks.create(req.body));
      return;
    }
    const taskRoute = /^\/tasks\/([^/]+)(\/simulate)?$/.exec(req.path);
    if (taskRoute && req.method === "PATCH" && !taskRoute[2]) {
      res.json(await tasks.update(taskRoute[1], req.body));
      return;
    }
    if (taskRoute && req.method === "POST" && taskRoute[2]) {
      res.json(await tasks.simulate(taskRoute[1], req.body.revision));
      return;
    }
    const taskDueRoute = /^\/tasks\/([^/]+)\/due$/.exec(req.path);
    if (taskDueRoute && req.method === "POST") {
      // The one write path for a due date; the generated deadline row rides
      // this route later in the calendar plan.
      const body = req.body as Record<string, unknown>;
      res.json(
        await tasks.setDue(
          taskDueRoute[1],
          body.dueAt,
          body.dueAllDay,
          body.revision,
        ),
      );
      return;
    }
    if (req.path === "/calendars" && req.method === "GET") {
      res.json(await calendars.list());
      return;
    }
    if (req.path === "/calendars" && req.method === "POST") {
      res.status(201).json(await calendars.create(req.body));
      return;
    }
    // ICS import (calendar plan Task 6): an uploaded file or a fetched feed
    // becomes a read-only snapshot calendar; the upsert answers 200 whether
    // it created the calendar or refreshed an existing one.
    if (req.path === "/calendars/import" && req.method === "POST") {
      res.json(await icsImporter.import(req.body as Record<string, unknown>));
      return;
    }
    const calendarRoute = /^\/calendars\/([^/]+)$/.exec(req.path);
    if (calendarRoute && req.method === "PATCH") {
      res.json(await calendars.update(calendarRoute[1], req.body));
      return;
    }
    if (calendarRoute && req.method === "DELETE") {
      // DELETE revisions ride the JSON body; there is no supported query
      // fallback (review fix 8).
      const body = req.body as Record<string, unknown> | undefined;
      res.json(await calendars.remove(calendarRoute[1], body?.revision));
      return;
    }
    // Event types (calendar plan Task 5): the built-ins seed on first read;
    // delete is gated by the row's revision token, refuses built-in rows and
    // refuses rows any event still uses.
    if (req.path === "/event-types" && req.method === "GET") {
      res.json(await eventTypes.list());
      return;
    }
    if (req.path === "/event-types" && req.method === "POST") {
      res.status(201).json(await eventTypes.create(req.body));
      return;
    }
    const eventTypeRoute = /^\/event-types\/([^/]+)$/.exec(req.path);
    if (eventTypeRoute && req.method === "DELETE") {
      // DELETE revisions ride the JSON body only, exactly like the calendar
      // and event deletes (review fix 8): express query values are strings
      // and can never match the numeric revision.
      const body = req.body as Record<string, unknown> | undefined;
      res.json(
        await eventTypes.remove(
          decodeURIComponent(eventTypeRoute[1]),
          body?.revision,
        ),
      );
      return;
    }
    if (req.path === "/events" && req.method === "GET") {
      res.json(await events.list(req.query as Record<string, unknown>));
      return;
    }
    if (req.path === "/events" && req.method === "POST") {
      res.status(201).json(await events.create(req.body));
      return;
    }
    const eventRoute = /^\/events\/([^/]+)$/.exec(req.path);
    if (eventRoute && req.method === "GET") {
      res.json(await events.get(eventRoute[1]));
      return;
    }
    // Series edits (calendar plan Task 8): "this event" excepts one
    // occurrence, "this and future" splits the series. Both require the
    // master's revision and share the ordinary write gates.
    const eventExceptionRoute = /^\/events\/([^/]+)\/exception$/.exec(req.path);
    if (eventExceptionRoute && req.method === "POST") {
      res
        .status(201)
        .json(await events.createException(eventExceptionRoute[1], req.body));
      return;
    }
    const eventSplitRoute = /^\/events\/([^/]+)\/split$/.exec(req.path);
    if (eventSplitRoute && req.method === "POST") {
      res.json(await events.splitEvent(eventSplitRoute[1], req.body));
      return;
    }
    if (eventRoute && req.method === "PATCH") {
      res.json(await events.update(eventRoute[1], req.body));
      return;
    }
    if (eventRoute && req.method === "DELETE") {
      // DELETE revisions ride the JSON body only: express query values are
      // strings and can never match the numeric revision, so the old
      // ?revision= fallback always answered 409 (review fix 8).
      const body = req.body as Record<string, unknown> | undefined;
      res.json(await events.remove(eventRoute[1], body?.revision));
      return;
    }
    // Saved views (calendar plan Task 4): the version number is the gate
    // field — PATCH/DELETE carry it, stale values answer 409.
    if (req.path === "/views" && req.method === "GET") {
      res.json(await views.list());
      return;
    }
    if (req.path === "/views" && req.method === "POST") {
      res.status(201).json(await views.create(req.body));
      return;
    }
    const viewVersionsRoute = /^\/views\/([^/]+)\/versions$/.exec(req.path);
    if (viewVersionsRoute && req.method === "GET") {
      res.json(await views.versions(viewVersionsRoute[1]));
      return;
    }
    const viewRoute = /^\/views\/([^/]+)$/.exec(req.path);
    if (viewRoute && req.method === "PATCH") {
      res.json(await views.update(viewRoute[1], req.body));
      return;
    }
    if (viewRoute && req.method === "DELETE") {
      // Like the calendar/event deletes, the gate rides the JSON body only.
      const body = req.body as Record<string, unknown> | undefined;
      res.json(await views.remove(viewRoute[1], body?.version));
      return;
    }
    if (req.path === "/credentials" && req.method === "GET") {
      // Secrets surface as set/unset plus a last-four marker; never the value.
      res.json(await credentials.list());
      return;
    }
    if (req.path === "/credentials" && req.method === "POST") {
      res.status(201).json(await credentials.create(req.body));
      return;
    }
    const credentialRoute = /^\/credentials\/([^/]+)$/.exec(req.path);
    if (credentialRoute && req.method === "PATCH") {
      res.json(await credentials.update(credentialRoute[1], req.body));
      return;
    }
    const credentialModelsRoute = /^\/credentials\/([^/]+)\/models$/.exec(
      req.path,
    );
    if (credentialModelsRoute && req.method === "GET") {
      // The cached /v1/models for the picker; providers without a offering
      // report supportsListing: false and the picker stays free-text.
      res.json(await credentials.models(credentialModelsRoute[1]));
      return;
    }
    if (credentialModelsRoute && req.method === "POST") {
      // Re-fetch on demand; a failed listing is cached as an error entry and
      // never fails anything else.
      res.json(await credentials.refreshModels(credentialModelsRoute[1]));
      return;
    }
    if (credentialRoute && req.method === "DELETE") {
      // The referenced check runs inside the shared store-root lock, so a
      // concurrent route creation can never reference a credential that this
      // call deletes (review finding 2).
      await credentials.remove(credentialRoute[1], () =>
        routes.byCredential(credentialRoute[1]),
      );
      res.json({ id: credentialRoute[1] });
      return;
    }
    if (req.path === "/routes" && req.method === "GET") {
      res.json(await routes.list());
      return;
    }
    if (req.path === "/connections" && req.method === "GET") {
      // Rows only: the token rides the credential store via secretRef.
      res.json(await mcpConnections.list());
      return;
    }
    if (req.path === "/connections" && req.method === "POST") {
      res.status(201).json(await mcpConnections.create(req.body as never));
      return;
    }
    const connectionRoute = /^\/connections\/([^/]+)$/.exec(req.path);
    if (connectionRoute && req.method === "PATCH") {
      res.json(
        await mcpConnections.update(connectionRoute[1], req.body as never),
      );
      return;
    }
    if (connectionRoute && req.method === "DELETE") {
      await mcpConnections.remove(connectionRoute[1]);
      res.json({ id: connectionRoute[1] });
      return;
    }
    const connectionProbe = /^\/connections\/([^/]+)\/probe$/.exec(req.path);
    if (connectionProbe && req.method === "POST") {
      // initialize + tools/list now. Bounded and never fatal: the row
      // records the typed outcome; an unreachable server cannot 500 here.
      res.json(await mcpConnections.probe(connectionProbe[1]));
      return;
    }
    if (req.path === "/import/hermes/preview" && req.method === "POST") {
      // A preview document only: nothing is written by this endpoint.
      res.json(await hermesImport.preview(req.body?.config));
      return;
    }
    if (req.path === "/import/hermes/apply" && req.method === "POST") {
      res.json(await hermesImport.apply(req.body as never));
      return;
    }
    if (req.path === "/routes" && req.method === "POST") {
      res.status(201).json(await routes.create(req.body));
      return;
    }
    const routeRoute = /^\/routes\/([^/]+)$/.exec(req.path);
    if (routeRoute && req.method === "PATCH") {
      res.json(await routes.update(routeRoute[1], req.body));
      return;
    }
    if (routeRoute && req.method === "DELETE") {
      await routes.remove(routeRoute[1]);
      res.json({ id: routeRoute[1] });
      return;
    }
    if (req.path === "/agents/keys" && req.method === "GET") {
      // Secrets surface as set/unset booleans only; values are never returned.
      const statuses: AgentKeyStatus[] = (
        ["openai-compatible", "hermes-cloud", "hermes-local"] as const
      ).map((driver) => ({
        driver,
        env: KEY_ENV[driver],
        set: Boolean(process.env[KEY_ENV[driver]]),
      }));
      res.json(statuses);
      return;
    }
    if (req.path === "/agents" && req.method === "GET") {
      res.json(await agents.list());
      return;
    }
    if (req.path === "/agents" && req.method === "POST") {
      res.status(201).json(await agents.create(req.body));
      return;
    }
    const agentRoute = /^\/agents\/([^/]+)$/.exec(req.path);
    if (agentRoute && req.method === "PATCH") {
      res.json(await agents.update(agentRoute[1], req.body));
      return;
    }
    if (agentRoute && req.method === "DELETE") {
      const id = agentRoute[1];
      if (!(await agents.get(id))) throw new ApiError(404, "Agent not found");
      const bound = (await chatSessions.list()).filter(
        (session) => session.agentId === id,
      );
      if (bound.length > 0 && req.query.force !== "1")
        throw new ApiError(
          409,
          "Agent still has chat sessions",
          "agent-in-use",
        );
      // ?force=1 trashes the agent's sessions first (trash-handling stays
      // inside Sessions.remove); the agent is removed only after them.
      for (const session of bound) await chatSessions.remove(session.id);
      await agents.remove(id);
      res.json({ id });
      return;
    }
    if (req.path === "/chat/sessions" && req.method === "GET") {
      res.json(await chatSessions.list());
      return;
    }
    if (req.path === "/chat/sessions" && req.method === "POST") {
      const body = req.body as ChatSessionCreateRequest;
      const agentId = required(body.agentId, "agentId");
      const agent = await agents.get(agentId);
      if (!agent) throw new ApiError(404, "Agent not found");
      res.status(201).json(await chatSessions.create(agent));
      return;
    }
    const chatSessionRoute = /^\/chat\/sessions\/([^/]+)$/.exec(req.path);
    if (chatSessionRoute && req.method === "GET") {
      const session = await chatSessions.get(chatSessionRoute[1]);
      if (!session) throw new ApiError(404, "Session not found");
      const detail: ChatSessionDetail = {
        session,
        messages: await transcriptFor(session.id),
      };
      res.json(detail);
      return;
    }
    if (chatSessionRoute && req.method === "PATCH") {
      res.json(await chatSessions.rename(chatSessionRoute[1], req.body?.title));
      return;
    }
    if (chatSessionRoute && req.method === "DELETE") {
      await chatSessions.remove(chatSessionRoute[1]);
      res.json({ id: chatSessionRoute[1] });
      return;
    }
    const chatTurnRoute = /^\/chat\/sessions\/([^/]+)\/turns$/.exec(req.path);
    if (chatTurnRoute && req.method === "POST") {
      const body = req.body as ChatTurnRequest;
      const clientTurnId = required(body.clientTurnId, "clientTurnId");
      const text = required(body.message, "message");
      const session = await chatSessions.get(chatTurnRoute[1]);
      if (!session) throw new ApiError(404, "Session not found");
      const agent = await agents.get(session.agentId);
      if (!agent) throw new ApiError(404, "Agent not found");
      // Review Focus 1: a session is driver-bound. Drift is checked before
      // dedupe, so even a retried turn never replays across a driver change.
      if (agent.driver !== session.driver)
        throw new ApiError(
          409,
          "Agent driver changed since the session started",
          "driver-drift",
        );
      const history = await transcriptFor(session.id);
      const priorUser = history.find(
        (m) => m.role === "user" && m.clientTurnId === clientTurnId,
      );
      const priorAssistant = history.find(
        (m) => m.role === "assistant" && m.clientTurnId === clientTurnId,
      );
      // Review Focus 5: a completed turn (intent + reply) replays its stored
      // pair without running the driver again.
      if (priorUser && priorAssistant) {
        const replay: ChatTurnResponse = {
          messages: [priorUser, priorAssistant],
        };
        res.json(replay);
        return;
      }
      // Intent-only turn: the user message was persisted before dispatch but
      // no reply landed. The turn is in flight or its upstream outcome is
      // unknown — the first send may or may not have committed upstream, so
      // this turn is NEVER dispatched again: not by a plain duplicate and not
      // by `resume: true` (a re-dispatch could double-send the same message
      // into the upstream thread). The existing outcome-unknown contract
      // reports the stored intent; recovery is a new session.
      if (priorUser)
        throw new ApiError(
          409,
          "This turn is in flight or its outcome is unknown. Retry to resume the same turn.",
          "turn-outcome-unknown",
        );
      // Turn intent persists BEFORE dispatch: after an uncertain upstream
      // outcome the dedupe above recognizes the in-flight turn instead of
      // re-dispatching it. `history` predates this append, so the replayed
      // context never contains the turn being dispatched.
      const [intent] = await chatSessions.appendMessages(session.id, [
        {
          role: "user",
          content: text,
          model: null,
          toolEvents: [],
          clientTurnId,
        },
      ]);
      const hermes =
        session.driver === "hermes-cloud" || session.driver === "hermes-local";
      // One bounded deadline covers the whole turn (driver dispatch, tool
      // loop, every upstream wait). The signal is threaded into both drivers'
      // fetch calls and the tool loop; the race guarantees the turn fails at
      // the deadline even if a transport refuses to settle.
      const controller = new AbortController();
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(turnTimeoutError());
        }, options.turnTimeoutMs ?? TURN_TIMEOUT_MS);
      });
      const turn = runAgentTurn(
        agent,
        {
          agent,
          history,
          userMessage: intent.content,
          signal: controller.signal,
          ...(hermes ? { providerThreadId: session.providerThreadId } : {}),
        },
        {
          fetchImpl: options.fetchImpl,
          toolCtx: {
            workspaceRoot: workspace.root,
            excludes: workspace.excludes,
            principal: `agent:${agent.driver}:${agent.id}`,
            sessionId: session.id,
            gate: policy,
            tiers: policy,
            writer: gate,
            proposals,
            // The calendar read tools (Task 11 fix round 1) run on the same
            // `Events` service the HTTP routes serve: production chat
            // executes them instead of falling into the named 503, and the
            // read half of the type keeps every write method unreachable.
            calendar: events,
          },
        },
        {
          resolveRoute: (id) => routes.get(id),
          resolveCredential: (id) => credentials.get(id),
          secret: (id) => credentials.secret(id),
          touch: (id) => credentials.touch(id),
          // T8: an oauth credential's bearer is the live plan access token
          // (refresh + rotation behind the single-flight), not its bundle.
          accessToken: (credential) =>
            openaiOAuth.accessTokenFor(credential.id),
        },
      );
      // When the deadline wins the race the abandoned turn must not raise an
      // unhandled rejection once it finally settles.
      turn.catch(() => {});
      let result: TurnResult;
      try {
        result = await Promise.race([turn, timeout]);
      } catch (error) {
        // A lost provider thread is cleared here, never in the driver: the
        // stored providerThreadId is invalid from now on, and the next turn
        // starts a fresh upstream session. No silent resend and no fake
        // reconstruction of the lost context.
        if (error instanceof ApiError && error.code === "provider-context-lost")
          await chatSessions.setProviderThread(session.id, null);
        throw error;
      } finally {
        clearTimeout(timer);
      }
      // Hermes owns the upstream thread; persist its id for the next turn.
      if (hermes && typeof result.providerThreadId === "string")
        await chatSessions.setProviderThread(
          session.id,
          result.providerThreadId,
        );
      // The user intent is already stored; only the reply is appended. A
      // dispatch that never reached this point leaves the intent-only turn
      // that the dedupe above reports as outcome-unknown. Route-dispatched
      // turns name the answering route (legacy/hermes dispatch names null).
      const [assistantMsg] = await chatSessions.appendMessages(session.id, [
        {
          role: "assistant",
          content: result.reply,
          model: result.model,
          route: result.routeName ?? null,
          fallbackFrom: result.fallbackFromRouteName ?? null,
          toolEvents: result.toolEvents,
          clientTurnId,
        },
      ]);
      const response: ChatTurnResponse = { messages: [intent, assistantMsg] };
      res.json(response);
      return;
    }
    if (req.path === "/health" && req.method === "GET") {
      res.json({
        status: "ok",
        mode: "local-only",
        hermes: "disconnected",
        auth: config.enabled ? "password" : "off",
      });
      return;
    }
    if (req.path === "/folders" && req.method === "POST") {
      const scope = notesScope(notesWorkspaceParam());
      res
        .status(201)
        .json(
          await recovery.mutate(
            scope.workspace.id,
            { cause: "folder:create", actor: "user" },
            () => scope.store.folder(req.body.path),
          ),
        );
      return;
    }
    if (req.path === "/rename" && req.method === "POST") {
      const scope = notesScope(notesWorkspaceParam());
      res.json(
        await recovery.mutate(
          scope.workspace.id,
          { cause: "file:rename", actor: "user" },
          () =>
            scope.store.rename(req.body.path, req.body.to, req.body.revision),
        ),
      );
      return;
    }
    if (req.path === "/trash" && req.method === "GET") {
      // Trash records are scoped: a record belongs to the workspace whose
      // store trashed it, and records written before scoping are canonical.
      const scope = notesScope(notesWorkspaceParam());
      const items = await store.json<TrashItem[]>("trash", []);
      res.json(
        items.filter(
          (item) => (item.workspaceId ?? workspace.id) === scope.workspace.id,
        ),
      );
      return;
    }
    if (req.path === "/trash" && req.method === "POST") {
      const scope = notesScope(notesWorkspaceParam());
      res
        .status(201)
        .json(
          await recovery.mutate(
            scope.workspace.id,
            { cause: "file:trash", actor: "user" },
            () =>
              scope.store.trash(
                req.body.path,
                req.body.revision,
                scope.workspace.id,
              ),
          ),
        );
      return;
    }
    if (req.path === "/restore" && req.method === "POST") {
      const scope = notesScope(notesWorkspaceParam());
      // Trash records are routed by kind: chat-session records restore into
      // the sessions/messages stores (never as notes), everything else is a
      // file restore through the recovery journal.
      const trashItems = await store.json<TrashItem[]>("trash", []);
      const target = trashItems.find((i) => i.id === req.body.id);
      if (target && isChatSessionTrashItem(target)) {
        if (scope.workspace.id !== workspace.id)
          throw new ApiError(409, "Trash item belongs to another workspace");
        if (req.body.to !== undefined && req.body.to !== null)
          throw new ApiError(
            400,
            "A chat session restores into the chat store; a file target is not accepted",
          );
        res.json(await chatSessions.restoreFromTrash(target.id));
        return;
      }
      res.json(
        await recovery.mutate(
          scope.workspace.id,
          { cause: "file:restore", actor: "user" },
          () =>
            scope.store.restore(req.body.id, req.body.to, {
              workspaceId: scope.workspace.id,
              canonicalId: workspace.id,
            }),
        ),
      );
      return;
    }
    if (req.path === "/files" && req.method === "GET") {
      const scope = notesScope(req.query.workspace);
      res.json(await scope.store.list());
      return;
    }
    if (req.path === "/files" && req.method === "POST") {
      const scope = notesScope(notesWorkspaceParam());
      res.status(201).json(
        await recovery.mutate(
          scope.workspace.id,
          { cause: "file:create", actor: "user" },
          () =>
            scope.store.create(req.body.path, req.body.content, undefined, {
              type: req.body.type,
            }),
        ),
      );
      return;
    }
    if (req.path === "/note/aliases" && req.method === "GET") {
      const scope = notesScope(req.query.workspace);
      res.json(await scope.store.noteAliases());
      return;
    }
    // Pinned properties are UI state in the sidecar (spec §5.5, Q2): the note
    // file is never read or written by these two routes.
    if (req.path === "/note/pinned" && req.method === "GET") {
      const scope = notesScope(req.query.workspace);
      res.json(await scope.store.pinned(req.query.path));
      return;
    }
    if (req.path === "/note/pinned" && req.method === "PUT") {
      const scope = notesScope(notesWorkspaceParam());
      res.json(await scope.store.setPinned(req.body.path, req.body.keys));
      return;
    }
    if (req.path === "/note/meta" && req.method === "GET") {
      const scope = notesScope(req.query.workspace);
      try {
        res.json(await scope.store.metadata(req.query.path));
      } catch (error) {
        if (!(await redirectMoved(scope.store, error))) throw error;
      }
      return;
    }
    if (req.path === "/backlinks" && req.method === "GET") {
      const scope = notesScope(req.query.workspace);
      const path = scope.store.validate(req.query.path);
      const detail = await readLinkSettingsDetail(scope.workspace.root);
      // Answered by the workspace's note index: cached file content and cached
      // mention scans, assembled by the same pure `buildBacklinkIndex`. The
      // index walk applies the note tree's own exclusions, and unreadable
      // notes keep their path in the namespace (so a duplicate basename still
      // makes a bare target ambiguous) with no content.
      const index = await scope.store.backlinkIndex(detail.settings);
      res.json(index.get(path) ?? { linked: [], unlinked: [] });
      return;
    }
    if (req.path === "/file" && req.method === "GET") {
      const scope = notesScope(req.query.workspace);
      const maxBytes = queryMaxBytes(req.query.maxBytes);
      try {
        res.json(
          await scope.store.read(req.query.path, {
            maxBytes: maxBytes ?? NOTE_READ_MAX,
          }),
        );
      } catch (error) {
        if (!(await redirectMoved(scope.store, error))) throw error;
      }
      return;
    }
    if (req.path === "/file" && req.method === "PUT") {
      const scope = notesScope(notesWorkspaceParam());
      res.json(
        await recovery.mutate(
          scope.workspace.id,
          { cause: "file:save", actor: "user" },
          () =>
            scope.store.update(
              req.body.path,
              req.body.revision,
              req.body.content,
            ),
          // An autosave is a save point, not a new state: the latest snapshot
          // already holds the bytes before this write, so the pair collapses
          // into one checkpoint per save.
          { coalescePre: true },
        ),
      );
      return;
    }
    res.status(404).json({ error: "Not found" });
  }
  // Production build: one origin serves the API and the compiled UI. The
  // dashboard route owns TLS and host routing; this app never binds 9119.
  const dist = resolve(process.cwd(), "dist");
  if (existsSync(join(dist, "index.html"))) {
    app.use(express.static(dist));
    app.use((req, res, next) => {
      if (req.method === "GET" && !req.path.startsWith("/api"))
        return res.sendFile(join(dist, "index.html"));
      next();
    });
  }
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const e = err as NodeJS.ErrnoException;
      const status =
        (err as { status?: number }).status === 413
          ? 413
          : err instanceof RecoveryPolicyError
            ? err.status
            : err instanceof ApiError
              ? err.status
              : e.code === "ENOENT"
                ? 404
                : e.code === "EEXIST"
                  ? 409
                  : err instanceof SyntaxError
                    ? 400
                    : 500;
      res.status(status).json({
        error: status === 500 ? "Storage operation failed" : e.message,
        ...(err instanceof ApiError && err.code ? { code: err.code } : {}),
        ...(err instanceof ApiError && err.details ? err.details : {}),
      });
    },
  );
  return app;
}
