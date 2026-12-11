// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  AgentConfig,
  AgentDriver,
  AgentKeyStatus,
  AgentToolId,
  ChatMessage,
  ChatSession,
  ChatSessionDetail,
  ChatTurnResponse,
} from "../shared/types";
import { readLocation, writeLocation } from "../src/navigation";

/**
 * Task 10 — Chat surface (rail, thread, composer, answer cards).
 *
 * The api module is mocked per test (vi.doMock + a fresh module registry) so
 * one suite can cover both real and demo mode. The Harness mirrors the App
 * shell contract: `initialSessionId` comes from the shared URL, `onStateChange`
 * publishes the Chat selection into it, `openNote` is the Notes navigation a
 * source chip triggers.
 */
type ApiMock = {
  chatSessions: ReturnType<typeof vi.fn>;
  createChatSession: ReturnType<typeof vi.fn>;
  chatSession: ReturnType<typeof vi.fn>;
  updateChatSession: ReturnType<typeof vi.fn>;
  deleteChatSession: ReturnType<typeof vi.fn>;
  createChatTurn: ReturnType<typeof vi.fn>;
  agents: ReturnType<typeof vi.fn>;
  agentKeys: ReturnType<typeof vi.fn>;
  updateAgent: ReturnType<typeof vi.fn>;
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
/** Simulates a phone/overlay viewport for the rail responsiveness tests. */
let phoneViewport = false;

beforeAll(() => {
  // Animate UI's dialog primitives animate with the Web Animations API; jsdom
  // has no Element.animate. Keep the shim local to this suite.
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
  phoneViewport = false;
  // Viewport detection drives the rail's overlay mode; keep it test-driven.
  window.matchMedia = ((query: string) => ({
    matches: phoneViewport && /max-width:\s*(1279|767)/.test(query),
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() {
      return false;
    },
  })) as unknown as typeof window.matchMedia;
  window.history.replaceState({}, "", "/?surface=Chat");
  apiMock = {
    chatSessions: vi.fn().mockResolvedValue([]),
    createChatSession: vi.fn(),
    chatSession: vi.fn(),
    updateChatSession: vi.fn(),
    deleteChatSession: vi.fn(),
    createChatTurn: vi.fn(),
    agents: vi.fn().mockResolvedValue([agent()]),
    agentKeys: vi.fn().mockResolvedValue([
      { driver: "openai-compatible", env: "OPENAI_API_KEY", set: true },
      { driver: "hermes-cloud", env: "HERMES_TOKEN", set: true },
      { driver: "hermes-local", env: "HERMES_TOKEN", set: true },
    ] as AgentKeyStatus[]),
    updateAgent: vi
      .fn()
      .mockImplementation(
        async (_id: string, changes: Partial<AgentConfig>) => ({
          ...agent(),
          ...changes,
        }),
      ),
  };
});

afterEach(() => {
  cleanup();
  vi.resetModules();
  vi.restoreAllMocks();
});

/** Fresh Chat module wired to this test's api mock. */
async function loadChat() {
  vi.resetModules();
  vi.doMock("../src/api", () => ({
    api: apiMock,
    ApiError: TestApiError,
    isDemo: demoMode,
  }));
  return (await import("../src/components/Chat")).Chat;
}

type ChatComponent = React.ComponentType<{
  initialSessionId?: string;
  onStateChange?: (patch: { sessionId?: string }) => void;
  openNote?: (path: string) => void;
}>;

/**
 * Stand-in for the App shell navigation contract: the shared URL owns the Chat
 * selection (`?surface=Chat&sessionId=…`) and source chips open notes.
 */
function Harness(props: {
  Chat: ChatComponent;
  openNote?: (path: string) => void;
}) {
  const { Chat, openNote } = props;
  const location = readLocation(new URL(window.location.href));
  return (
    <Chat
      initialSessionId={location.sessionId}
      onStateChange={(patch) =>
        writeLocation(
          {
            ...readLocation(new URL(window.location.href)),
            surface: "Chat",
            ...patch,
          },
          true,
        )
      }
      openNote={openNote}
    />
  );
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
    tools: ["note_search"] as AgentToolId[],
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

function session(overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id: "session-a",
    agentId: "agent-1",
    agentName: "Researcher",
    driver: "openai-compatible",
    title: "Alpha notes",
    providerThreadId: null,
    createdAt: "2026-12-08T10:00:00.000Z",
    updatedAt: "2026-12-08T10:00:00.000Z",
    ...overrides,
  };
}

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "msg-1",
    role: "user",
    content: "Hello",
    model: null,
    toolEvents: [],
    clientTurnId: "turn-1",
    createdAt: "2026-12-08T10:00:00.000Z",
    ...overrides,
  };
}

function detail(
  target: ChatSession,
  messages: ChatMessage[],
): ChatSessionDetail {
  return { session: target, messages };
}

function turn(
  userContent: string,
  assistant: Partial<ChatMessage> = {},
): ChatTurnResponse {
  return {
    messages: [
      message({ id: "msg-user", role: "user", content: userContent }),
      message({
        id: "msg-assistant",
        role: "assistant",
        content: "The answer",
        model: "gpt-4o",
        ...assistant,
      }),
    ],
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type User = ReturnType<typeof userEvent.setup>;

async function openPicker(user: User) {
  const chip = await screen.findByRole("button", {
    name: "Agent: Researcher",
  });
  await user.click(chip);
  return await screen.findByRole("menu", { name: "Agent picker" });
}

function composerBox(): HTMLTextAreaElement {
  return screen.getByRole("textbox", {
    name: "Message",
  }) as HTMLTextAreaElement;
}

function sendButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
}

test("sending a message appends an optimistic user bubble and a Working… card, then the assistant answer card", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(detail(mine, []));
  const turnCall = deferred<ChatTurnResponse>();
  apiMock.createChatTurn.mockReturnValue(turnCall.promise);
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  await user.type(composerBox(), "Hello there");
  await user.click(sendButton());
  // Optimistic: the user bubble lands immediately and the card works.
  expect(screen.getByText("Hello there")).toBeTruthy();
  expect(screen.getByText("Working…")).toBeTruthy();
  expect(sendButton().disabled).toBe(true);
  expect(apiMock.createChatTurn).toHaveBeenCalledWith(
    "session-a",
    "Hello there",
    expect.any(String),
  );
  // No auto-title on an already titled session.
  expect(apiMock.updateChatSession).not.toHaveBeenCalled();
  turnCall.resolve(turn("Hello there", { content: "The answer" }));
  await screen.findByText("The answer");
  expect(screen.queryByText("Working…")).toBeNull();
  // The card's model label header.
  expect(within(screen.getByRole("article")).getByText("gpt-4o")).toBeTruthy();
  expect(screen.getAllByText("Hello there")).toHaveLength(1);
});

