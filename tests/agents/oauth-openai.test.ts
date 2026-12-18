import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import { Store } from "../../domain/core/store.js";
import { Credentials } from "../../domain/agents/credentials.js";
import {
  FLOW_TTL_MS,
  OPENAI_AUTHORIZE_URL,
  OPENAI_TOKEN_URL,
  OpenAiPlanOAuth,
  REFRESH_MARGIN_MS,
} from "../../domain/agents/oauth-openai.js";

/**
 * T8 — OpenAI plan credential ("Sign in with ChatGPT"). Everything reaches
 * the app through its own routes over real HTTP on a loopback port; every
 * provider/token-endpoint call is scripted on the injected fetch — no real
 * network. The token literals below are test fixtures, and no test passes
 * until they are absent from responses, URLs and the on-disk state.
 */

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const MASTER = "oauth-test-master-secret";
const PUBLIC_ORIGIN = "http://app.example";
const LABEL = "Work ChatGPT";
/** Test-fixture tokens; the sweep asserts they never leak to disk or HTTP. */
const ACCESS_A = "ACCESS-TEST-A";
const REFRESH_A = "REFRESH-TEST-A";
const ACCESS_ROT = "ACCESS-TEST-A-ROT";
const REFRESH_ROT = "REFRESH-TEST-A-ROT";
const ISSUED_1 = "app-issued-1";
const ISSUED_2 = "app-issued-2";
const HANDOFF_NAME = "agent_os_oauth_flow";

let root: string;
let server: Server | null = null;
let base = "";

type Recorded = { url: string; init: RequestInit };
let calls: Recorded[] = [];

type Scripted = { status?: number; body: unknown };
/** Replies consumed in order; the last one repeats once exhausted. */
let replies: Scripted[] = [];

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const fetchImpl: typeof fetch = async (input, init) => {
  const url = String(input);
  if (
    (init?.method ?? "GET").toUpperCase() === "GET" &&
    url.endsWith("/models")
  )
    return jsonResponse({ data: [] });
  calls.push({ url, init: init ?? {} });
  const current =
    replies[Math.min(Math.max(calls.length - 1, 0), replies.length - 1)];
  return jsonResponse(current.body, current.status ?? 200);
};

const tokenReply = (over: Record<string, unknown> = {}): Scripted => ({
  status: 200,
  body: {
    access_token: ACCESS_A,
    refresh_token: REFRESH_A,
    token_type: "Bearer",
    expires_in: 3600,
    scopes: ["chatgpt.tokens.use.direct", "offline_access", "resource.invoke"],
    ...over,
  },
});

