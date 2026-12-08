// @vitest-environment jsdom
import React from "react";
import { act } from "react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  AgentConfig,
  AgentKeyStatus,
  AgentToolId,
  ChatSession,
} from "../shared/types";
import {
  readLocation,
  writeLocation,
  type WorkspaceLocation,
} from "../src/navigation";
import { createDemoApi } from "../src/demo";
import { ApiError } from "../src/api-error";

/**
 * Task 9 — Agents surface UI (cards + editor + key status).
 *
 * The api module is mocked per test (vi.doMock + a fresh module registry) so
 * one suite can cover both real and demo mode. Navigation callbacks mirror the
 * App shell contract: onStateChange publishes the Agents selection into the
 * shared URL, onOpenChatSession opens `?surface=Chat&sessionId=<new>`.
 */

type ApiMock = {
  agents: ReturnType<typeof vi.fn>;
  createAgent: ReturnType<typeof vi.fn>;
  updateAgent: ReturnType<typeof vi.fn>;
  deleteAgent: ReturnType<typeof vi.fn>;
  agentKeys: ReturnType<typeof vi.fn>;
  createChatSession: ReturnType<typeof vi.fn>;
};

class TestApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public data?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let apiMock: ApiMock;
let demoMode = false;

beforeAll(() => {
  // Animate UI's SelectValue crossfades with the Web Animations API; jsdom has
  // no Element.animate. Keep the shim local to this suite.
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
});