test("answer cards render markdown with a code header + copy button and overflow-safe tables", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(
    detail(mine, [
      message({
        id: "msg-md",
        role: "assistant",
        model: "gpt-4o",
        content:
          "Intro.\n\n```ts\nconst x = 1;\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nThis is ~~gone~~ text.",
      }),
    ]),
  );
  const user = userEvent.setup();
  // userEvent.setup() installs its own clipboard stub; override after it.
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  const card = await screen.findByRole("article");
  // Code block: header with language + copy button.
  expect(within(card).getByText("ts")).toBeTruthy();
  const copy = within(card).getByRole("button", { name: "Copy code" });
  // Table is wrapped for overflow-x scrolling.
  const table = within(card).getByRole("table");
  expect(table.parentElement?.classList.contains("chat-table-wrap")).toBe(true);
  // remark-gfm renders strikethrough instead of literal tildes.
  expect(within(card).getByText("gone").tagName).toBe("DEL");
  expect(card.textContent).not.toContain("~~");
  await user.click(copy);
  await waitFor(() =>
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("const x = 1"),
    ),
  );
});

test("source chips come only from toolEvents sources — a path in reply text never becomes a chip", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(
    detail(mine, [
      message({
        id: "msg-fake",
        role: "assistant",
        content: "Check Notes/ghost-path.md for the answer.",
        toolEvents: [],
      }),
      message({
        id: "msg-real",
        role: "assistant",
        content: "Answer with Notes/also-real.md path text.",
        toolEvents: [
          {
            tool: "note_search",
            input: { query: "welcome" },
            summary: "Found 1 note",
            sources: [{ path: "Notes/Welcome.md", label: "Welcome note" }],
          },
        ],
      }),
    ]),
  );
  const openNote = vi.fn();
  const Chat = await loadChat();
  render(<Harness Chat={Chat} openNote={openNote} />);
  const cards = await screen.findAllByRole("article");
  expect(cards).toHaveLength(2);
  // No tool events: no chips row at all, and the reply-text path is not a chip.
  expect(within(cards[0]).queryByRole("group", { name: "Sources" })).toBeNull();
  expect(within(cards[0]).queryByRole("button")).toBeNull();
  // The tool event's source becomes exactly one chip; the path echoed in the
  // reply text still does not.
  const sources = within(cards[1]).getByRole("group", { name: "Sources" });
  expect(within(sources).getAllByRole("button")).toHaveLength(1);
  const chip = within(sources).getByRole("button", { name: "Welcome note" });
  expect(
    within(cards[1]).queryByRole("button", { name: /also-real/ }),
  ).toBeNull();
  const user = userEvent.setup();
  await user.click(chip);
  expect(openNote).toHaveBeenCalledWith("Notes/Welcome.md");
});

test("the session rail groups and orders sessions by Today / Yesterday / Previous 7 days", async () => {
  const now = new Date();
  const atHour = (dayOffset: number, hour: number) =>
    new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + dayOffset,
      hour,
      0,
      0,
    ).toISOString();
  const daysAgo = (days: number) =>
    new Date(Date.now() - days * 86400000).toISOString();
  // Deliberately scrambled server order; grouping re-orders them.
  apiMock.chatSessions.mockResolvedValue([
    session({
      id: "s-week",
      title: "Week ago",
      updatedAt: daysAgo(3),
    }),
    session({
      id: "s-today-late",
      title: "Today later",
      updatedAt: atHour(0, 15),
    }),
    session({ id: "s-old", title: "Long ago", updatedAt: daysAgo(10) }),
    session({
      id: "s-yesterday",
      title: "Yesterday one",
      updatedAt: atHour(-1, 12),
    }),
    session({
      id: "s-today-early",
      title: "Today earlier",
      updatedAt: atHour(0, 9),
    }),
  ]);
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  const rail = await screen.findByRole("complementary", { name: "Sessions" });
  expect(
    within(rail)
      .getAllByRole("heading")
      .map((node) => node.textContent),
  ).toEqual(["Today", "Yesterday", "Previous 7 days", "Older"]);
  const titles = within(rail)
    .getAllByRole("button", {
      name: /^(Today later|Today earlier|Yesterday one|Week ago|Long ago)$/,
    })
    .map((row) => row.getAttribute("aria-label"));
  expect(titles).toEqual([
    "Today later",
    "Today earlier",
    "Yesterday one",
    "Week ago",
    "Long ago",
  ]);
  // Search narrows the grouped list to matching rows.
  const user = userEvent.setup();
  await user.type(
    screen.getByRole("textbox", { name: "Search sessions" }),
    "yesterday",
  );
  expect(
    within(rail).getAllByRole("button", {
      name: /^(Today later|Today earlier|Yesterday one|Week ago|Long ago)$/,
    }),
  ).toHaveLength(1);
  expect(
    within(rail).getByRole("button", { name: "Yesterday one" }),
  ).toBeTruthy();
});