beforeEach(async () => {
  await mkdir(SCRATCH, { recursive: true });
  root = await mkdtemp(join(SCRATCH, "agent-os-oauth-"));
  seedReviewedPolicySync(root);
  calls = [];
  replies = [];
  const app = createApp(root, {
    fetchImpl,
    env: { AGENT_OS_SECRET: MASTER, AGENT_OS_PUBLIC_URL: PUBLIC_ORIGIN },
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server!.once("listening", r));
  await (app.locals as { ready: Promise<unknown> }).ready;
  base = `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
});

afterEach(async () => {
  if (server) {
    const closing = server;
    server = null;
    await new Promise<void>((r) => closing.close(() => r()));
  }
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

const json = async (
  path: string,
  method = "GET",
  body?: unknown,
  headers: Record<string, string> = {},
) => {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    redirect: "manual",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return {
    status: res.status,
    data,
    location: res.headers.get("location"),
    cookies: res.headers.getSetCookie?.() ?? [],
  };
};

const flowsFile = async () => {
  const raw = await readFile(
    join(root, "state", "oauth-flows.json"),
    "utf8",
  ).catch((error) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "{}";
    throw error;
  });
  return JSON.parse(raw) as Record<string, Record<string, string>>;
};

const credentialsList = async () =>
  (await json("/api/credentials")).data as {
    id: string;
    provider: string;
    kind: string;
    label: string;
    set: boolean;
    last4: string;
  }[];

/** Parses the authorize URL and the handoff cookie out of a start response. */
const parseStart = (response: Awaited<ReturnType<typeof json>>) => {
  expect(response.status).toBe(200);
  const authorizeUrl = (response.data as { authorizeUrl: string }).authorizeUrl;
  const url = new URL(authorizeUrl);
  const cookie =
    response.cookies.find((c) => c.startsWith(HANDOFF_NAME + "=")) ?? "";
  const handoff = cookie.split("=")[1]?.split(";")[0] ?? "";
  return { authorizeUrl, url, handoff };
};

/** Sends a start request and returns everything the callback needs. */
const startFlow = async (label = LABEL) => {
  const response = await json("/oauth/openai/start", "POST", { label });
  const parsed = parseStart(response);
  const state = parsed.url.searchParams.get("state") ?? "";
  return {
    ...parsed,
    state,
    cookieValue: `${HANDOFF_NAME}=${parsed.handoff}`,
    flows: (await flowsFile())[state],
  };
};

const callback = async (params: {
  state: string;
  code?: string;
  clientId?: string;
  cookie?: string;
  error?: string;
}) => {
  const search = new URLSearchParams();
  if (params.code !== undefined) search.set("code", params.code);
  if (params.clientId !== undefined) search.set("client_id", params.clientId);
  if (params.error !== undefined) search.set("error", params.error);
  search.set("state", params.state);
  return json(
    "/oauth/openai/callback?" + search.toString(),
    "GET",
    undefined,
    params.cookie ? { Cookie: params.cookie } : {},
  );
};

test("OAuth starts share a bounded budget across account labels", async () => {
  for (let i = 0; i < 10; i++) {
    expect(
      (await json("/oauth/openai/start", "POST", { label: "Plan " + i }))
        .status,
    ).toBe(200);
  }
  const blocked = await json("/oauth/openai/start", "POST", {
    label: "Another plan",
  });
  expect(blocked.status).toBe(429);
  expect(Object.keys(await flowsFile())).toHaveLength(10);
});

/** Every credential row is labelled — a connect without a label never starts. */
test("start refuses an unlabelled connect and accepts a labelled one", async () => {
  const missing = await json("/oauth/openai/start", "POST", {});
  expect(missing.status).toBe(400);
  expect((missing.data as { code?: string }).code).toBe("oauth-label-required");
  expect(Object.keys(await flowsFile())).toHaveLength(0);

  const started = await startFlow();
  expect(started.state).not.toBe("");
  expect(started.flows?.label).toBe(LABEL);
  expect(started.flows?.verifier.length).toBeGreaterThanOrEqual(43);
  expect(started.flows?.redirectUri).toBe(
    PUBLIC_ORIGIN + "/oauth/openai/callback",
  );
});

test("start returns an authorize URL with PKCE S256 and the plan-usage scopes", async () => {
  const started = await startFlow();
  const { url } = started;
  expect(url.origin + url.pathname).toBe(OPENAI_AUTHORIZE_URL);
  expect(url.searchParams.get("client_id")).toBe("dynamic_agent_client");
  expect(url.searchParams.get("response_type")).toBe("code");
  expect(url.searchParams.get("redirect_uri")).toBe(
    PUBLIC_ORIGIN + "/oauth/openai/callback",
  );
  const scope = url.searchParams.get("scope") ?? "";
  expect(scope).toContain("offline_access");
  expect(scope).toContain("resource.invoke");
  expect(scope).toContain("chatgpt.tokens.use.direct");
  expect(url.searchParams.get("resource")).toBe("https://api.openai.com/v1");
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  // The challenge is the S256 digest of exactly the stored verifier.
  const verifier = started.flows?.verifier ?? "";
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  expect(url.searchParams.get("code_challenge")).toBe(challenge);
  // Self-serve registration: the app names itself; the host id is stable.
  expect(url.searchParams.get("agent_name_hint")).toBe("Agent OS");
  expect(url.searchParams.get("ext_agent_host_id")).toMatch(
    /^urn:uuid:[0-9a-f-]{36}$/,
  );
});

test("a labelled connect exchanges the code, creates the credential, and leaks no token", async () => {
  replies = [tokenReply()];
  const started = await startFlow();
  const done = await callback({
    state: started.state,
    code: "AC-CODE-1",
    clientId: ISSUED_1,
    cookie: started.cookieValue,
  });
  expect(done.status).toBe(302);
  // Result flag only: no token, no code, nothing but a short marker.
  expect(done.location).toBe("/?oauthOpenAI=connected");
  expect(done.location).not.toContain(ACCESS_A);
  expect(done.location).not.toContain("AC-CODE-1");

  // The exchange used the ISSUED client id, the flow verifier, PKCE grant.
  const exchange = calls.find((c) => c.url === OPENAI_TOKEN_URL);
  expect(exchange).toBeTruthy();
  const form = new URLSearchParams(String(exchange!.init.body));
  expect(form.get("grant_type")).toBe("authorization_code");
  expect(form.get("code")).toBe("AC-CODE-1");
  expect(form.get("client_id")).toBe(ISSUED_1);
  expect(form.get("redirect_uri")).toBe(
    PUBLIC_ORIGIN + "/oauth/openai/callback",
  );
  expect(form.get("code_verifier")).toBe(started.flows?.verifier);

  // The credential exists, labelled, sealed; no last-four of a token bundle.
  const rows = await credentialsList();
  const row = rows.find((r) => r.label === LABEL);
  expect(row).toMatchObject({
    provider: "openai",
    kind: "oauth",
    set: true,
    last4: "",
  });
  const models = await json(`/api/credentials/${row!.id}/models`);
  expect((models.data as { supportsListing: boolean }).supportsListing).toBe(
    false,
  );

  // State is single-use and deleted on use; the replays find nothing.
  expect(await flowsFile()).toEqual({});
  const replay = await callback({
    state: started.state,
    code: "AC-CODE-1",
    clientId: ISSUED_1,
    cookie: started.cookieValue,
  });
  expect(replay.status).toBe(302);
  expect(replay.location).toContain("oauthOpenAI=error");
  expect(replay.location).toContain("oauth-state-unknown");
  expect(
    (await credentialsList()).filter((r) => r.label === LABEL),
  ).toHaveLength(1);

  // No fixture token ever reached disk, under the seal or in the clear.
  // (Sealing keeps them out of state files; the sweep reads every byte.)
  const leaked = await sweepFilesFor([ACCESS_A, REFRESH_A, "AC-CODE-1"]);
  expect(leaked).toEqual([]);
});

test("unknown, expired and replayed states are refused and create nothing", async () => {
  // Unknown state.
  const unknown = await callback({
    state: "state-that-never-existed",
    code: "x",
    clientId: ISSUED_1,
  });
  expect(unknown.location).toContain("code=oauth-state-unknown");
  // Incomplete callback.
  const incomplete = await json("/oauth/openai/callback?code=only-code", "GET");
  expect(incomplete.location).toContain("code=oauth-callback-incomplete");
  // Expired flow: seeded directly as 11 minutes old.
  const flows = await flowsFile();
  flows["expired-state"] = {
    state: "expired-state",
    verifier: "expired-verifier-padding-padding-padding",
    handoff: "expired-handoff",
    label: "Old flow",
    redirectUri: PUBLIC_ORIGIN + "/oauth/openai/callback",
    createdAt: new Date(Date.now() - FLOW_TTL_MS - 60_000).toISOString(),
  };
  await writeFile(
    join(root, "state", "oauth-flows.json"),
    JSON.stringify(flows),
  );
  const expired = await callback({
    state: "expired-state",
    code: "x",
    clientId: ISSUED_1,
    cookie: HANDOFF_NAME + "=expired-handoff",
  });
  expect(expired.location).toContain("code=oauth-state-expired");
  expect(Object.keys(await flowsFile())).toHaveLength(0);

  const empty = await credentialsList();
  expect(empty.find((r) => r.label === LABEL)).toBeUndefined();
});

test("declined consent and a missing plan scope are typed refusals", async () => {
  replies = [tokenReply()];
  const started = await startFlow();
  const declined = await callback({
    state: started.state,
    error: "access_denied",
    cookie: started.cookieValue,
  });
  expect(declined.location).toContain("code=oauth-consent-declined");

  const second = await startFlow("No-plan ChatGPT");
  replies = [
    tokenReply({
      scopes: ["openid", "profile", "email", "offline_access"],
    }),
  ];
  const scopeless = await callback({
    state: second.state,
    code: "AC-CODE-2",
    clientId: ISSUED_1,
    cookie: second.cookieValue,
  });
  expect(scopeless.location).toContain("code=oauth-plan-scope-denied");
  expect(await credentialsList()).toHaveLength(0);
  expect(calls.filter((c) => c.url === OPENAI_TOKEN_URL).length).toBe(1);
});

test("two concurrent flows stay separate: verifiers, handoffs and labels never cross", async () => {
  const [first, second] = await Promise.all([
    startFlow("Person one"),
    startFlow("Person two"),
  ]);
  expect(first.state).not.toBe(second.state);
  expect(first.flows?.verifier).not.toBe(second.flows?.verifier);
  expect(first.handoff).not.toBe(second.handoff);

  // Presenting the right state with the WRONG browser's handoff is refused
  // without burning the flow, so its owner can still finish.
  const swapped = await callback({
    state: second.state,
    code: "AC-CODE-B",
    clientId: ISSUED_2,
    cookie: first.cookieValue,
  });
  expect(swapped.location).toContain("code=oauth-callback-handoff");

  replies = [tokenReply(), tokenReply()];
  const [doneOne, doneTwo] = await Promise.all([
    callback({
      state: first.state,
      code: "AC-CODE-A",
      clientId: ISSUED_1,
      cookie: first.cookieValue,
    }),
    callback({
      state: second.state,
      code: "AC-CODE-B",
      clientId: ISSUED_2,
      cookie: second.cookieValue,
    }),
  ]);
  expect(doneOne.location).toBe("/?oauthOpenAI=connected");
  expect(doneTwo.location).toBe("/?oauthOpenAI=connected");
  const exchanges = calls.filter((c) => c.url === OPENAI_TOKEN_URL);
  expect(exchanges).toHaveLength(2);
  // Per-exchange mapping: the ISSUED id pins which flow's verifier was used.
  const exchangeFor = (issuedId: string): string | null => {
    for (const call of exchanges) {
      const form = new URLSearchParams(String(call.init.body));
      if (form.get("client_id") === issuedId) return form.get("code_verifier");
    }
    return null;
  };
  expect(exchangeFor(ISSUED_1)).toBe(first.flows?.verifier);
  expect(exchangeFor(ISSUED_2)).toBe(second.flows?.verifier);
  const labels = (await credentialsList()).map((r) => r.label).sort();
  expect(labels).toEqual(["Person one", "Person two"]);
});

test("start derives the redirect from config, never from the Host header", async () => {
  // A forged Host must not change the registered redirect URI.
  const forged = await fetch(base + "/oauth/openai/start", {
    method: "POST",
    headers: { "Content-Type": "application/json", Host: "evil.example" },
    body: JSON.stringify({ label: "Host test" }),
  }).then((r) => r.json() as Promise<{ authorizeUrl: string }>);
  expect(new URL(forged.authorizeUrl).searchParams.get("redirect_uri")).toBe(
    PUBLIC_ORIGIN + "/oauth/openai/callback",
  );

  // No configured origin at all: typed refusal before any flow is created.
  const emptyRoot = await mkdtemp(join(SCRATCH, "agent-os-oauth-origin-"));
  const emptyApp = createApp(emptyRoot, {
    fetchImpl,
    env: { AGENT_OS_SECRET: MASTER },
  });
  const emptyServer = emptyApp.listen(0, "127.0.0.1");
  await new Promise<void>((r) => emptyServer.once("listening", r));
  await (emptyApp.locals as { ready: Promise<unknown> }).ready;
  const emptyBase = `http://127.0.0.1:${(emptyServer.address() as { port: number }).port}`;
  try {
    const refused = await fetch(emptyBase + "/oauth/openai/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: "Any" }),
    });
    expect(refused.status).toBe(500);
    expect(((await refused.json()) as { code?: string }).code).toBe(
      "oauth-origin-unconfigured",
    );
  } finally {
    await new Promise<void>((r) => emptyServer.close(() => r()));
    await rm(emptyRoot, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    }).catch(() => {});
  }
  // ALLOWED_ORIGINS fallback also works.
  const allowedRoot = await mkdtemp(join(SCRATCH, "agent-os-oauth-origins-"));
  const allowedApp = createApp(allowedRoot, {
    fetchImpl,
    env: {
      AGENT_OS_SECRET: MASTER,
      AGENT_OS_ALLOWED_ORIGINS: "https://other.example,https://third.example",
    },
  });
  const allowedServer = allowedApp.listen(0, "127.0.0.1");
  await new Promise<void>((r) => allowedServer.once("listening", r));
  await (allowedApp.locals as { ready: Promise<unknown> }).ready;
  const allowedBase = `http://127.0.0.1:${(allowedServer.address() as { port: number }).port}`;
  try {
    const started = await fetch(allowedBase + "/oauth/openai/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: "Any" }),
    }).then((r) => r.json() as Promise<{ authorizeUrl: string }>);
    expect(new URL(started.authorizeUrl).searchParams.get("redirect_uri")).toBe(
      "https://other.example/oauth/openai/callback",
    );
  } finally {
    await new Promise<void>((r) => allowedServer.close(() => r()));
    await rm(allowedRoot, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    }).catch(() => {});
  }
});

