// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import { api } from "../../src/client/api";
import App from "../../src/App";

/* Inference-wiring screens (agent-wiring plan, T7): Providers, Routes and
 * Import, driven through the real app server over the real api client and
 * opened through the shell's Utilities menu (app-shell, T7). The agent editor
 * retired with the tab in app-shell, so T3's default-route contract is
 * asserted through the agents API instead of an editor. */

const MASTER = "screens-master-secret";
const MODELS = {
  data: [
    { id: "openrouter/auto" },
    { id: "anthropic/claude-sonnet-4.5" },
    { id: "openai/gpt-4o" },
  ],
};

let root: string;
let server: Server;
let baseUrl: string;
let app: ReturnType<typeof createApp>;
const nativeFetch = globalThis.fetch;

/** Radix selects need focus+Enter and a synthetic animationend in jsdom. */
async function chooseSelect(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  option: string,
) {
  const trigger = screen.getByRole("combobox", { name: label });
  await waitFor(() =>
    expect((trigger as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(trigger);
  const item = await screen.findByRole("option", { name: option });
  item.focus();
  await user.keyboard("{Enter}");
  const content = document.querySelector('[data-slot="select-content"]');
  if (content) {
    const event = new Event("animationend", { bubbles: true });
    Object.defineProperty(event, "animationName", {
      value:
        (content instanceof HTMLElement &&
          getComputedStyle(content).animationName) ||
        "",
    });
    content.dispatchEvent(event);
    await waitFor(() => expect(content.isConnected).toBe(false));
  }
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

beforeEach(async () => {
  window.history.replaceState({}, "", "/");
  root = await mkdtemp(join(tmpdir(), "agent-os-wiring-screens-"));
  // Animate UI's Radix crossfades need the Web Animations API; jsdom has none.
  if (!Element.prototype.animate)
    Object.defineProperty(Element.prototype, "animate", {
      configurable: true,
      value: () => ({
        cancel() {},
        finished: Promise.resolve(),
        play() {},
        pause() {},
        reverse() {},
      }),
    });
  app = createApp(root, {
    env: { AGENT_OS_SECRET: MASTER },
    fetchImpl: async (input: RequestInfo | URL) => {
      // Provider transport is scripted: only /v1/models is ever served.
      const url = String(input);
      if (url.endsWith("/models"))
        return new Response(JSON.stringify(MODELS), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      throw new Error(`unexpected provider call: ${url}`);
    },
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  await app.locals.ready;
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) =>
    nativeFetch(baseUrl + input, init),
  );
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await rmRetry(root);
});

async function openUtility(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  render(<App />);
  /* app-shell wires every utility behind the strip's Utilities menu; the
     dialog is still titled "Workspace menu". */
  await screen.findByRole("button", { name: "Utilities" });
  await user.click(screen.getByRole("button", { name: "Utilities" }));
  const menu = await screen.findByRole("dialog", { name: "Workspace menu" });
  await user.click(within(menu).getByRole("button", { name }));
  const panel = await screen.findByRole("region", { name });
  return panel;
}

test("the Providers screen adds, inspects models, rotates and revokes a credential", async () => {
  const user = userEvent.setup();
  const panel = await openUtility(user, "Providers");
  await waitFor(() =>
    expect(within(panel).queryByText("No credentials yet.")).not.toBeNull(),
  );

  await user.type(within(panel).getByLabelText("Label"), "OpenRouter personal");
  await user.type(
    within(panel).getByLabelText("Secret"),
    "sk-openrouter-live-8888",
  );
  await user.click(
    within(panel).getByRole("button", { name: "Add credential" }),
  );
  await waitFor(() => {
    expect(
      within(panel).getByRole("button", {
        name: "Credential OpenRouter personal",
      }),
    ).not.toBeNull();
  });

  // Select the row: the cached model list from the save-time listing shows.
  await user.click(
    within(panel).getByRole("button", {
      name: "Credential OpenRouter personal",
    }),
  );
  const models = await within(panel).findByRole("list", {
    name: "Cached models",
  });
  expect(within(models).getAllByRole("listitem")).toHaveLength(3);
  expect(within(models).getByText("openrouter/auto")).not.toBeNull();

  // Rotate: the new last-four marker proves the old secret was replaced.
  await user.click(
    within(panel).getByRole("button", { name: "Rotate OpenRouter personal" }),
  );
  const rotateForm = within(panel).getByRole("form", {
    name: "Rotate credential OpenRouter personal",
  });
  await user.type(
    within(rotateForm).getByLabelText("New secret"),
    "sk-rotated-new-code",
  );
  await user.click(
    within(rotateForm).getByRole("button", { name: "Save secret" }),
  );
  await waitFor(() => {
    expect(screen.queryByText("sk-rotated")).toBeNull();
    const refreshed = within(panel).getByRole("button", {
      name: "Credential OpenRouter personal",
    });
    expect(within(refreshed).getByText("set ·····code")).not.toBeNull();
  });

  // The stored value never rides any response — only set/unset and last-four.
  const stored = (await (
    await nativeFetch(baseUrl + "/api/credentials")
  ).json()) as {
    last4: string;
    label: string;
    set: boolean;
  }[];
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({
    label: "OpenRouter personal",
    last4: "code",
    set: true,
  });

  // Revoke with confirmation; the credential disappears from the list.
  await user.click(
    within(panel).getByRole("button", { name: "Revoke OpenRouter personal" }),
  );
  const confirm = within(panel).getByRole("form", {
    name: "Confirm revoke OpenRouter personal",
  });
  await user.click(
    within(confirm).getByRole("button", { name: "Revoke permanently" }),
  );
  await waitFor(() => {
    expect(within(panel).queryByText("No credentials yet.")).not.toBeNull();
  });
}, 20000);

test("the Routes screen creates and edits with a diff and orders fallbacks", async () => {
  const user = userEvent.setup();
  const credential = await api.createCredential({
    provider: "openrouter",
    kind: "api_key",
    label: "OpenRouter",
    secret: "sk-or-routes-7777",
  });
  const panel = await openUtility(user, "Routes");
  await waitFor(() =>
    expect(within(panel).queryByText(/No routes yet/)).not.toBeNull(),
  );

  // Create two routes.
  await user.click(within(panel).getByRole("button", { name: "New route" }));
  const createForm = within(panel).getByRole("form", {
    name: "Create route form",
  });
  await user.type(within(createForm).getByLabelText("Name"), "implementation");
  fireEvent.change(within(createForm).getByLabelText(/Endpoint/), {
    target: { value: "https://example.com/v1" },
  });
  await user.type(
    within(createForm).getByLabelText(/Description/),
    "Software implementation, refactors, tests",
  );
  await user.type(
    within(createForm).getByLabelText("Model"),
    "openrouter/anthropic/claude-sonnet-4.5",
  );
  await user.click(
    within(createForm).getByRole("button", { name: "Create route" }),
  );
  await waitFor(() => {
    expect(
      within(panel).getAllByRole("button", { name: "Edit implementation" }),
    ).toHaveLength(1);
  });

  await user.click(within(panel).getByRole("button", { name: "New route" }));
  const secondForm = within(panel).getByRole("form", {
    name: "Create route form",
  });
  await user.type(within(secondForm).getByLabelText("Name"), "research");
  await user.type(
    within(secondForm).getByLabelText(/Description/),
    "Long-context research",
  );
  await user.type(
    within(secondForm).getByLabelText("Model"),
    "openrouter/auto",
  );
  await user.click(
    within(secondForm).getByRole("button", { name: "Create route" }),
  );
  await waitFor(() => {
    expect(
      within(panel).getByRole("button", { name: "Edit research" }),
    ).not.toBeNull();
  });

  // Edit "implementation": add one fallback — the dialog shows the diff.
  await user.click(
    within(panel).getByRole("button", { name: "Edit implementation" }),
  );
  const editForm = within(panel).getByRole("form", { name: "Edit route form" });
  expect(
    within(editForm).getByRole("list", { name: "Changes to apply" }),
  ).not.toBeNull();
  const endpoint = within(editForm).getByLabelText(
    /Endpoint/,
  ) as HTMLInputElement;
  expect(endpoint.value).toBe("https://example.com/v1");
  await user.clear(endpoint);
  await chooseSelect(user, "Add fallback route", "research");
  const diff = within(editForm).getByRole("list", { name: "Changes to apply" });
  await waitFor(() => {
    const fallbackRow = within(diff)
      .getAllByRole("listitem")
      .find((item) => item.textContent?.includes("fallback order"));
    expect(fallbackRow?.textContent).toContain("fallback order");
    expect(fallbackRow?.textContent).toContain("(none)");
    expect(fallbackRow?.textContent).toContain("research");
  });
  await user.click(
    within(editForm).getByRole("button", { name: "Save route" }),
  );
  await waitFor(() => {
    const stored = screen.queryByRole("form", { name: "Edit route form" });
    expect(stored).toBeNull();
  });
  const routesAfter = await api.routes();
  expect(routesAfter).toHaveLength(2);
  const implementation = routesAfter.find(
    (route) => route.name === "implementation",
  )!;
  const research = routesAfter.find((route) => route.name === "research")!;
  expect(implementation.fallbackRouteIds).toEqual([research.id]);
  expect(implementation.baseUrl).toBe("");

  // The credential picker is fed by the provider screen's credentials.
  const credentialNames = routesAfter.map((route) => credential.id);
  expect(credentialNames).toContain(implementation.credentialId);
}, 20000);

test("the Import screen previews, applies and shows an empty re-diff", async () => {
  const user = userEvent.setup();
  const panel = await openUtility(user, "Import Hermes config");
  const config = [
    "delegation:",
    "  backends:",
    "    model_map:",
    "      options:",
    '        - name: "GLM"',
    '          description: "Implementation work"',
    '          provider: "openrouter"',
    '          model: "openrouter/zhipuai/glm-4.6"',
    "model:",
    '  default: "kimi-k2"',
    '  provider: "ollama-cloud"',
    '  base_url: "https://ollama.com/v1"',
    "mcp_servers:",
    "  laptop-shell:",
    '    type: "stdio"',
    '    command: ["bash", "/home/me/tools/serve.sh"]',
  ].join("\n");
  // user-event's parser chokes on brackets; a paste is what this is anyway.
  fireEvent.change(within(panel).getByLabelText("Hermes config.yaml"), {
    target: { value: config },
  });
  await user.click(within(panel).getByRole("button", { name: "Preview" }));
  await waitFor(() => {
    const routesList = within(panel).getByRole("list", {
      name: "Imported routes",
    });
    expect(within(routesList).getAllByRole("checkbox")).toHaveLength(2);
  });
  const routeChecks = within(panel).getAllByRole("checkbox", {
    name: /Import (GLM|default)$/,
  });
  expect(routeChecks).toHaveLength(2);
  for (const check of routeChecks)
    expect((check as HTMLInputElement).checked).toBe(true);
  // stdio server skipped with its command verbatim, never connected.
  const skipped = within(panel).getByRole("list", { name: "Skipped servers" });
  expect(within(skipped).getByText("runs on your machine")).not.toBeNull();
  expect(
    within(skipped).getByText("bash /home/me/tools/serve.sh"),
  ).not.toBeNull();

  await user.click(
    within(panel).getByRole("button", { name: /Apply selected/ }),
  );
  await waitFor(() => {
    const routes = screen.queryByRole("list", { name: "Imported routes" });
    expect(routes).not.toBeNull();
  });
  // Re-preview after the apply: an empty diff (everything unchanged).
  await waitFor(() => {
    const badges = within(panel).getAllByText("unchanged");
    expect(badges.length).toBe(2);
  });
  const stored = await api.routes();
  expect(stored.map((route) => route.name).sort()).toEqual(["GLM", "default"]);
  expect(stored.find((route) => route.name === "default")?.baseUrl).toBe(
    "https://ollama.com/v1",
  );
}, 20000);

test("the agents API saves and releases an agent's default route (T3)", async () => {
  const credential = await api.createCredential({
    provider: "openrouter",
    kind: "api_key",
    label: "OpenRouter",
    secret: "***",
  });
  const route = await api.createRoute({
    name: "picker-route",
    description: "Serves the agent's own turns",
    credentialId: credential.id,
    model: "openrouter/auto",
    params: {},
    fallbackRouteIds: [],
  });
  const created = await api.createAgent({
    name: "Picker agent",
    driver: "openai-compatible",
    model: "gpt-test",
    baseUrl: "https://api.example.com/v1",
    systemPrompt: "",
    playbook: "",
    tools: ["note_search", "note_read", "date"],
    defaultRouteId: route.id,
  });
  expect(created.defaultRouteId).toBe(route.id);
  const agents = await api.agents();
  expect(agents).toHaveLength(1);
  expect(agents[0].defaultRouteId).toBe(route.id);
  // Releasing: `null` sends the agent back to its legacy driver fields.
  const released = await api.updateAgent(created.id, { defaultRouteId: null });
  expect(released.defaultRouteId).toBeNull();
  expect(released.baseUrl).toBe("https://api.example.com/v1");
}, 20000);