test("rename calls updateChatSession and updates the rail row", async () => {
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(detail(mine, []));
  apiMock.updateChatSession.mockResolvedValue({
    ...mine,
    title: "Renamed roadmap",
  });
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("button", { name: "Alpha notes" });
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", { name: "Session actions for Alpha notes" }),
  );
  const menu = screen.getByRole("menu", { name: "Session actions" });
  await user.click(within(menu).getByRole("menuitem", { name: "Rename" }));
  const dialog = await screen.findByRole("dialog", { name: "Rename session" });
  const input = within(dialog).getByRole("textbox", {
    name: "Session title",
  }) as HTMLInputElement;
  await user.clear(input);
  await user.type(input, "Renamed roadmap");
  await user.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(apiMock.updateChatSession).toHaveBeenCalledWith("session-a", {
      title: "Renamed roadmap",
    }),
  );
  await screen.findByRole("button", { name: "Renamed roadmap" });
});

test("delete confirms first, calls deleteChatSession, removes the row and clears the selection", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(detail(mine, []));
  apiMock.deleteChatSession.mockResolvedValue({ id: "session-a" });
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("button", { name: "Alpha notes" });
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", { name: "Session actions for Alpha notes" }),
  );
  const menu = screen.getByRole("menu", { name: "Session actions" });
  await user.click(within(menu).getByRole("menuitem", { name: "Delete" }));
  // Deletes confirm first; cancelling leaves everything untouched.
  const confirm = await screen.findByRole("alertdialog");
  expect(confirm.textContent).toContain("Delete session");
  await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(apiMock.deleteChatSession).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole("button", { name: "Session actions for Alpha notes" }),
  );
  await user.click(
    within(screen.getByRole("menu", { name: "Session actions" })).getByRole(
      "menuitem",
      { name: "Delete" },
    ),
  );
  const confirmAgain = await screen.findByRole("alertdialog");
  await user.click(
    within(confirmAgain).getByRole("button", { name: "Delete session" }),
  );
  await waitFor(() =>
    expect(apiMock.deleteChatSession).toHaveBeenCalledWith("session-a"),
  );
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Alpha notes" })).toBeNull(),
  );
  // The deleted session was selected: selection clears back to bare Chat.
  await waitFor(() => expect(window.location.search).toBe("?surface=Chat"));
});

test("the agent picker marks a different-driver agent 'Starts a new session' and starts one", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(
    detail(mine, [message({ content: "Alpha thread" })]),
  );
  apiMock.agents.mockResolvedValue([
    agent(),
    agent({
      id: "agent-2",
      name: "Bard",
      driver: "hermes-cloud" as AgentDriver,
      model: "hermes-default",
      baseUrl: "",
    }),
  ]);
  apiMock.createChatSession.mockResolvedValue(
    session({
      id: "session-new",
      agentId: "agent-2",
      agentName: "Bard",
      driver: "hermes-cloud",
      title: "",
    }),
  );
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByText("Alpha thread");
  const user = userEvent.setup();
  const menu = await openPicker(user);
  const options = within(menu).getAllByRole("menuitem");
  expect(options).toHaveLength(2);
  // Same driver as the open session: switch is in place, no hint.
  expect(within(options[0]).queryByText("Starts a new session")).toBeNull();
  // A different-driver agent says "Starts a new session" and does it.
  expect(within(options[1]).getByText("Starts a new session")).toBeTruthy();
  await user.click(options[1]);
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-2",
    }),
  );
  // Selection change A→B: URL moves to the new session and the thread resets.
  await waitFor(() =>
    expect(window.location.search).toBe("?surface=Chat&sessionId=session-new"),
  );
  await waitFor(() => expect(screen.queryByText("Alpha thread")).toBeNull());
  expect(screen.getByText(/Ask your agent anything/)).toBeTruthy();
});

test("the composer is disabled while a turn is pending", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(detail(mine, []));
  const turnCall = deferred<ChatTurnResponse>();
  apiMock.createChatTurn.mockReturnValue(turnCall.promise);
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  await user.type(composerBox(), "First question");
  await user.click(sendButton());
  expect(screen.getByText("Working…")).toBeTruthy();
  await user.type(composerBox(), "second question");
  expect(sendButton().disabled).toBe(true);
  await user.keyboard("{Enter}");
  expect(apiMock.createChatTurn).toHaveBeenCalledTimes(1);
  turnCall.resolve(turn("First question"));
  await screen.findByText("The answer");
  expect(sendButton().disabled).toBe(false);
});

test("Enter sends, Shift+Enter inserts a newline instead", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(detail(mine, []));
  apiMock.createChatTurn.mockResolvedValue(turn("Line one\nLine two"));
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  const box = composerBox();
  await user.type(box, "Line one{Shift>}{Enter}{/Shift}Line two");
  expect(box.value).toBe("Line one\nLine two");
  expect(apiMock.createChatTurn).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  await waitFor(() =>
    expect(apiMock.createChatTurn).toHaveBeenCalledWith(
      "session-a",
      "Line one\nLine two",
      expect.any(String),
    ),
  );
});

test("an unresolvable URL sessionId clears the selection back to bare Chat", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=ghost-session");
  apiMock.chatSessions.mockResolvedValue([session()]);
  apiMock.chatSession.mockRejectedValue(
    new TestApiError(404, "Session not found"),
  );
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await waitFor(() =>
    expect(apiMock.chatSession).toHaveBeenCalledWith("ghost-session"),
  );
  await waitFor(() => expect(window.location.search).toBe("?surface=Chat"));
  expect(screen.getByText(/Ask your agent anything/)).toBeTruthy();
  // Bare Chat keeps the composer ready.
  expect(composerBox()).toBeTruthy();
});