test("with a password on, start needs the session and the callback still completes for the right browser", async () => {
  const pwRoot = await mkdtemp(join(SCRATCH, "agent-os-oauth-pw-"));
  seedReviewedPolicySync(pwRoot);
  const pwApp = createApp(pwRoot, {
    fetchImpl,
    env: {
      AGENT_OS_SECRET: MASTER,
      AGENT_OS_PASSWORD: "correct horse",
      AGENT_OS_PUBLIC_URL: PUBLIC_ORIGIN,
    },
  });
  const pwServer = pwApp.listen(0, "127.0.0.1");
  await new Promise<void>((r) => pwServer.once("listening", r));
  await (pwApp.locals as { ready: Promise<unknown> }).ready;
  const pwBase = `http://127.0.0.1:${(pwServer.address() as { port: number }).port}`;
  try {
    const denied = await fetch(pwBase + "/oauth/openai/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: "Password protected" }),
    });
    expect(denied.status).toBe(401);

    const login = await fetch(pwBase + "/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "correct horse" }),
    });
    const sessionCookie = login.headers.getSetCookie()[0].split(";")[0];

    const allowed = await fetch(pwBase + "/oauth/openai/start", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ label: "Password protected" }),
    });
    expect(allowed.status).toBe(200);
    const started = (await allowed.json()) as { authorizeUrl: string };
    const handoff =
      allowed.headers.getSetCookie().find((c) => c.startsWith(HANDOFF_NAME)) ??
      "";
    const state = new URL(started.authorizeUrl).searchParams.get("state") ?? "";

    replies = [tokenReply()];
    // The callback runs WITHOUT the session cookie (SameSite=Strict does not
    // survive the cross-site redirect) — the flow state plus the handoff
    // cookie is what authorizes it. Without that handoff, refused.
    const noHandoff = await fetch(
      pwBase +
        `/oauth/openai/callback?code=c&client_id=${ISSUED_1}&state=${state}`,
      { redirect: "manual" },
    );
    expect(noHandoff.status).toBe(302);
    expect(noHandoff.headers.get("location")).toContain(
      "code=oauth-callback-handoff",
    );
    const withHandoff = await fetch(
      pwBase +
        `/oauth/openai/callback?code=c&client_id=${ISSUED_1}&state=${state}`,
      {
        redirect: "manual",
        headers: { Cookie: handoff.split(";")[0] },
      },
    );
    expect(withHandoff.status).toBe(302);
    expect(withHandoff.headers.get("location")).toBe("/?oauthOpenAI=connected");
  } finally {
    await new Promise<void>((r) => pwServer.close(() => r()));
    await rm(pwRoot, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    }).catch(() => {});
  }
});

