import React, { useEffect, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import type {
  AgentConfig,
  AgentDriver,
  AgentKeyStatus,
  ChatMessage,
  ChatSession,
} from "../../shared/types";
import { api, ApiError, isDemo } from "../api";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import { ConfirmDialog } from "./ui/confirm-dialog";
import "./chat.css";

/** Driver labels for picker rows and chips. */
const DRIVER_LABELS: Record<AgentDriver, string> = {
  "openai-compatible": "OpenAI-compatible",
  "hermes-cloud": "Hermes cloud",
  "hermes-local": "Hermes local",
};

/** Only the Chat selection belongs in the shared URL. */
export type ChatStatePatch = { sessionId?: string };

export type ChatProps = {
  /** Deep link / Back-Forward selection (`?surface=Chat&sessionId=…`). */
  initialSessionId?: string;
  onStateChange?: (patch: ChatStatePatch) => void;
  /** Source chips navigate exactly like note search hits. */
  openNote?: (path: string) => void;
};

/** One turn in flight: optimistic user message + pending/error card. */
type PendingTurn = {
  sessionId: string | null;
  agentId: string;
  clientTurnId: string;
  message: string;
  status: "pending" | "error";
  error: string;
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed";
}

/** The demo twin throws plain errors carrying `status`; http throws ApiError. */
function statusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

/** Auto-title: the first ~8 words of the first user message. */
function autoTitleFor(firstMessage: string): string {
  return firstMessage.trim().split(/\s+/).slice(0, 8).join(" ");
}

function displayTitle(session: ChatSession): string {
  return session.title.trim() || "New chat";
}

type SessionGroup = { label: string; sessions: ChatSession[] };

/**
 * Group by local calendar day from `updatedAt`: Today, Yesterday, the rest of
 * the last 7 days, then Older. The server list is newest-first; re-sorting
 * locally keeps rows correct after a local title/turn touch.
 */
function groupSessions(sessions: ChatSession[]): SessionGroup[] {
  const groups: SessionGroup[] = [
    { label: "Today", sessions: [] },
    { label: "Yesterday", sessions: [] },
    { label: "Previous 7 days", sessions: [] },
    { label: "Older", sessions: [] },
  ];
  const now = new Date();
  const startOfDay = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const todayStart = startOfDay(now);
  const sorted = [...sessions].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  for (const session of sorted) {
    const stamp = Date.parse(session.updatedAt);
    const dayDiff = Number.isNaN(stamp)
      ? 0
      : Math.round((todayStart - startOfDay(new Date(stamp))) / 86400000);
    const index = dayDiff <= 0 ? 0 : dayDiff === 1 ? 1 : dayDiff <= 7 ? 2 : 3;
    groups[index].sessions.push(session);
  }
  return groups;
}

function mergeSession(
  sessions: ChatSession[],
  entry: ChatSession,
): ChatSession[] {
  return sessions.some((item) => item.id === entry.id)
    ? sessions.map((item) => (item.id === entry.id ? entry : item))
    : [entry, ...sessions];
}

function firstElement(node: ReactNode): React.ReactElement | null {
  for (const child of React.Children.toArray(node)) {
    if (React.isValidElement(child)) return child;
  }
  return null;
}

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map((child) => textOf(child)).join("");
  if (React.isValidElement(node))
    return textOf((node.props as { children?: ReactNode }).children);
  return "";
}