test("clicking another session in the rail switches A→B (thread, selection and URL)", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const alpha = session();
  const beta = session({
    id: "session-b",
    title: "Beta notes",
    agentName: "Helper",
  });
  apiMock.chatSessions.mockResolvedValue([alpha, beta]);
  apiMock.chatSession.mockImplementation(async (id: string) =>
    id === "session-a"
      ? detail(alpha, [message({ content: "Alpha thread" })])
      : detail(beta, [message({ content: "Beta thread" })]),
  );
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByText("Alpha thread");
  const alphaRow = screen.getByRole("button", { name: "Alpha notes" });
  expect(alphaRow.getAttribute("aria-current")).toBe("true");
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Beta notes" }));
  await waitFor(() =>
    expect(apiMock.chatSession).toHaveBeenCalledWith("session-b"),
  );
  await screen.findByText("Beta thread");
  expect(screen.queryByText("Alpha thread")).toBeNull();
  await waitFor(() =>
    expect(window.location.search).toBe("?surface=Chat&sessionId=session-b"),
  );
  expect(
    screen
      .getByRole("button", { name: "Beta notes" })
      .getAttribute("aria-current"),
  ).toBe("true");
  expect(
    screen
      .getByRole("button", { name: "Alpha notes" })
      .getAttribute("aria-current"),
  ).toBeNull();
});

test("a failed turn renders the error card with Retry and a retry re-sends the same clientTurnId without resume", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(detail(mine, []));
  apiMock.createChatTurn
    .mockRejectedValueOnce(new TestApiError(502, "Driver failed to run"))
    .mockResolvedValueOnce(
      turn("Hello there", { content: "Recovered answer" }),
    );
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  await user.type(composerBox(), "Hello there");
  await user.click(sendButton());
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Driver failed to run");
  expect(screen.getByText("Hello there")).toBeTruthy();
  const retry = within(alert).getByRole("button", { name: "Retry" });
  await user.click(retry);
  await screen.findByText("Recovered answer");
  expect(apiMock.createChatTurn).toHaveBeenCalledTimes(2);
  // CHANGED (residual fix): the retry re-sends the SAME turn — identical
  // sessionId/message/clientTurnId — but WITHOUT `resume: true`. Resume
  // re-dispatched turns whose outcome was unknown and could double-send the
  // same message upstream; the plain retry lets the server's dedupe decide
  // (replay / outcome-unknown / dispatch-once).
  const [firstCall, secondCall] = apiMock.createChatTurn.mock.calls;
  expect(secondCall.slice(0, 3)).toEqual(firstCall.slice(0, 3));
  expect(secondCall[3]).toBeUndefined();
});

test("a turn timeout renders as a normal error card with Retry", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(detail(mine, []));
  apiMock.createChatTurn.mockRejectedValueOnce(
    new TestApiError(
      504,
      "The turn timed out. Retry to resume the same turn.",
      {
        code: "turn-timeout",
      },
    ),
  );
  apiMock.createChatTurn.mockResolvedValueOnce(
    turn("Hello there", { content: "Recovered answer" }),
  );
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  await user.type(composerBox(), "Hello there");
  await user.click(sendButton());
  // The deadline error is a normal error card: message + Retry (which
  // re-sends the same clientTurnId), not a session-boundary recovery card.
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("The turn timed out");
  const retry = within(alert).getByRole("button", { name: "Retry" });
  await user.click(retry);
  await screen.findByText("Recovered answer");
});

test("a 409 driver-drift failure explains a new session is required and recovers via Start new session", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(detail(mine, []));
  apiMock.createChatTurn.mockRejectedValue(
    new TestApiError(409, "Agent driver changed since the session started", {
      code: "driver-drift",
    }),
  );
  const created = session({ id: "session-new", title: "" });
  apiMock.createChatSession.mockResolvedValue(created);
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  await user.type(composerBox(), "Hello there");
  await user.click(sendButton());
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain(
    "Agent driver changed since the session started",
  );
  expect(alert.textContent).toContain("Continuing requires a new session.");
  // CHANGED (finding 6 ruling): driver drift is not endlessly retryable —
  // the card offers Start new session instead of Retry.
  expect(within(alert).queryByRole("button", { name: "Retry" })).toBeNull();
  const recover = within(alert).getByRole("button", {
    name: "Start new session",
  });
  await user.click(recover);
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-1",
    }),
  );
  // The failed message text is preserved in the composer, never lost.
  expect(composerBox().value).toBe("Hello there");
});

test("a provider-context-lost failure renders distinctly and recovers via Start new session", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(detail(mine, []));
  apiMock.createChatTurn.mockRejectedValue(
    new TestApiError(409, "provider context lost — continue in a new session", {
      code: "provider-context-lost",
    }),
  );
  const created = session({ id: "session-new", title: "" });
  apiMock.createChatSession.mockResolvedValue(created);
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  await user.type(composerBox(), "Hello there");
  await user.click(sendButton());
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain(
    "provider context lost — continue in a new session",
  );
  expect(within(alert).queryByRole("button", { name: "Retry" })).toBeNull();
  const recover = within(alert).getByRole("button", {
    name: "Start new session",
  });
  await user.click(recover);
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-1",
    }),
  );
  expect(composerBox().value).toBe("Hello there");
});

test("an outcome-unknown turn replaces Retry with the start-new-session recovery and carries the message into the composer", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(detail(mine, []));
  // The first send fails with an uncertain outcome; the plain Retry (no
  // resume marker) then gets the typed outcome-unknown answer from the
  // server's dedupe — the turn must not be dispatched again.
  apiMock.createChatTurn
    .mockRejectedValueOnce(new TestApiError(502, "Driver failed to run"))
    .mockRejectedValueOnce(
      new TestApiError(
        409,
        "This turn is in flight or its outcome is unknown. Retry to resume the same turn.",
        { code: "turn-outcome-unknown" },
      ),
    );
  const created = session({ id: "session-new", title: "" });
  apiMock.createChatSession.mockResolvedValue(created);
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  await user.type(composerBox(), "Hello there");
  await user.click(sendButton());
  const firstCard = await screen.findByRole("alert");
  await user.click(within(firstCard).getByRole("button", { name: "Retry" }));
  // CHANGED (residual fix): for an outcome-unknown turn the error card's
  // Retry becomes "Outcome unknown — start new session" (the driver-drift
  // recovery) — never a Retry that could double-send upstream.
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain("Outcome unknown"),
  );
  const card = screen.getByRole("alert");
  expect(within(card).queryByRole("button", { name: "Retry" })).toBeNull();
  const recover = within(card).getByRole("button", {
    name: "Start new session",
  });
  await user.click(recover);
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-1",
    }),
  );
  // The failed message goes back into the composer — it is never silently
  // re-sent into the new session.
  expect(composerBox().value).toBe("Hello there");
  expect(apiMock.createChatTurn).toHaveBeenCalledTimes(2);
});