/* ------------------------------------------------------------------ *
 * Refresh (service level): rotation, atomic persistence, single-flight,
 * cap mapping. Uses the same store root and injected fetch.
 * ------------------------------------------------------------------ */

let service: {
  oauth: OpenAiPlanOAuth;
  credentials: Credentials;
};

beforeEach(async () => {
  const store = new Store(root);
  await store.init();
  const credentials = new Credentials(store, MASTER);
  const oauth = new OpenAiPlanOAuth(store, credentials, {
    env: { AGENT_OS_PUBLIC_URL: PUBLIC_ORIGIN },
    fetchImpl,
  });
  service = { oauth, credentials };
});

const seedBundle = async (over: Partial<Record<string, string>> = {}) => {
  const bundle = {
    access: ACCESS_A,
    refresh: REFRESH_A,
    expiresAt: new Date(Date.now() + REFRESH_MARGIN_MS - 1000).toISOString(),
    clientId: ISSUED_1,
    ...over,
  };
  const row = await service.credentials.create({
    provider: "openai",
    kind: "oauth",
    label: "Seeded plan",
    secret: JSON.stringify(bundle),
  });
  return { row, bundle };
};

test("refresh rotates the refresh token, persists it atomically, and spends the new access token", async () => {
  const { row, bundle } = await seedBundle();
  replies = [
    tokenReply({ access_token: ACCESS_ROT, refresh_token: REFRESH_ROT }),
  ];
  const access = await service.oauth.accessTokenFor(row.id);
  expect(access).toBe(ACCESS_ROT);
  const exchange = calls.find((c) => c.url === OPENAI_TOKEN_URL);
  const form = new URLSearchParams(String(exchange!.init.body));
  expect(form.get("grant_type")).toBe("refresh_token");
  expect(form.get("refresh_token")).toBe(bundle.refresh);
  expect(form.get("client_id")).toBe(ISSUED_1);
  expect(form.get("resource")).toBe("https://api.openai.com/v1");

  // The rotated bundle is what is sealed now — the old refresh token is gone.
  const stored = JSON.parse(await service.credentials.secret(row.id)) as {
    refresh: string;
    access: string;
    clientId: string;
  };
  expect(stored.refresh).toBe(REFRESH_ROT);
  expect(stored.access).toBe(ACCESS_ROT);
  expect(stored.clientId).toBe(ISSUED_1);
  expect(
    await sweepFilesFor([REFRESH_A, ACCESS_A, ACCESS_ROT, REFRESH_ROT]),
  ).toEqual([]);
  // The rotation persisted the new refresh token; the old one is nowhere in
  // the clear (the sweep above proves the sealed store carries no fixture
  // token in plaintext). A fresh access token reuses what is stored.
  calls = [];
  await service.oauth.accessTokenFor(row.id);
  expect(calls.filter((c) => c.url === OPENAI_TOKEN_URL)).toHaveLength(0);
});

