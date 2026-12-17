import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";

/* Fallback and recording (agent-wiring plan, T4): a scripted 429 on the
 * primary route's endpoint answers through the first fallbackRouteIds entry,
 * and the stored assistant message names the failing and the answering
 * route. All provider transport is scripted — never a real network call. */

const MASTER = "fallback-master-secret";

let root: string, server: Server, base: string;

type Recorded = { url: string; init: RequestInit };
let calls: Recorded[];
/** Replayed per call; the last entry repeats once exhausted. */
let replies: { status?: number; body: unknown }[];

const fetchImpl: typeof fetch = async (input, init) => {
  const url = String(input);
  const method = (init?.method ?? "GET").toUpperCase();
  // T9 model listings ride the same transport; scripted separately so the
  // chat-completions call counts and replies stay exact.
  if (method === "GET" && url.endsWith("/models")) {
    return new Response(JSON.stringify({ data: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  calls.push({ url, init: init ?? {} });
  const current =
    replies[Math.min(Math.max(calls.length - 1, 0), replies.length - 1)];
  return new Response(JSON.stringify(current.body), {
    status: current.status ?? 200,
    headers: { "content-type": "application/json" },
  });
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-fallback-"));
  seedReviewedPolicySync(root);
  calls = [];
  replies = [];
  const app = createApp(root, { fetchImpl, env: { AGENT_OS_SECRET: MASTER } });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  await app.locals.ready;
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterEach(async () => {
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  for (let attempt = 0; ; attempt++) {
    try {
      await rm(root, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      });
      break;
    } catch (error) {
      if (attempt >= 4) throw error;
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
    }
  }
});

const api = async (path: string, method = "GET", body?: unknown) => {
  const res = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: res.status,
    data: (await res.json()) as Record<string, unknown>,
  };
};

const completion = (
  content: string,
  model = "served-model",
): { body: unknown } => ({
  body: { model, choices: [{ message: { role: "assistant", content } }] },
});

const rateLimited = (): { status: number; body: unknown } => ({
  status: 429,
  body: { error: { message: "rate limit exceeded" } },
});

/**
 * Two credentials, a primary route (openai) with the fallback route
 * (openrouter) in fallbackRouteIds, and an agent pointed at the primary.
 */
async function wireFallback(tools: string[] = []) {
  const primaryCred = (
    await api("/credentials", "POST", {
      provider: "openai",
      kind: "api_key",
      label: "Primary",
      secret: "sk-openai-primary-1111",
    })
  ).data as { id: string };
  const fallbackCred = (
    await api("/credentials", "POST", {
      provider: "openrouter",
      kind: "api_key",
      label: "Fallback",
      secret: "sk-or-fallback-2222",
    })
  ).data as { id: string };
  const primary = (
    await api("/routes", "POST", {
      name: "primary-route",
      description: "First choice",
      credentialId: primaryCred.id,
      model: "gpt-primary",
      fallbackRouteIds: [],
    })
  ).data as { id: string };
  const fallback = (
    await api("/routes", "POST", {
      name: "fallback-route",
      description: "Second choice",
      credentialId: fallbackCred.id,
      model: "openrouter/auto",
      fallbackRouteIds: [],
    })
  ).data as { id: string };
  await api("/routes/" + primary.id, "PATCH", {
    fallbackRouteIds: [fallback.id],
  });
  const agent = (
    await api("/agents", "POST", {
      name: "FallbackAgent",
      driver: "openai-compatible",
      model: "unused-legacy-model",
      baseUrl: "https://legacy.example.com/v1",
      systemPrompt: "",
      tools,
      defaultRouteId: primary.id,
    })
  ).data as { id: string };
  const session = (await api("/chat/sessions", "POST", { agentId: agent.id }))
    .data as { id: string };
  return { primary, fallback, session };
}

const transcript = async (sessionId: string) =>
  (await api("/chat/sessions/" + sessionId, "GET")).data as unknown as {
    messages: {
      role: string;
      model: string | null;
      route?: string | null;
      fallbackFrom?: string | null;
    }[];
  };

test("a scripted 429 on the primary answers through the fallback and the transcript names both routes", async () => {
  const { primary, fallback, session } = await wireFallback();
  replies = [rateLimited(), completion("Recovered", "served-fallback-model")];
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-1",
  });
  expect(turn.status).toBe(200);
  expect(calls).toHaveLength(2);
  expect(calls[0].url).toBe("https://api.openai.com/v1/chat/completions");
  expect(calls[1].url).toBe("https://openrouter.ai/api/v1/chat/completions");
  const messages = (await transcript(session.id)).messages;
  expect(messages[1].model).toBe("served-fallback-model");
  expect(messages[1].route).toBe("fallback-route");
  expect(messages[1].fallbackFrom).toBe("primary-route");
  void primary;
}, 15000);

test("an authentication failure never falls back", async () => {
  const { session } = await wireFallback();
  replies = [
    { status: 401, body: { error: { message: "bad key" } } },
    completion("Should never be served"),
  ];
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-2",
  });
  expect(turn.status).toBe(502);
  expect(turn.data.error).toBe("driver authentication failed");
  expect(calls).toHaveLength(1);
}, 15000);