test("a session load with an intent-only turn renders an Outcome unknown card with the start-new-session recovery", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(
    detail(mine, [
      // A completed turn stays an ordinary pair, marker-free.
      message({
        id: "msg-a1",
        role: "user",
        content: "First question",
        clientTurnId: "turn-a",
      }),
      message({
        id: "msg-a2",
        role: "assistant",
        content: "Answer A",
        model: "gpt-4o",
        clientTurnId: "turn-a",
      }),
      // An intent-only turn — a crash between intent-persist and dispatch.
      message({
        id: "msg-b1",
        role: "user",
        content: "Lost in the crash",
        clientTurnId: "turn-b",
      }),
    ]),
  );
  const created = session({ id: "session-new", title: "" });
  apiMock.createChatSession.mockResolvedValue(created);
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByText("Lost in the crash");
  expect(screen.getByText("Answer A")).toBeTruthy();
  // CHANGED (residual fix): the intent-only turn renders distinctly as an
  // Outcome unknown card — visibly recoverable — while the completed turn
  // stays an ordinary pair.
  const card = await screen.findByRole("alert");
  expect(card.textContent).toContain("Outcome unknown");
  expect(screen.getAllByRole("alert").length).toBe(1);
  const recover = within(card).getByRole("button", {
    name: "Start new session",
  });
  const user = userEvent.setup();
  await user.click(recover);
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-1",
    }),
  );
  // The same start-new-session action as driver drift: same agent and the
  // failed message carried into the composer — never silently re-sent.
  expect(composerBox().value).toBe("Lost in the crash");
  expect(apiMock.createChatTurn).not.toHaveBeenCalled();
});

test("the first send starts a session and auto-titles it from the first user message", async () => {
  apiMock.chatSessions.mockResolvedValue([]);
  const created = session({ id: "session-new", title: "" });
  apiMock.createChatSession.mockResolvedValue(created);
  apiMock.updateChatSession.mockResolvedValue({
    ...created,
    title: "What is the plan for the roadmap review",
  });
  apiMock.createChatTurn.mockResolvedValue(
    turn("What is the plan for the roadmap review next week please tell me"),
  );
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  await user.type(
    composerBox(),
    "What is the plan for the roadmap review next week please tell me",
  );
  await user.click(sendButton());
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-1",
    }),
  );
  await waitFor(() =>
    expect(apiMock.createChatTurn).toHaveBeenCalledWith(
      "session-new",
      "What is the plan for the roadmap review next week please tell me",
      expect.any(String),
    ),
  );
  // Auto-title is the first ~8 words of the first user message, set client-side.
  await waitFor(() =>
    expect(apiMock.updateChatSession).toHaveBeenCalledWith("session-new", {
      title: "What is the plan for the roadmap review",
    }),
  );
  await waitFor(() =>
    expect(window.location.search).toBe("?surface=Chat&sessionId=session-new"),
  );
  await screen.findByRole("button", {
    name: "What is the plan for the roadmap review",
  });
});

test("the agent picker warns when a driver key is unset, and demo mode suppresses the nag", async () => {
  apiMock.chatSessions.mockResolvedValue([]);
  apiMock.agentKeys.mockResolvedValue([
    { driver: "openai-compatible", env: "OPENAI_API_KEY", set: false },
    { driver: "hermes-cloud", env: "HERMES_TOKEN", set: false },
    { driver: "hermes-local", env: "HERMES_TOKEN", set: false },
  ] as AgentKeyStatus[]);
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  const menu = await openPicker(user);
  expect(within(menu).getAllByText(/key not set/i)).toHaveLength(1);
  // Demo mode never nags about credentials it does not need.
  cleanup();
  demoMode = true;
  const DemoChat = await loadChat();
  render(<Harness Chat={DemoChat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const demoMenu = await openPicker(user);
  expect(within(demoMenu).queryByText(/not set/i)).toBeNull();
  expect(within(demoMenu).getAllByText(/no key needed in demo/i)).toHaveLength(
    1,
  );
});

test("phone: the rail never traps — starts closed, closes after navigation, and Escape/close restore focus", async () => {
  phoneViewport = true;
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const alpha = session();
  const beta = session({
    id: "session-b",
    title: "Beta notes",
    agentName: "Helper",
  });
  apiMock.chatSessions.mockResolvedValue([alpha, beta]);
  apiMock.chatSession.mockImplementation(async (id: string) =>
    id === "session-a"
      ? detail(alpha, [message({ content: "Alpha thread" })])
      : detail(beta, [message({ content: "Beta thread" })]),
  );
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  // Overlay mode starts closed: a phone viewport is never covered by the rail.
  expect(screen.queryByRole("complementary", { name: "Sessions" })).toBeNull();
  await screen.findByText("Alpha thread");
  const user = userEvent.setup();
  // The toggle lives outside the rail, so it is always reachable.
  await user.click(screen.getByRole("button", { name: "Show sessions" }));
  const rail = await screen.findByRole("complementary", {
    name: "Sessions",
  });
  // An accessible close/back control exists inside the rail itself.
  await user.click(
    within(rail).getByRole("button", { name: "Close sessions" }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("complementary", { name: "Sessions" }),
    ).toBeNull(),
  );
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Show sessions" }),
    ),
  );
  // Session selection closes the overlay after navigation.
  await user.click(screen.getByRole("button", { name: "Show sessions" }));
  await user.click(await screen.findByRole("button", { name: "Beta notes" }));
  await screen.findByText("Beta thread");
  await waitFor(() =>
    expect(
      screen.queryByRole("complementary", { name: "Sessions" }),
    ).toBeNull(),
  );
  expect(window.location.search).toBe("?surface=Chat&sessionId=session-b");
  // Escape closes the overlay and returns focus to the toggle.
  await user.click(screen.getByRole("button", { name: "Show sessions" }));
  await screen.findByRole("complementary", { name: "Sessions" });
  await user.keyboard("{Escape}");
  await waitFor(() =>
    expect(
      screen.queryByRole("complementary", { name: "Sessions" }),
    ).toBeNull(),
  );
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Show sessions" }),
    ),
  );
  // New chat closes the overlay too.
  await user.click(screen.getByRole("button", { name: "Show sessions" }));
  await user.click(await screen.findByRole("button", { name: "New chat" }));
  await waitFor(() =>
    expect(
      screen.queryByRole("complementary", { name: "Sessions" }),
    ).toBeNull(),
  );
});