test("concurrent refreshes share one flight: the refresh token rotates exactly once", async () => {
  const { row } = await seedBundle();
  replies = [
    tokenReply({ access_token: ACCESS_ROT, refresh_token: REFRESH_ROT }),
  ];
  const [a, b] = await Promise.all([
    service.oauth.accessTokenFor(row.id),
    service.oauth.accessTokenFor(row.id),
  ]);
  expect(a).toBe(ACCESS_ROT);
  expect(b).toBe(ACCESS_ROT);
  expect(calls.filter((c) => c.url === OPENAI_TOKEN_URL)).toHaveLength(1);
  const stored = JSON.parse(await service.credentials.secret(row.id)) as {
    refresh: string;
  };
  expect(stored.refresh).toBe(REFRESH_ROT);
});

test("a capped refresh surfaces as the typed provider-rate-limited and changes nothing", async () => {
  const { row, bundle } = await seedBundle();
  replies = [{ status: 429, body: { error: "usage cap reached" } }];
  await expect(service.oauth.accessTokenFor(row.id)).rejects.toMatchObject({
    status: 502,
    code: "provider-rate-limited",
  });
  // Nothing rotated: the stored bundle is untouched.
  const stored = JSON.parse(await service.credentials.secret(row.id)) as {
    refresh: string;
  };
  expect(stored.refresh).toBe(bundle.refresh);
});