test("a provider error with no fallback in the table fails the turn", async () => {
  const primaryCred = (
    await api("/credentials", "POST", {
      provider: "openai",
      kind: "api_key",
      label: "Solo",
      secret: "sk-openai-solo-3333",
    })
  ).data as { id: string };
  const primary = (
    await api("/routes", "POST", {
      name: "solo-route",
      description: "No fallback configured",
      credentialId: primaryCred.id,
      model: "gpt-solo",
      fallbackRouteIds: [],
    })
  ).data as { id: string };
  const agent = (
    await api("/agents", "POST", {
      name: "SoloAgent",
      driver: "openai-compatible",
      model: "unused",
      baseUrl: "https://legacy.example.com/v1",
      systemPrompt: "",
      tools: [],
      defaultRouteId: primary.id,
    })
  ).data as { id: string };
  const session = (await api("/chat/sessions", "POST", { agentId: agent.id }))
    .data as { id: string };
  replies = [rateLimited(), completion("Never")];
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-3",
  });
  expect(turn.status).toBe(502);
  expect(turn.data.error).toBe("driver request failed");
  expect(turn.data.code).toBe("provider-rate-limited");
  expect(calls).toHaveLength(1);
}, 15000);

test("exactly one fallback hop: a 429 on the fallback fails the turn without a second retry", async () => {
  const { session } = await wireFallback();
  replies = [rateLimited(), rateLimited(), completion("Never")];
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "Hello",
    clientTurnId: "turn-4",
  });
  expect(turn.status).toBe(502);
  expect(turn.data.code).toBe("provider-rate-limited");
  expect(calls).toHaveLength(2);
}, 15000);

test("a provider error body that echoes the stored credential is redacted in server logs", async () => {
  const { session } = await wireFallback();
  const primaryKey = "sk-openai-primary-1111";
  const fallbackKey = "sk-or-fallback-2222";
  // The common credential-echo case: the upstream rejection reflects the
  // bearer we presented. Each dispatch's log lines must redact the secret
  // that dispatch sent.
  replies = [
    {
      status: 429,
      body: { error: { message: `quota exhausted for key ${primaryKey}` } },
    },
    {
      status: 429,
      body: { error: { message: `quota exhausted for key ${fallbackKey}` } },
    },
    completion("Never"),
  ];
  const errors: string[] = [];
  const spy = vi
    .spyOn(console, "error")
    .mockImplementation((...args: unknown[]) => {
      errors.push(String(args.join(" ")));
    });
  try {
    const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
      message: "Hello",
      clientTurnId: "turn-5",
    });
    expect(turn.status).toBe(502);
    expect(errors.length).toBeGreaterThan(0);
    for (const line of errors) {
      expect(line).not.toContain(primaryKey);
      expect(line).not.toContain(fallbackKey);
    }
    expect(errors.some((line) => line.includes("[redacted]"))).toBe(true);
  } finally {
    spy.mockRestore();
  }
}, 15000);

test("fallback never restarts a turn once a tool has run", async () => {
  const { session } = await wireFallback(["date"]);
  replies = [
    {
      body: {
        model: "served",
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "call-1",
                  type: "function",
                  function: { name: "date", arguments: "{}" },
                },
              ],
            },
          },
        ],
      },
    },
    rateLimited(),
    completion("Must not replay"),
  ];
  const turn = await api(`/chat/sessions/${session.id}/turns`, "POST", {
    message: "What day is it?",
    clientTurnId: "tool-retry",
  });
  expect(turn.status).toBe(502);
  expect(turn.data.code).toBe("provider-rate-limited");
  expect(calls).toHaveLength(2);
  expect(calls[1].url).toBe(calls[0].url);
  expect(JSON.parse(String(calls[1].init.body)).messages.at(-1).role).toBe(
    "tool",
  );
});