beforeEach(() => {
  demoMode = false;
  window.history.replaceState({}, "", "/");
  apiMock = {
    agents: vi.fn().mockResolvedValue([]),
    createAgent: vi.fn(),
    updateAgent: vi.fn(),
    deleteAgent: vi.fn(),
    agentKeys: vi.fn().mockResolvedValue([]),
    createChatSession: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.resetModules();
  vi.restoreAllMocks();
});

/** Fresh Agents module wired to this test's api mock. */
async function loadAgents() {
  vi.resetModules();
  vi.doMock("../src/api", () => ({
    api: apiMock,
    ApiError: TestApiError,
    isDemo: demoMode,
  }));
  return (await import("../src/components/Agents")).Agents;
}

function agent(overrides: Partial<AgentConfig> = {}): AgentConfig {
  return {
    id: "agent-1",
    name: "Researcher",
    driver: "openai-compatible",
    model: "gpt-4o",
    baseUrl: "https://api.openai.com/v1",
    systemPrompt: "You research.",
    playbook: "",
    tools: ["note_search", "note_read"] as AgentToolId[],
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function keys(): AgentKeyStatus[] {
  return [
    {
      driver: "openai-compatible",
      env: "OPENAI_API_KEY",
      set: true,
      // A hostile/leaky payload: no env VALUE may ever reach the DOM.
      value: "sk-sentinel-secret",
    } as unknown as AgentKeyStatus,
    { driver: "hermes-cloud", env: "HERMES_TOKEN", set: false },
    { driver: "hermes-local", env: "HERMES_TOKEN", set: false },
  ];
}

function session(overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id: "session-new",
    agentId: "agent-1",
    agentName: "Researcher",
    driver: "openai-compatible",
    title: "Chat with Researcher",
    providerThreadId: null,
    createdAt: "2026-12-08T10:00:00.000Z",
    updatedAt: "2026-12-08T10:00:00.000Z",
    ...overrides,
  };
}

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * Stand-in for the App shell navigation contract: the shared URL owns the
 * Agents selection (`?surface=Agents&agentId=…`) and chat sessions open at
 * `?surface=Chat&sessionId=…`. Like the real shell, the URL is fed back as
 * props reactively — a harness that writes history without re-rendering hides
 * exactly the selection races this surface must survive.
 */
function Harness(props: {
  Agents: React.ComponentType<{
    initialAgentId?: string;
    onStateChange?: (patch: { agentId?: string }) => void;
    onOpenChatSession?: (sessionId: string) => void;
  }>;
}) {
  const { Agents } = props;
  const [location, setLocation] = React.useState<WorkspaceLocation>(() =>
    readLocation(new URL(window.location.href)),
  );
  const sync = () => setLocation(readLocation(new URL(window.location.href)));
  // Like the real shell, history navigation (Back/Forward, deep links) also
  // feeds the URL back as props.
  React.useEffect(() => {
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  return (
    <Agents
      initialAgentId={location.agentId}
      onStateChange={(patch) => {
        writeLocation(
          {
            ...readLocation(new URL(window.location.href)),
            surface: "Agents",
            ...patch,
          },
          true,
        );
        sync();
      }}
      onOpenChatSession={(sessionId) => {
        writeLocation({ surface: "Chat", sessionId });
        sync();
      }}
    />
  );
}

type User = ReturnType<typeof userEvent.setup>;

async function chooseSelect(user: User, label: string, option: string) {
  const trigger = screen.getByRole("combobox", { name: label });
  await waitFor(() =>
    expect((trigger as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(trigger);
  const item = await screen.findByRole("option", { name: option });
  item.focus();
  await user.keyboard("{Enter}");
  // jsdom never runs the CSS exit animation Radix's Presence waits for. Fire a
  // matching animationend event so the portal really unmounts and releases its
  // scroll lock/aria-hidden layer before the next accessible query.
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

test("renders agent cards from the api with name, driver badge, model and tool count", async () => {
  apiMock.agents.mockResolvedValue([
    agent(),
    agent({
      id: "agent-2",
      name: "Helper",
      driver: "hermes-cloud",
      model: "hermes-default",
      baseUrl: "",
      tools: ["date"] as AgentToolId[],
    }),
  ]);
  apiMock.agentKeys.mockResolvedValue(keys());
  const Agents = await loadAgents();
  render(<Harness Agents={Agents} />);
  await screen.findByText("Researcher");
  expect(screen.getByText("Helper")).toBeTruthy();
  // Driver badges.
  expect(screen.getByText("OpenAI-compatible")).toBeTruthy();
  expect(screen.getByText("Hermes cloud")).toBeTruthy();
  // Models.
  expect(screen.getByText("gpt-4o")).toBeTruthy();
  expect(screen.getByText("hermes-default")).toBeTruthy();
  // Tool counts (last-used is not tracked in v1 and must not be shown).
  expect(screen.getByText("2 tools")).toBeTruthy();
  expect(screen.getByText("1 tool")).toBeTruthy();
});

test("the editor creates an agent via the api and navigates to the new selection", async () => {
  // A server-shaped list whose post-mutation refresh is held back on purpose:
  // the selection effect must cope with that stale list while the create's
  // navigation echo is processed (the exact review race). The first read is
  // the mount load; every later read hangs until the test releases it.
  const serverAgents: AgentConfig[] = [];
  const staleRefresh = deferred<AgentConfig[]>();
  let agentReads = 0;
  apiMock.agents.mockImplementation(() => {
    agentReads += 1;
    return agentReads === 1
      ? Promise.resolve(serverAgents.map((a) => ({ ...a })))
      : staleRefresh.promise;
  });
  apiMock.agentKeys.mockResolvedValue(keys());
  const creation = deferred<AgentConfig>();
  apiMock.createAgent.mockReturnValue(creation.promise);
  const Agents = await loadAgents();
  render(<Harness Agents={Agents} />);
  await screen.findByText(/No agents yet/i);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "New agent" }));
  const dialog = await screen.findByRole("dialog", { name: "New agent" });
  await user.type(within(dialog).getByLabelText("Name"), "Researcher");
  await user.type(
    within(dialog).getByLabelText("Base URL"),
    "https://api.openai.com/v1",
  );
  await user.type(within(dialog).getByLabelText("Model"), "gpt-4o");
  await user.click(
    within(dialog).getByRole("checkbox", { name: "Search notes" }),
  );
  await user.click(within(dialog).getByRole("button", { name: "Save agent" }));
  await waitFor(() =>
    expect(apiMock.createAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Researcher",
        driver: "openai-compatible",
        model: "gpt-4o",
        baseUrl: "https://api.openai.com/v1",
        tools: ["note_search"],
      }),
    ),
  );
  // The response lands WHILE the shell has already echoed the new selection
  // back through initialAgentId and the agent list is still stale. The editor
  // must survive its own navigation: it may not close itself and clear the
  // URL by judging the new id against the stale list.
  await act(async () => {
    serverAgents.push(agent({ id: "agent-new" }));
    creation.resolve(agent({ id: "agent-new" }));
  });
  // Creating navigates the shared URL to the new agent's selection.
  await waitFor(() =>
    expect(window.location.search).toBe("?surface=Agents&agentId=agent-new"),
  );
  expect(
    await screen.findByRole("dialog", { name: "Edit agent" }),
  ).toBeTruthy();
  expect(screen.getByText("Researcher")).toBeTruthy();
  // The late authoritative refresh may not disturb the editor either.
  await act(async () => {
    staleRefresh.resolve(serverAgents.map((a) => ({ ...a })));
  });
  expect(screen.queryByRole("dialog", { name: "Edit agent" })).toBeTruthy();
  expect(window.location.search).toBe("?surface=Agents&agentId=agent-new");
});

test("key status shows set/not set and never an env value", async () => {
  apiMock.agents.mockResolvedValue([agent()]);
  apiMock.agentKeys.mockResolvedValue(keys());
  const Agents = await loadAgents();
  render(<Harness Agents={Agents} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Edit" }));
  const dialog = await screen.findByRole("dialog", { name: "Edit agent" });
  // Read-only set/unset status per driver.
  expect(within(dialog).getByText("Key set")).toBeTruthy();
  expect(within(dialog).getAllByText("Key not set")).toHaveLength(2);
  // Never an env value (and never the env name, strictly read).
  const rendered = document.body.textContent ?? "";
  expect(rendered).not.toContain("sk-sentinel-secret");
  expect(rendered).not.toContain("OPENAI_API_KEY");
  expect(rendered).not.toContain("HERMES_TOKEN");
});

test("switching the driver to openai-compatible with an empty baseUrl disables save; baseUrl is shown only for openai-compatible", async () => {
  apiMock.agents.mockResolvedValue([
    agent({
      id: "agent-hermes",
      name: "Local helper",
      driver: "hermes-local",
      model: "hermes-default",
      baseUrl: "",
      tools: [],
    }),
  ]);
  apiMock.agentKeys.mockResolvedValue(keys());
  apiMock.updateAgent.mockResolvedValue(
    agent({
      id: "agent-hermes",
      name: "Local helper",
      driver: "openai-compatible",
      baseUrl: "https://api.example.com/v1",
    }),
  );
  const Agents = await loadAgents();
  render(<Harness Agents={Agents} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Edit" }));
  const dialog = await screen.findByRole("dialog", { name: "Edit agent" });
  // baseUrl is shown only for openai-compatible.
  expect(within(dialog).queryByLabelText("Base URL")).toBeNull();
  await chooseSelect(user, "Driver", "OpenAI-compatible");
  const baseUrl = within(dialog).getByLabelText("Base URL");
  const save = within(dialog).getByRole("button", {
    name: "Save agent",
  }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  await user.type(baseUrl, "https://api.example.com/v1");
  expect(save.disabled).toBe(false);
  await user.click(save);
  await waitFor(() =>
    expect(apiMock.updateAgent).toHaveBeenCalledWith(
      "agent-hermes",
      expect.objectContaining({
        driver: "openai-compatible",
        baseUrl: "https://api.example.com/v1",
      }),
    ),
  );
});

test("Duplicate creates a copy via the api and navigates to it", async () => {
  // Same stale-refresh gate as the create test: the navigation echo must not
  // judge the copy's id against the pre-duplicate list.
  const serverAgents: AgentConfig[] = [agent()];
  const staleRefresh = deferred<AgentConfig[]>();
  let agentReads = 0;
  apiMock.agents.mockImplementation(() => {
    agentReads += 1;
    return agentReads === 1
      ? Promise.resolve(serverAgents.map((a) => ({ ...a })))
      : staleRefresh.promise;
  });
  apiMock.agentKeys.mockResolvedValue(keys());
  const creation = deferred<AgentConfig>();
  apiMock.createAgent.mockReturnValue(creation.promise);
  const Agents = await loadAgents();
  render(<Harness Agents={Agents} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Edit" }));
  const dialog = await screen.findByRole("dialog", { name: "Edit agent" });
  await user.click(within(dialog).getByRole("button", { name: "Duplicate" }));
  await waitFor(() =>
    expect(apiMock.createAgent).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Researcher copy" }),
    ),
  );
  // Deferred like the create: the editor must survive its own navigation and
  // switch to the copy instead of closing against the stale agent list.
  await act(async () => {
    serverAgents.push(agent({ id: "agent-copy", name: "Researcher copy" }));
    creation.resolve(agent({ id: "agent-copy", name: "Researcher copy" }));
  });
  await waitFor(() =>
    expect(window.location.search).toBe("?surface=Agents&agentId=agent-copy"),
  );
  expect(
    await screen.findByRole("dialog", { name: "Edit agent" }),
  ).toBeTruthy();
  await act(async () => {
    staleRefresh.resolve(serverAgents.map((a) => ({ ...a })));
  });
  expect(window.location.search).toBe("?surface=Agents&agentId=agent-copy");
});

test("Delete confirms first and a 409 surfaces the has-sessions dialog with a force option", async () => {
  apiMock.agents.mockResolvedValue([agent()]);
  apiMock.agentKeys.mockResolvedValue(keys());
  apiMock.deleteAgent
    .mockRejectedValueOnce(
      new TestApiError(409, "Agent still has chat sessions", {
        error: "Agent still has chat sessions",
        code: "agent-in-use",
      }),
    )
    .mockResolvedValueOnce({ id: "agent-1" });
  const Agents = await loadAgents();
  render(<Harness Agents={Agents} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Edit" }));
  const dialog = await screen.findByRole("dialog", { name: "Edit agent" });
  await user.click(within(dialog).getByRole("button", { name: "Delete" }));
  // Deletes confirm first; cancelling keeps the agent untouched.
  const confirm = await screen.findByRole("alertdialog");
  expect(confirm.textContent).toContain("Delete agent");
  await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(apiMock.deleteAgent).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole("button", { name: "Delete" }));
  const confirmAgain = await screen.findByRole("alertdialog");
  await user.click(
    within(confirmAgain).getByRole("button", { name: "Delete agent" }),
  );
  // 409 from the server surfaces the "has sessions" dialog with a force option.
  const sessions = await screen.findByRole("alertdialog");
  expect(sessions.textContent).toContain("Agent still has chat sessions");
  expect(
    within(sessions).getByRole("button", { name: "Delete agent and sessions" }),
  ).toBeTruthy();
  await user.click(
    within(sessions).getByRole("button", { name: "Delete agent and sessions" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(apiMock.deleteAgent).toHaveBeenNthCalledWith(1, "agent-1", false);
  expect(apiMock.deleteAgent).toHaveBeenNthCalledWith(2, "agent-1", true);
});

test("New session creates a chat session and navigates to ?surface=Chat&sessionId=<new>", async () => {
  apiMock.agents.mockResolvedValue([agent()]);
  apiMock.agentKeys.mockResolvedValue(keys());
  apiMock.createChatSession.mockResolvedValue(session());
  const Agents = await loadAgents();
  render(<Harness Agents={Agents} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "New session" }));
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-1",
    }),
  );
  await waitFor(() =>
    expect(window.location.search).toBe("?surface=Chat&sessionId=session-new"),
  );
});

test("demo mode suppresses key-not-set warnings so the demo does not nag", async () => {
  demoMode = true;
  apiMock.agents.mockResolvedValue([agent()]);
  apiMock.agentKeys.mockResolvedValue(
    keys().map((entry) => ({ ...entry, set: false })),
  );
  const Agents = await loadAgents();
  render(<Harness Agents={Agents} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Edit" }));
  const dialog = await screen.findByRole("dialog", { name: "Edit agent" });
  expect(within(dialog).queryByText(/not set/i)).toBeNull();
  expect(screen.queryByText(/not set/i)).toBeNull();
  expect(within(dialog).getAllByText(/no key needed in demo/i)).toHaveLength(3);
});

test("a late New session response never pulls the user out of the surface they moved to", async () => {
  apiMock.agents.mockResolvedValue([agent()]);
  apiMock.agentKeys.mockResolvedValue(keys());
  const created = deferred<ChatSession>();
  apiMock.createChatSession.mockReturnValue(created.promise);
  const Agents = await loadAgents();
  const view = render(<Harness Agents={Agents} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "New session" }));
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-1",
    }),
  );
  // The user leaves the Agents surface (its mount is retired) while the
  // session creation is still in flight.
  view.unmount();
  await act(async () => {
    created.resolve(session());
  });
  // The session exists, but the stale response may not navigate anywhere.
  expect(window.location.search).toBe("");
});