test("a non-plan credential is refused by the helper", async () => {
  const keyRow = await service.credentials.create({
    provider: "openai",
    kind: "api_key",
    label: "Plain key",
    secret: "PLAIN-TEST-KEY",
  });
  await expect(service.oauth.accessTokenFor(keyRow.id)).rejects.toMatchObject({
    status: 400,
    code: "oauth-credential-not-plan",
  });
});

/* ------------------------------------------------------------------ *
 * The plan credential serves turns: live bearer, and a capped call
 * falls through to the fallback route (T4) instead of failing.
 * ------------------------------------------------------------------ */

const wireRoutes = async (oauthRowId: string) => {
  const fallbackCred = (
    (await json("/api/credentials", "POST", {
      provider: "openrouter",
      kind: "api_key",
      label: "Fallback key",
      secret: "OPENROUTER-TEST-KEY",
    })) as { data: { id: string } }
  ).data;
  const primary = (
    (await json("/api/routes", "POST", {
      name: "plan-route",
      description: "ChatGPT plan for this person",
      credentialId: oauthRowId,
      model: "gpt-5.2",
      fallbackRouteIds: [],
    })) as { data: { id: string } }
  ).data;
  const fallback = (
    (await json("/api/routes", "POST", {
      name: "fallback-route",
      description: "Second choice after the plan is capped",
      credentialId: fallbackCred.id,
      model: "openrouter/auto",
      fallbackRouteIds: [],
    })) as { data: { id: string } }
  ).data;
  await json("/api/routes/" + primary.id, "PATCH", {
    fallbackRouteIds: [fallback.id],
  });
  const agent = (
    (await json("/api/agents", "POST", {
      name: "PlanAgent",
      driver: "openai-compatible",
      model: "unused-legacy-model",
      baseUrl: "https://legacy.example.com/v1",
      systemPrompt: "",
      tools: [],
      defaultRouteId: primary.id,
    })) as { data: { id: string } }
  ).data;
  const session = (
    (await json("/api/chat/sessions", "POST", { agentId: agent.id })) as {
      data: { id: string };
    }
  ).data;
  return { primary, fallback, agent, session };
};