test("a failed turn is dismissed by New chat and sending works again", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  apiMock.chatSession.mockResolvedValue(detail(mine, []));
  apiMock.createChatSession.mockResolvedValue(
    session({ id: "session-new", agentId: "agent-1", title: "Second chat" }),
  );
  apiMock.createChatTurn
    .mockRejectedValueOnce(new TestApiError(502, "Driver failed to run"))
    .mockResolvedValueOnce(
      turn("second question", { content: "Recovered answer" }),
    );
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  await user.type(composerBox(), "first question");
  await user.click(sendButton());
  await screen.findByRole("alert");
  // Leaving the failed thread settles the failure: no stranded error card.
  await user.click(screen.getByRole("button", { name: "New chat" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  // …and sending works again; the composer is never permanently blocked.
  await user.type(composerBox(), "second question");
  expect(sendButton().disabled).toBe(false);
  await user.click(sendButton());
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-1",
    }),
  );
  await waitFor(() =>
    expect(apiMock.createChatTurn).toHaveBeenCalledWith(
      "session-new",
      "second question",
      expect.any(String),
    ),
  );
  await screen.findByText("Recovered answer");
});

test("a failed turn is dismissed when switching sessions and sending works there", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const alpha = session();
  const beta = session({
    id: "session-b",
    title: "Beta notes",
    agentName: "Helper",
  });
  apiMock.chatSessions.mockResolvedValue([alpha, beta]);
  apiMock.chatSession.mockImplementation(async (id: string) =>
    id === "session-a" ? detail(alpha, []) : detail(beta, []),
  );
  apiMock.createChatTurn
    .mockRejectedValueOnce(new TestApiError(502, "Driver failed to run"))
    .mockResolvedValueOnce(turn("hello Beta", { content: "Beta answer" }));
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  await user.type(composerBox(), "first question");
  await user.click(sendButton());
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Driver failed to run");
  await user.click(screen.getByRole("button", { name: "Beta notes" }));
  // Retry stays only on the failed session's thread; leaving settles it.
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  await user.type(composerBox(), "hello Beta");
  expect(sendButton().disabled).toBe(false);
  await user.click(sendButton());
  await waitFor(() =>
    expect(apiMock.createChatTurn).toHaveBeenCalledWith(
      "session-b",
      "hello Beta",
      expect.any(String),
    ),
  );
  await screen.findByText("Beta answer");
});