test("edits made while a save is pending are never overwritten by its response", async () => {
  apiMock.agents.mockResolvedValue([agent()]);
  apiMock.agentKeys.mockResolvedValue(keys());
  const update = deferred<AgentConfig>();
  apiMock.updateAgent.mockReturnValue(update.promise);
  const Agents = await loadAgents();
  render(<Harness Agents={Agents} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Edit" }));
  const dialog = await screen.findByRole("dialog", { name: "Edit agent" });
  const name = within(dialog).getByLabelText("Name");
  await user.clear(name);
  await user.type(name, "First");
  await user.click(within(dialog).getByRole("button", { name: "Save agent" }));
  await waitFor(() => expect(apiMock.updateAgent).toHaveBeenCalled());
  // A second thought arrives while the request is still in flight.
  await user.clear(name);
  await user.type(name, "Second thought");
  await act(async () => {
    update.resolve(agent({ id: "agent-1", name: "First" }));
  });
  // The response echoes the FIRST payload; the later edits win.
  expect(
    (within(dialog).getByLabelText("Name") as HTMLInputElement).value,
  ).toBe("Second thought");
});

test("cancelling the editor while a save is pending stays cancelled", async () => {
  apiMock.agents.mockResolvedValue([agent()]);
  apiMock.agentKeys.mockResolvedValue(keys());
  const update = deferred<AgentConfig>();
  apiMock.updateAgent.mockReturnValue(update.promise);
  const Agents = await loadAgents();
  render(<Harness Agents={Agents} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Edit" }));
  const dialog = await screen.findByRole("dialog", { name: "Edit agent" });
  await user.click(within(dialog).getByRole("button", { name: "Save agent" }));
  await waitFor(() => expect(apiMock.updateAgent).toHaveBeenCalled());
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await act(async () => {
    update.resolve(agent({ id: "agent-1", name: "First" }));
  });
  // The stale response may neither reopen the editor nor re-select the agent.
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(window.location.search).toBe("?surface=Agents");
});

test("a missing selection clears once the last load settles, even when an older response lands after a newer one", async () => {
  // Every list read is a separately controlled promise, so two refreshes can
  // overlap and settle newest-first: the older response is superseded (it
  // updates no state) yet its settlement must still lift the rejection
  // barrier. A ref-only barrier hangs here forever.
  const listResolvers: Array<(list: AgentConfig[]) => void> = [];
  apiMock.agents.mockImplementation(
    () =>
      new Promise<AgentConfig[]>((resolve) => {
        listResolvers.push(resolve);
      }),
  );
  apiMock.agentKeys.mockResolvedValue(keys());
  apiMock.updateAgent.mockResolvedValue(agent({ id: "agent-1" }));
  const Agents = await loadAgents();
  render(<Harness Agents={Agents} />);
  // Mount load.
  await act(async () => {
    listResolvers.shift()!([agent()]);
  });
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Edit" }));
  const dialog = await screen.findByRole("dialog", { name: "Edit agent" });
  // Two mutations whose completions each launch a refresh (older A, newer B).
  await user.click(within(dialog).getByRole("button", { name: "Save agent" }));
  await waitFor(() => expect(apiMock.updateAgent).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(
      (
        within(dialog).getByRole("button", {
          name: "Save agent",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  await user.click(within(dialog).getByRole("button", { name: "Save agent" }));
  await waitFor(() => expect(apiMock.updateAgent).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(listResolvers).toHaveLength(2));
  // History navigation to a selection that exists nowhere: while loads are in
  // flight the rejection defers, keeping the current editor.
  await act(async () => {
    window.history.pushState({}, "", "?surface=Agents&agentId=agent-missing");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(window.location.search).toBe("?surface=Agents&agentId=agent-missing");
  expect(screen.queryByRole("dialog", { name: "Edit agent" })).toBeTruthy();
  // Newest refresh settles FIRST and applies its list; rejection stays
  // deferred because the older request is still pending.
  await act(async () => {
    listResolvers[1]([agent()]);
  });
  expect(window.location.search).toBe("?surface=Agents&agentId=agent-missing");
  expect(screen.queryByRole("dialog", { name: "Edit agent" })).toBeTruthy();
  // The OLDER response settles last and is superseded (no state update), but
  // the barrier must lift anyway: the missing selection clears and the
  // previous editor must not remain selected.
  await act(async () => {
    listResolvers[0]([agent()]);
  });
  await waitFor(() => expect(window.location.search).toBe("?surface=Agents"));
  // The editor closes with its exit transition; wait for it to unmount.
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("the demo api's 409 contract surfaces the force-delete dialog (demo errors are real ApiErrors)", async () => {
  // The real demo api, not a mock: this pins the error-contract parity —
  // demo failures must satisfy `instanceof ApiError` exactly like HTTP ones.
  const data = new Map<string, string>();
  const demo = createDemoApi({
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  });
  vi.resetModules();
  vi.doMock("../src/api", () => ({
    api: demo,
    ApiError,
    isDemo: true,
  }));
  const Agents = (await import("../src/components/Agents")).Agents;
  render(<Harness Agents={Agents} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Edit" }));
  const dialog = await screen.findByRole("dialog", { name: "Edit agent" });
  await user.click(within(dialog).getByRole("button", { name: "Delete" }));
  const confirm = await screen.findByRole("alertdialog");
  await user.click(
    within(confirm).getByRole("button", { name: "Delete agent" }),
  );
  // The demo's 409 is a real ApiError, so the has-sessions force dialog
  // appears exactly as in HTTP mode (it never did with plain errors).
  const sessions = await screen.findByRole("alertdialog");
  expect(sessions.textContent).toContain("Agent still has chat sessions");
  await user.click(
    within(sessions).getByRole("button", { name: "Delete agent and sessions" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  // Demo deletion produces trash entries with the same observable semantics.
  const trash = await demo.trashList();
  expect(
    trash.some((entry) => (entry as { kind?: string }).kind === "chat-session"),
  ).toBe(true);
});