const turn = async (sessionId: string, clientTurnId: string) =>
  (
    (await json("/api/chat/sessions/" + sessionId + "/turns", "POST", {
      clientTurnId,
      message: "hello there",
    })) as {
      data: {
        messages: {
          role: string;
          model: string;
          route: string;
          fallbackFrom: string;
          content: string;
        }[];
      };
    }
  ).data;

const completion = (content: string, model = "served-model"): Scripted => ({
  body: { model, choices: [{ message: { role: "assistant", content } }] },
});

test("a turn through the plan credential uses the rotated access bearer and reports the upstream model", async () => {
  replies = [tokenReply()];
  const started = await startFlow("Turn planner");
  const done = await callback({
    state: started.state,
    code: "AC-CODE-T",
    clientId: ISSUED_1,
    cookie: started.cookieValue,
  });
  expect(done.location).toBe("/?oauthOpenAI=connected");
  const row = (await credentialsList()).find((r) => r.label === "Turn planner");
  expect(row).toBeTruthy();
  calls = []; // the connect's own exchange is scripted history from here on

  // Age the stored bundle under the 5-minute margin: the next spend must
  // refresh (rotating the refresh token) before the driver gets a bearer.
  const store = new Store(root);
  const creds = new Credentials(store, MASTER);
  await creds.update(row!.id, {
    secret: JSON.stringify({
      access: ACCESS_A,
      refresh: REFRESH_A,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      clientId: ISSUED_1,
    }),
  });

  const { session } = await wireRoutes(row!.id);
  replies = [
    tokenReply({ access_token: ACCESS_ROT, refresh_token: REFRESH_ROT }),
    completion("served by plan", "gpt-5.2"),
  ];
  const result = await turn(session.id, "turn-1");
  const chat = calls.find((c) => c.url.endsWith("/chat/completions"));
  expect(
    String((chat!.init.headers as Record<string, string>).Authorization),
  ).toBe("Bearer " + ACCESS_ROT);
  const stored = JSON.parse(await creds.secret(row!.id)) as { refresh: string };
  expect(stored.refresh).toBe(REFRESH_ROT);
  const assistant = result.messages.at(-1)!;
  expect(assistant.role).toBe("assistant");
  expect(assistant.content).toBe("served by plan");
  expect(assistant.model).toBe("gpt-5.2");
  expect(assistant.route).toBe("plan-route");
  expect(assistant.fallbackFrom).toBeNull();
});