test("a slow picker session creation cannot hijack a newer selection", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const alpha = session();
  const beta = session({
    id: "session-b",
    title: "Beta notes",
    agentName: "Helper",
  });
  apiMock.chatSessions.mockResolvedValue([alpha, beta]);
  apiMock.chatSession.mockImplementation(async (id: string) =>
    id === "session-a"
      ? detail(alpha, [message({ content: "Alpha thread" })])
      : detail(beta, [message({ content: "Beta thread" })]),
  );
  apiMock.agents.mockResolvedValue([
    agent(),
    agent({
      id: "agent-2",
      name: "Bard",
      driver: "hermes-cloud" as AgentDriver,
      model: "hermes-default",
      baseUrl: "",
    }),
  ]);
  const creation = deferred<ChatSession>();
  apiMock.createChatSession.mockReturnValue(creation.promise);
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByText("Alpha thread");
  const user = userEvent.setup();
  const menu = await openPicker(user);
  await user.click(within(menu).getAllByRole("menuitem")[1]);
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-2",
    }),
  );
  // The user navigates to B while the creation is still in flight.
  await user.click(screen.getByRole("button", { name: "Beta notes" }));
  await screen.findByText("Beta thread");
  // Now the stale creation lands: it joins the rail list but must not adopt.
  await act(async () => {
    creation.resolve(
      session({
        id: "session-new",
        agentId: "agent-2",
        agentName: "Bard",
        driver: "hermes-cloud",
        title: "Switched chat",
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(window.location.search).toBe("?surface=Chat&sessionId=session-b");
  expect(screen.getByText("Beta thread")).toBeTruthy();
  expect(screen.queryByText(/Ask your agent anything/)).toBeNull();
  expect(screen.getByRole("button", { name: "Switched chat" })).toBeTruthy();
});

test("a stale 404 read cannot clear a newer selection", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=ghost-session");
  const mine = session();
  apiMock.chatSessions.mockResolvedValue([mine]);
  const ghost = deferred<ChatSessionDetail>();
  apiMock.chatSession.mockImplementation((id: string) =>
    id === "ghost-session" ? ghost.promise : Promise.resolve(detail(mine, [])),
  );
  apiMock.agents.mockResolvedValue([
    agent(),
    agent({
      id: "agent-2",
      name: "Bard",
      driver: "hermes-cloud" as AgentDriver,
      model: "hermes-default",
      baseUrl: "",
    }),
  ]);
  apiMock.createChatSession.mockResolvedValue(
    session({
      id: "session-new",
      agentId: "agent-2",
      agentName: "Bard",
      driver: "hermes-cloud",
      title: "Switched chat",
    }),
  );
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  // The ghost read is still in flight when the picker starts a new session.
  const user = userEvent.setup();
  const menu = await openPicker(user);
  await user.click(within(menu).getAllByRole("menuitem")[1]);
  await waitFor(() =>
    expect(window.location.search).toBe("?surface=Chat&sessionId=session-new"),
  );
  expect(screen.getByText(/Ask your agent anything/)).toBeTruthy();
  // Now the stale 404 lands: it must not clear the newer selection.
  await act(async () => {
    ghost.reject(new TestApiError(404, "Session not found"));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(window.location.search).toBe("?surface=Chat&sessionId=session-new");
  expect(screen.getByText(/Ask your agent anything/)).toBeTruthy();
});

test("a late rejection after leaving its session settles silently — no resurrected error card", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const alpha = session();
  const beta = session({
    id: "session-b",
    title: "Beta notes",
    agentName: "Helper",
  });
  apiMock.chatSessions.mockResolvedValue([alpha, beta]);
  apiMock.chatSession.mockImplementation(async (id: string) =>
    id === "session-a"
      ? // Plain historical messages (no clientTurnId): only intent-only turns
        // (clientTurnId, no assistant pair) get the Outcome unknown marker.
        detail(alpha, [
          message({ content: "Alpha thread", clientTurnId: null }),
        ])
      : detail(beta, [message({ content: "Beta thread", clientTurnId: null })]),
  );
  const slowTurn = deferred<ChatTurnResponse>();
  apiMock.createChatTurn
    .mockReturnValueOnce(slowTurn.promise)
    .mockResolvedValueOnce(turn("hello Beta", { content: "Beta answer" }))
    .mockResolvedValue(turn("back home", { content: "Back answer" }));
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByText("Alpha thread");
  const user = userEvent.setup();
  await user.type(composerBox(), "first question");
  await user.click(sendButton());
  await screen.findByText("Working…");
  // Leave while the turn is still running; the pending card goes with it.
  await user.click(screen.getByRole("button", { name: "Beta notes" }));
  await screen.findByText("Beta thread");
  expect(screen.queryByText("Working…")).toBeNull();
  // The late rejection lands after the user left: settled silently.
  await act(async () => {
    slowTurn.reject(new TestApiError(502, "Driver failed to run"));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(screen.queryByRole("alert")).toBeNull();
  // Sending works again on the session the user moved to.
  await user.type(composerBox(), "hello Beta");
  expect(sendButton().disabled).toBe(false);
  await user.click(sendButton());
  await screen.findByText("Beta answer");
  // Returning to the original session never resurrects the error card.
  await user.click(screen.getByRole("button", { name: "Alpha notes" }));
  await screen.findByText("Alpha thread");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText("Driver failed to run")).toBeNull();
  // …and sending there works too.
  await user.type(composerBox(), "back home");
  expect(sendButton().disabled).toBe(false);
  await user.click(sendButton());
  await screen.findByText("Back answer");
});

test("competing picker picks resolve B-then-C: the newest pick C wins", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const alpha = session();
  apiMock.chatSessions.mockResolvedValue([alpha]);
  apiMock.chatSession.mockResolvedValue(detail(alpha, []));
  apiMock.agents.mockResolvedValue([
    agent(),
    agent({
      id: "agent-2",
      name: "Bard",
      driver: "hermes-cloud" as AgentDriver,
      model: "hermes-default",
      baseUrl: "",
    }),
    agent({
      id: "agent-3",
      name: "Coda",
      driver: "hermes-local" as AgentDriver,
      model: "hermes-local-1",
      baseUrl: "",
    }),
  ]);
  const pickB = deferred<ChatSession>();
  const pickC = deferred<ChatSession>();
  apiMock.createChatSession.mockImplementation((input: { agentId: string }) =>
    input.agentId === "agent-2" ? pickB.promise : pickC.promise,
  );
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  const first = await openPicker(user);
  await user.click(within(first).getAllByRole("menuitem")[1]);
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-2",
    }),
  );
  // Pick C before B's creation has resolved.
  const second = await openPicker(user);
  await user.click(within(second).getAllByRole("menuitem")[2]);
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-3",
    }),
  );
  await act(async () => {
    pickB.resolve(
      session({
        id: "session-b-new",
        agentId: "agent-2",
        agentName: "Bard",
        driver: "hermes-cloud",
        title: "Bard chat",
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    pickC.resolve(
      session({
        id: "session-c-new",
        agentId: "agent-3",
        agentName: "Coda",
        driver: "hermes-local",
        title: "Coda chat",
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  // First response must not win: the newest pick owns the selection.
  expect(window.location.search).toBe("?surface=Chat&sessionId=session-c-new");
  expect(screen.getByRole("heading", { name: "Coda chat" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Bard chat" })).toBeNull();
});

test("competing picker picks resolve C-then-B: the newest pick C still wins", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const alpha = session();
  apiMock.chatSessions.mockResolvedValue([alpha]);
  apiMock.chatSession.mockResolvedValue(detail(alpha, []));
  apiMock.agents.mockResolvedValue([
    agent(),
    agent({
      id: "agent-2",
      name: "Bard",
      driver: "hermes-cloud" as AgentDriver,
      model: "hermes-default",
      baseUrl: "",
    }),
    agent({
      id: "agent-3",
      name: "Coda",
      driver: "hermes-local" as AgentDriver,
      model: "hermes-local-1",
      baseUrl: "",
    }),
  ]);
  const pickB = deferred<ChatSession>();
  const pickC = deferred<ChatSession>();
  apiMock.createChatSession.mockImplementation((input: { agentId: string }) =>
    input.agentId === "agent-2" ? pickB.promise : pickC.promise,
  );
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  const first = await openPicker(user);
  await user.click(within(first).getAllByRole("menuitem")[1]);
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-2",
    }),
  );
  const second = await openPicker(user);
  await user.click(within(second).getAllByRole("menuitem")[2]);
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-3",
    }),
  );
  await act(async () => {
    pickC.resolve(
      session({
        id: "session-c-new",
        agentId: "agent-3",
        agentName: "Coda",
        driver: "hermes-local",
        title: "Coda chat",
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    pickB.resolve(
      session({
        id: "session-b-new",
        agentId: "agent-2",
        agentName: "Bard",
        driver: "hermes-cloud",
        title: "Bard chat",
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(window.location.search).toBe("?surface=Chat&sessionId=session-c-new");
  expect(screen.getByRole("heading", { name: "Coda chat" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Bard chat" })).toBeNull();
});

test("an obsolete picker creation failure does not alert or clear the newer selection", async () => {
  window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-a");
  const alpha = session();
  apiMock.chatSessions.mockResolvedValue([alpha]);
  apiMock.chatSession.mockResolvedValue(detail(alpha, []));
  apiMock.agents.mockResolvedValue([
    agent(),
    agent({
      id: "agent-2",
      name: "Bard",
      driver: "hermes-cloud" as AgentDriver,
      model: "hermes-default",
      baseUrl: "",
    }),
    agent({
      id: "agent-3",
      name: "Coda",
      driver: "hermes-local" as AgentDriver,
      model: "hermes-local-1",
      baseUrl: "",
    }),
  ]);
  const pickB = deferred<ChatSession>();
  apiMock.createChatSession.mockImplementation((input: { agentId: string }) =>
    input.agentId === "agent-2"
      ? pickB.promise
      : Promise.resolve(
          session({
            id: "session-c-new",
            agentId: "agent-3",
            agentName: "Coda",
            driver: "hermes-local",
            title: "Coda chat",
          }),
        ),
  );
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });
  const user = userEvent.setup();
  const first = await openPicker(user);
  await user.click(within(first).getAllByRole("menuitem")[1]);
  await waitFor(() =>
    expect(apiMock.createChatSession).toHaveBeenCalledWith({
      agentId: "agent-2",
    }),
  );
  // The newer pick C adopts while B's creation is still in flight.
  const second = await openPicker(user);
  await user.click(within(second).getAllByRole("menuitem")[2]);
  await waitFor(() =>
    expect(window.location.search).toBe(
      "?surface=Chat&sessionId=session-c-new",
    ),
  );
  // B's failure is obsolete: it must not alert or clear the newer selection.
  await act(async () => {
    pickB.reject(new TestApiError(500, "Agent run failed to start"));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(window.location.search).toBe("?surface=Chat&sessionId=session-c-new");
  expect(screen.getByRole("heading", { name: "Coda chat" })).toBeTruthy();
});

/* --- Composer toolbar: model, reasoning, dictation, add-to-message ------ */

test("the model picker patches the agent's model, including a custom id", async () => {
  apiMock.agents.mockResolvedValue([
    agent(),
    agent({ id: "agent-2", name: "Second", model: "claude-3" }),
  ]);
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole("button", { name: "Model: gpt-4o" }),
  );
  const menu = await screen.findByRole("menu", { name: "Model picker" });
  // One row per distinct model, grouped by driver.
  expect(within(menu).getByText("OPENAI-COMPATIBLE")).toBeTruthy();
  await user.click(within(menu).getByRole("menuitem", { name: /claude-3/ }));
  await waitFor(() =>
    expect(apiMock.updateAgent).toHaveBeenCalledWith("agent-1", {
      model: "claude-3",
    }),
  );

  await user.click(
    await screen.findByRole("button", { name: "Model: claude-3" }),
  );
  await user.click(
    await screen.findByRole("button", { name: /Add custom model/ }),
  );
  await user.type(screen.getByLabelText("Custom model id"), "local/llama");
  await user.click(screen.getByRole("button", { name: "Use" }));
  await waitFor(() =>
    expect(apiMock.updateAgent).toHaveBeenCalledWith("agent-1", {
      model: "local/llama",
    }),
  );
});

test("the reasoning bar stores the level on the agent", async () => {
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole("button", { name: "Reasoning: Reasoning" }),
  );
  const menu = await screen.findByRole("menu", { name: "Reasoning effort" });
  await user.click(within(menu).getByRole("menuitem", { name: "High" }));
  await waitFor(() =>
    expect(apiMock.updateAgent).toHaveBeenCalledWith("agent-1", {
      reasoning: "high",
    }),
  );
});

test("reasoning is unavailable on drivers that ignore it", async () => {
  apiMock.agents.mockResolvedValue([
    agent({ driver: "hermes-cloud", name: "Cloud" }),
  ]);
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  const pill = await screen.findByRole("button", {
    name: "Reasoning: Reasoning",
  });
  expect((pill as HTMLButtonElement).disabled).toBe(true);
  expect(pill.getAttribute("title")).toContain("OpenAI-compatible");
});

test("the add menu offers attach, and marks the rest as not yet", async () => {
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  const user = userEvent.setup();

  await user.click(
    await screen.findByRole("button", { name: "Add to message" }),
  );
  const menu = await screen.findByRole("menu", { name: "Add to message" });
  expect(
    (
      within(menu).getByRole("menuitem", {
        name: /Skills/,
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(
    (
      within(menu).getByRole("menuitem", {
        name: /Camera/,
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(
    (
      within(menu).getByRole("menuitem", {
        name: /Attach file/,
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
});

test("an attached text file lands in the message body, clipped", async () => {
  const Chat = await loadChat();
  const { container } = render(<Harness Chat={Chat} />);
  await screen.findByRole("log", { name: "Conversation" });

  const file = new File(["hello notes"], "note.md", { type: "text/markdown" });
  const input = container.querySelector(
    'input[type="file"]',
  ) as HTMLInputElement;
  await act(async () => {
    await userEvent.upload(input, file);
  });
  await waitFor(() => expect(composerBox().value).toContain("hello notes"));
  expect(composerBox().value).toContain("Attached: note.md");
});

test("dictation is disabled where the browser has no speech API", async () => {
  const Chat = await loadChat();
  render(<Harness Chat={Chat} />);
  const mic = await screen.findByRole("button", { name: "Dictate" });
  expect((mic as HTMLButtonElement).disabled).toBe(true);
  expect(mic.getAttribute("title")).toContain("isn't available");
});