/** Code block with a language header and a copy button. */
function CodeBlock({
  language,
  code,
  children,
}: {
  language: string;
  code: string;
  children: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  async function copy() {
    if (!navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* Clipboard unavailable: the code stays selectable by hand. */
    }
  }
  return (
    <div className="chat-code">
      <div className="chat-code-head">
        <span className="chat-code-lang">{language || "code"}</span>
        <button
          type="button"
          className="chat-code-copy"
          onClick={() => void copy()}
        >
          {copied ? "Copied" : "Copy code"}
        </button>
      </div>
      <pre className="chat-code-body">{children}</pre>
    </div>
  );
}

const markdownComponents: Components = {
  pre({ children }) {
    const codeElement = firstElement(children);
    const props = (codeElement?.props ?? {}) as {
      className?: string;
      children?: ReactNode;
    };
    const language = /language-([\w-]+)/.exec(props.className ?? "")?.[1] ?? "";
    const code = textOf(codeElement ? props.children : children);
    return (
      <CodeBlock language={language} code={code}>
        {children}
      </CodeBlock>
    );
  },
  table({ node: _node, ...rest }) {
    return (
      <div className="chat-table-wrap">
        <table {...rest} />
      </div>
    );
  },
};

function AnswerBody({ content }: { content: string }) {
  return (
    <div className="chat-card-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={markdownComponents}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

/**
 * Outside-click/Escape dismissal for the small custom menus. Every menu root
 * (trigger + menu wrapper) carries `data-chat-menu-root`, so a trigger click
 * toggles instead of close-then-reopen and no shared ref can miss a row.
 */

export function Chat({ initialSessionId, onStateChange, openNote }: ChatProps) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [sessionsError, setSessionsError] = useState("");
  const [agents, setAgents] = useState<AgentConfig[]>([]);
  const [keys, setKeys] = useState<AgentKeyStatus[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingSession, setLoadingSession] = useState(false);
  const [threadError, setThreadError] = useState("");
  const [pending, setPending] = useState<PendingTurn | null>(null);
  const [draft, setDraft] = useState("");
  const [preferredAgentId, setPreferredAgentId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [railOpen, setRailOpen] = useState(true);
  const [actionsFor, setActionsFor] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ChatSession | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameError, setRenameError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ChatSession | null>(null);
  const [actionError, setActionError] = useState("");

  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const activeSessionIdRef = useRef(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const pendingRef = useRef<PendingTurn | null>(null);
  const adoptSeq = useRef(0);

  function commitPending(next: PendingTurn | null) {
    pendingRef.current = next;
    setPending(next);
  }

  function clearLocal() {
    if (activeSessionIdRef.current !== null) {
      setActiveSessionId(null);
      activeSessionIdRef.current = null;
      setMessages([]);
    }
    setThreadError("");
    setLoadingSession(false);
  }

  /** Load a session's transcript; a 404 clears the selection back to bare Chat. */
  async function adopt(id: string) {
    if (activeSessionIdRef.current === id) return;
    setActiveSessionId(id);
    activeSessionIdRef.current = id;
    setMessages([]);
    setThreadError("");
    const seq = ++adoptSeq.current;
    setLoadingSession(true);
    try {
      const found = await api.chatSession(id);
      if (adoptSeq.current !== seq || activeSessionIdRef.current !== id) return;
      setMessages(found.messages);
      setSessions((current) => mergeSession(current, found.session));
    } catch (error) {
      if (adoptSeq.current !== seq) return;
      if (statusOf(error) === 404) {
        // The URL's session no longer exists: drop the selection, stay on Chat.
        clearLocal();
        onStateChangeRef.current?.({ sessionId: undefined });
      } else {
        setThreadError(messageOf(error));
      }
    } finally {
      if (adoptSeq.current === seq) setLoadingSession(false);
    }
  }

  useEffect(() => {
    let live = true;
    api
      .chatSessions()
      .then((list) => {
        if (live) setSessions(list);
      })
      .catch((error) => {
        if (live) setSessionsError(messageOf(error));
      });
    api
      .agents()
      .then((list) => {
        if (live) setAgents(list);
      })
      .catch((error) => {
        if (live) setSessionsError(messageOf(error));
      });
    api
      .agentKeys()
      .then((list) => {
        if (live) setKeys(list);
      })
      .catch(() => {
        // Key status is advisory; its absence never blocks chatting.
        if (live) setKeys([]);
      });
    return () => {
      live = false;
    };
  }, []);

  /**
   * Deep links and Back/Forward are authoritative for the requested session.
   * Locally published selections echo back through `initialSessionId` and are
   * adopted idempotently; only real changes are acted on, so a stale echo can
   * never clobber an in-surface A→B switch.
   */
  const requestedId = initialSessionId ?? null;
  const requestedIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const previous = requestedIdRef.current;
    requestedIdRef.current = requestedId;
    if (previous === requestedId) return;
    if (requestedId) void adopt(requestedId);
    else clearLocal();
    // adopt/clearLocal are stable helpers over refs and setters only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedId]);

  const activeSession =
    sessions.find((entry) => entry.id === activeSessionId) ?? null;
  const effectiveAgentId =
    activeSession?.agentId ?? preferredAgentId ?? agents[0]?.id ?? null;
  const effectiveAgent =
    agents.find((entry) => entry.id === effectiveAgentId) ?? null;
  const agentLabel = effectiveAgent?.name ?? activeSession?.agentName ?? null;

  function selectSession(id: string) {
    if (activeSessionIdRef.current === id) return;
    onStateChangeRef.current?.({ sessionId: id });
    void adopt(id);
  }

  function newChat() {
    setPickerOpen(false);
    setActionsFor(null);
    clearLocal();
    onStateChangeRef.current?.({ sessionId: undefined });
  }

  function touchSession(id: string) {
    setSessions((current) =>
      current.map((entry) =>
        entry.id === id
          ? { ...entry, updatedAt: new Date().toISOString() }
          : entry,
      ),
    );
  }

  /** Set client-side on the first send; a failed title never blocks the turn. */
  async function autoTitle(id: string, currentTitle: string, message: string) {
    if (currentTitle.trim() !== "") return;
    const title = autoTitleFor(message);
    if (!title) return;
    try {
      const updated = await api.updateChatSession(id, { title });
      setSessions((current) => mergeSession(current, updated));
    } catch {
      /* The row keeps its fallback title; nothing to retry here. */
    }
  }

  async function execute(turn: PendingTurn) {
    try {
      let sessionId = turn.sessionId;
      if (!sessionId) {
        const created = await api.createChatSession({
          agentId: turn.agentId,
        });
        sessionId = created.id;
        setSessions((current) => mergeSession(current, created));
        if (pendingRef.current?.clientTurnId === turn.clientTurnId) {
          commitPending({ ...pendingRef.current, sessionId: created.id });
        }
        // Adopt the created session only while still on bare Chat; a turn must
        // never hijack a selection made while it was creating.
        if (activeSessionIdRef.current === null) {
          setActiveSessionId(created.id);
          activeSessionIdRef.current = created.id;
          onStateChangeRef.current?.({ sessionId: created.id });
        }
        void autoTitle(created.id, created.title, turn.message);
      }
      const response = await api.createChatTurn(
        sessionId,
        turn.message,
        turn.clientTurnId,
      );
      if (pendingRef.current?.clientTurnId === turn.clientTurnId) {
        commitPending(null);
      }
      if (activeSessionIdRef.current === sessionId) {
        setMessages((current) => [...current, ...response.messages]);
      }
      touchSession(sessionId);
    } catch (error) {
      if (pendingRef.current?.clientTurnId === turn.clientTurnId) {
        commitPending({
          ...pendingRef.current,
          status: "error",
          error: messageOf(error),
        });
      }
    }
  }

  function send() {
    const text = draft.trim();
    if (!text || pendingRef.current !== null) return;
    const startedFrom = activeSessionIdRef.current;
    const agentId = startedFrom
      ? (sessionsRef.current.find((entry) => entry.id === startedFrom)
          ?.agentId ??
        effectiveAgentId ??
        null)
      : effectiveAgentId;
    if (!agentId) return;
    const turn: PendingTurn = {
      sessionId: startedFrom,
      agentId,
      clientTurnId: crypto.randomUUID(),
      message: text,
      status: "pending",
      error: "",
    };
    setDraft("");
    commitPending(turn);
    if (startedFrom) {
      const existing = sessionsRef.current.find(
        (entry) => entry.id === startedFrom,
      );
      if (existing && existing.title.trim() === "") {
        void autoTitle(startedFrom, "", text);
      }
    }
    void execute(turn);
  }

  function retry() {
    const failed = pendingRef.current;
    if (!failed || failed.status !== "error") return;
    const revived: PendingTurn = { ...failed, status: "pending", error: "" };
    commitPending(revived);
    void execute(revived);
  }

  /** Any agent switch on an open session starts a new session (driver-bound). */
  function chooseAgent(target: AgentConfig) {
    setPickerOpen(false);
    if (!activeSessionIdRef.current) {
      setPreferredAgentId(target.id);
      return;
    }
    if (target.id === activeSession?.agentId) return;
    void (async () => {
      setActionError("");
      try {
        const created = await api.createChatSession({ agentId: target.id });
        setSessions((current) => mergeSession(current, created));
        setActiveSessionId(created.id);
        activeSessionIdRef.current = created.id;
        setMessages([]);
        setThreadError("");
        onStateChangeRef.current?.({ sessionId: created.id });
      } catch (error) {
        setActionError(messageOf(error));
      }
    })();
  }

  async function saveRename() {
    if (!renameTarget) return;
    setRenameError("");
    try {
      const updated = await api.updateChatSession(renameTarget.id, {
        title: renameDraft.trim(),
      });
      setSessions((current) => mergeSession(current, updated));
      setRenameTarget(null);
    } catch (error) {
      setRenameError(messageOf(error));
    }
  }

  async function confirmDelete() {
    const target = deleteTarget;
    if (!target) return;
    setActionError("");
    try {
      await api.deleteChatSession(target.id);
      setSessions((current) =>
        current.filter((entry) => entry.id !== target.id),
      );
      setDeleteTarget(null);
      if (activeSessionIdRef.current === target.id) {
        clearLocal();
        onStateChangeRef.current?.({ sessionId: undefined });
      }
    } catch (error) {
      setDeleteTarget(null);
      setActionError(messageOf(error));
    }
  }

  function keyStatusText(status: AgentKeyStatus): string {
    if (status.set) return "Key set";
    return isDemo ? "No key needed in demo" : "Key not set";
  }

  function keyWarningFor(driver: AgentDriver): string | null {
    const status = keys.find((entry) => entry.driver === driver);
    if (!status || status.set) return null;
    return keyStatusText(status);
  }

  const filtered = query.trim()
    ? sessions.filter((entry) =>
        displayTitle(entry).toLowerCase().includes(query.trim().toLowerCase()),
      )
    : sessions;
  const groups = groupSessions(filtered);
  const visiblePending =
    pending && pending.sessionId === activeSessionId ? pending : null;
  const modelLabel = effectiveAgent?.model || "no model";

  useEffect(() => {
    if (!pickerOpen && actionsFor === null) return;
    const onPointer = (event: MouseEvent | PointerEvent) => {
      const target = event.target as Element | null;
      // Inside a menu root (its trigger or the menu itself): let the click
      // handler toggle; only true outside presses dismiss.
      if (target?.closest?.("[data-chat-menu-root]")) return;
      setPickerOpen(false);
      setActionsFor(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPickerOpen(false);
        setActionsFor(null);
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [pickerOpen, actionsFor]);

  return (
    <div className="chat-surface">
      {railOpen && (
        <div
          className="chat-rail-backdrop"
          onClick={() => setRailOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        className={railOpen ? "chat-rail" : "chat-rail chat-rail-collapsed"}
        aria-label="Sessions"
        aria-hidden={railOpen ? undefined : true}
      >
        <div className="chat-rail-head">
          <Button onClick={newChat}>New chat</Button>
          <Input
            aria-label="Search sessions"
            placeholder="Search sessions"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="chat-rail-list">
          {sessionsError && (
            <div className="chat-alert" role="alert">
              {sessionsError}
            </div>
          )}
          {sessions.length === 0 && !sessionsError && (
            <p className="chat-empty-rail" role="status">
              No sessions yet.
            </p>
          )}
          {groups.map((group) =>
            group.sessions.length === 0 ? null : (
              <section className="chat-group" key={group.label}>
                <h3>{group.label}</h3>
                <ul className="chat-sessions">
                  {group.sessions.map((entry) => (
                    <li className="chat-session" key={entry.id}>
                      <button
                        type="button"
                        className="chat-session-row"
                        aria-label={displayTitle(entry)}
                        aria-current={
                          entry.id === activeSessionId ? "true" : undefined
                        }
                        onClick={() => selectSession(entry.id)}
                      >
                        <span className="chat-session-title">
                          {displayTitle(entry)}
                        </span>
                        <span className="chat-session-meta">
                          {entry.agentName}
                        </span>
                      </button>
                      <div
                        className="chat-row-actions-wrap"
                        data-chat-menu-root=""
                      >
                        <button
                          type="button"
                          className="chat-row-actions"
                          aria-label={`Session actions for ${displayTitle(entry)}`}
                          aria-haspopup="menu"
                          aria-expanded={actionsFor === entry.id}
                          onClick={() =>
                            setActionsFor((current) =>
                              current === entry.id ? null : entry.id,
                            )
                          }
                        >
                          ⋯
                        </button>
                        {actionsFor === entry.id && (
                          <div
                            className="chat-menu"
                            role="menu"
                            aria-label="Session actions"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setActionsFor(null);
                                setRenameTarget(entry);
                                setRenameDraft(entry.title);
                                setRenameError("");
                              }}
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setActionsFor(null);
                                setDeleteTarget(entry);
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ),
          )}
        </div>
      </aside>

      <div className="chat-main">
        <div className="chat-main-head">
          <button
            type="button"
            className="chat-rail-toggle"
            aria-expanded={railOpen}
            aria-label={railOpen ? "Hide sessions" : "Show sessions"}
            onClick={() => setRailOpen((open) => !open)}
          >
            {railOpen ? "Hide sessions" : "Show sessions"}
          </button>
          <h2 className="chat-thread-title">
            {activeSession ? displayTitle(activeSession) : "New chat"}
          </h2>
        </div>
        {actionError && (
          <div className="chat-alert" role="alert">
            {actionError}
          </div>
        )}
        <div className="chat-scroll">
          <div className="chat-thread" role="log" aria-label="Conversation">
            {loadingSession && messages.length === 0 && (
              <p className="chat-empty" role="status">
                Loading conversation…
              </p>
            )}
            {threadError && (
              <div className="chat-alert" role="alert">
                {threadError}
              </div>
            )}
            {messages.map((entry) =>
              entry.role === "user" ? (
                <div className="chat-msg chat-msg-user" key={entry.id}>
                  <p className="chat-bubble">{entry.content}</p>
                </div>
              ) : (
                <article className="chat-card" key={entry.id}>
                  <header className="chat-card-head">
                    <span className="chat-card-model">
                      {entry.model || "Assistant"}
                    </span>
                  </header>
                  <AnswerBody content={entry.content} />
                  {(() => {
                    // Chips are born here and nowhere else: only the sources
                    // tools returned. A path typed in reply text is prose.
                    const sources = new Map<string, string>();
                    for (const event of entry.toolEvents)
                      for (const source of event.sources)
                        if (!sources.has(source.path))
                          sources.set(source.path, source.label);
                    if (sources.size === 0) return null;
                    return (
                      <div
                        className="chat-sources"
                        role="group"
                        aria-label="Sources"
                      >
                        {[...sources].map(([path, label]) => (
                          <button
                            type="button"
                            className="chat-chip"
                            key={path}
                            onClick={() => openNote?.(path)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                </article>
              ),
            )}
            {visiblePending && (
              <>
                <div className="chat-msg chat-msg-user">
                  <p className="chat-bubble">{visiblePending.message}</p>
                </div>
                {visiblePending.status === "pending" ? (
                  <div className="chat-card chat-card-pending" role="status">
                    Working…
                  </div>
                ) : (
                  <div className="chat-card chat-card-error" role="alert">
                    <p className="chat-error-text">{visiblePending.error}</p>
                    <Button variant="outline" size="sm" onClick={retry}>
                      Retry
                    </Button>
                  </div>
                )}
              </>
            )}
            {!loadingSession &&
              messages.length === 0 &&
              !visiblePending &&
              !threadError && (
                <p className="chat-empty">
                  Ask your agent anything — your first message starts a new
                  session.
                </p>
              )}
          </div>
        </div>

        <form
          className="chat-composer"
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <div className="chat-composer-card">
            <div className="chat-composer-row">
              <div className="chat-picker" data-chat-menu-root="">
                <button
                  type="button"
                  className="chat-chip chat-agent-chip"
                  aria-haspopup="menu"
                  aria-expanded={pickerOpen}
                  aria-label={
                    agentLabel ? `Agent: ${agentLabel}` : "Choose agent"
                  }
                  onClick={() => setPickerOpen((open) => !open)}
                >
                  {agentLabel ?? "No agent"}
                </button>
                {pickerOpen && (
                  <div
                    className="chat-menu chat-agent-menu"
                    role="menu"
                    aria-label="Agent picker"
                  >
                    {agents.length === 0 && (
                      <p className="chat-menu-empty">
                        No agents yet. Create one on the Agents surface.
                      </p>
                    )}
                    {agents.map((entry) => {
                      const warning = keyWarningFor(entry.driver);
                      const startsNew =
                        !!activeSessionId &&
                        entry.id !== activeSession?.agentId;
                      return (
                        <button
                          type="button"
                          role="menuitem"
                          className="chat-agent-option"
                          key={entry.id}
                          onClick={() => chooseAgent(entry)}
                        >
                          <span className="chat-agent-name">{entry.name}</span>
                          <Badge variant="outline">
                            {DRIVER_LABELS[entry.driver]}
                          </Badge>
                          <span className="chat-agent-model">
                            {entry.model || "No model set"}
                          </span>
                          {startsNew && (
                            <span className="chat-agent-hint">
                              Starts a new session
                            </span>
                          )}
                          {warning && (
                            <span className="chat-agent-key">{warning}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <span className="chat-model-chip">Model: {modelLabel}</span>
            </div>
            <div className="chat-composer-row chat-composer-entry">
              <Textarea
                aria-label="Message"
                placeholder="Ask your agent…"
                rows={1}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  const box = event.target;
                  box.style.height = "auto";
                  const max = 8 * 24;
                  box.style.height =
                    box.scrollHeight > 0
                      ? `${Math.min(box.scrollHeight, max)}px`
                      : "auto";
                }}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    send();
                  }
                }}
              />
              <Button
                type="submit"
                className="chat-send"
                disabled={
                  pending !== null || draft.trim() === "" || !effectiveAgentId
                }
              >
                Send
              </Button>
            </div>
          </div>
        </form>
      </div>

      <Dialog
        open={renameTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRenameTarget(null);
        }}
      >
        <DialogContent className="chat-rename" aria-label="Rename session">
          <DialogHeader>
            <DialogTitle>Rename session</DialogTitle>
          </DialogHeader>
          <div className="chat-field">
            <Label htmlFor="chat-session-title">Title</Label>
            <Input
              id="chat-session-title"
              aria-label="Session title"
              value={renameDraft}
              onChange={(event) => setRenameDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void saveRename();
                }
              }}
            />
          </div>
          {renameError && (
            <div className="chat-alert" role="alert">
              {renameError}
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => void saveRename()}>Save</Button>
            <Button variant="ghost" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete session?"
        description="The session and its transcript move to trash and can be restored from there."
        confirmLabel="Delete session"
        cancelLabel="Cancel"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