test("a capped plan call falls through to the fallback route and the transcript names both", async () => {
  replies = [tokenReply()];
  const started = await startFlow("Capped planner");
  await callback({
    state: started.state,
    code: "AC-CODE-C",
    clientId: ISSUED_1,
    cookie: started.cookieValue,
  });
  const row = (await credentialsList()).find(
    (r) => r.label === "Capped planner",
  );
  const { session } = await wireRoutes(row!.id);
  calls = []; // the connect's own exchange is scripted history from here on
  replies = [
    { status: 429, body: { error: { message: "weekly app cap reached" } } },
    completion("answered by fallback", "openrouter/auto"),
  ];
  const result = await turn(session.id, "turn-1");
  const plan = calls
    .filter((c) => new URL(c.url).origin === "https://api.openai.com")
    .at(-1);
  expect((plan!.init.headers as Record<string, string>).Authorization).toBe(
    "Bearer " + ACCESS_A,
  );
  const assistant = result.messages.at(-1)!;
  expect(assistant.content).toBe("answered by fallback");
  expect(assistant.model).toBe("openrouter/auto");
  expect(assistant.route).toBe("fallback-route");
  expect(assistant.fallbackFrom).toBe("plan-route");
});

/* ------------------------------------------------------------------ *
 * No endpoint returns a token; nothing secret reaches any response.
 * ------------------------------------------------------------------ */

test("the app exposes no endpoint that returns a token", async () => {
  replies = [tokenReply()];
  const started = await startFlow("Sweep");
  await callback({
    state: started.state,
    code: "AC-CODE-S",
    clientId: ISSUED_1,
    cookie: started.cookieValue,
  });
  const row = (await credentialsList()).find((r) => r.label === "Sweep");
  // Age the bundle, then force a refresh so live rotated tokens exist
  // server-side before every response surface is swept.
  const store = new Store(root);
  const creds = new Credentials(store, MASTER);
  await creds.update(row!.id, {
    secret: JSON.stringify({
      access: ACCESS_A,
      refresh: REFRESH_A,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      clientId: ISSUED_1,
    }),
  });
  replies = [
    tokenReply({ access_token: ACCESS_ROT, refresh_token: REFRESH_ROT }),
  ];
  expect(await service.oauth.accessTokenFor(row!.id)).toBe(ACCESS_ROT);
  calls = [];

  const surfaces = [
    "/api/credentials",
    "/api/routes",
    "/api/connections",
    "/api/agents",
    "/api/agent/keys",
    "/api/tasks",
    "/api/health",
    "/api/credentials/" + row!.id,
    "/api/credentials/" + row!.id + "/models",
    "/oauth/openai/callback?code=x&state=none",
    "/?oauthOpenAI=connected",
  ];
  for (const surface of surfaces) {
    const res = await fetch(base + surface, { redirect: "manual" });
    const body = await res.text();
    for (const secret of [ACCESS_A, REFRESH_A, ACCESS_ROT, REFRESH_ROT]) {
      expect(body.includes(secret), `${surface} leaked a fixture token`).toBe(
        false,
      );
    }
    expect(res.headers.get("location")?.includes(ACCESS_A) ?? false).toBe(
      false,
    );
  }
  // And the state never hits the disk in the clear either.
  expect(
    await sweepFilesFor([ACCESS_A, REFRESH_A, ACCESS_ROT, REFRESH_ROT]),
  ).toEqual([]);
});

/** Recursively scans every file under the data root for the given needles. */
async function sweepFilesFor(needles: string[]): Promise<string[]> {
  const hits: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(path);
        continue;
      }
      if (!entry.isFile()) continue;
      const bytes = await readFile(path).catch(() => null);
      if (!bytes) continue;
      const text = bytes.toString("latin1");
      for (const needle of needles)
        if (text.includes(needle)) hits.push(`${path} contains ${needle}`);
    }
  };
  await walk(root);
  return hits;
}
