import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Popover } from "radix-ui";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import type {
  AgentConfig,
  AgentDriver,
  AgentKeyStatus,
  ChatMessage,
  ChatSession,
} from "../../../shared/types";
import { api, ApiError, isDemo } from "../../client/api";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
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
  /** Stable error code (`ApiError.data.code`) driving recovery actions. */
  errorCode: string;
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Request failed";
}

/** The typed error code the surfaces match on, when the error carries one. */
function codeOf(error: unknown): string {
  const data = (error as { data?: unknown } | null)?.data;
  const code = (data as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "";
}

/**
 * Session-boundary failures: the turn cannot continue in this session.
 * Driver drift (the agent's driver changed) and a lost provider thread both
 * end the session's continuity — a retry can never fix them.
 */
function needsNewSession(code: string): boolean {
  return code === "driver-drift" || code === "provider-context-lost";
}

/** The demo twin throws plain errors carrying `status`; http throws ApiError. */
function statusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

/**
 * An outcome-unknown turn (intent persisted, no reply) is never retried: the
 * first send may already have committed upstream, so a re-send could double-
 * post. The card replaces Retry with the driver-drift recovery — a new
 * session, with the failed message carried back into the composer. It also
 * marks intent-only turns found when a session loads (e.g. a crash between
 * intent-persist and dispatch), so those are visibly recoverable too.
 */
function OutcomeUnknownCard({ onRecover }: { onRecover: () => void }) {
  return (
    <div className="chat-card chat-card-error" role="alert">
      <p className="chat-error-text">Outcome unknown — start new session</p>
      <Button variant="outline" size="sm" onClick={onRecover}>
        Start new session
      </Button>
    </div>
  );
}

/** Auto-title: the first ~8 words of the first user message. */
function autoTitleFor(firstMessage: string): string {
  return firstMessage.trim().split(/\s+/).slice(0, 8).join(" ");
}

function displayTitle(session: ChatSession): string {
  return session.title.trim() || "New chat";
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

/** Menus are Radix Popovers (portal + collision flipping): they can never be
 * clipped by the surface or the scrolling thread, they open where there is
 * room, and Escape/outside-click/focus restoration come from the primitive. */

export function Chat({ initialSessionId, onStateChange, openNote }: ChatProps) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [agents, setAgents] = useState<AgentConfig[]>([]);
  const [keys, setKeys] = useState<AgentKeyStatus[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingSession, setLoadingSession] = useState(false);
  const [threadError, setThreadError] = useState("");
  const [pending, setPending] = useState<PendingTurn | null>(null);
  const [draft, setDraft] = useState("");
  const [preferredAgentId, setPreferredAgentId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [actionError, setActionError] = useState("");

  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const activeSessionIdRef = useRef(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const pendingRef = useRef<PendingTurn | null>(null);
  /**
   * One selection generation guards every asynchronous selection write (session
   * reads, their 404 clears, and picker/turn session creation): a response that
   * started before a newer navigation can never adopt or clear the selection.
   */
  const selectionGen = useRef(0);

  function noteSelectionChange() {
    selectionGen.current += 1;
  }

  function commitPending(next: PendingTurn | null) {
    pendingRef.current = next;
    setPending(next);
  }

  /**
   * A failed turn is only actionable (Retry) while its thread is on screen.
   * Leaving it behind settles the failure so the composer can never stay
   * blocked by an error card nobody can see.
   */
  function dismissFailedLeaving(nextSessionId: string | null) {
    const failed = pendingRef.current;
    if (
      failed &&
      failed.status === "error" &&
      failed.sessionId !== nextSessionId
    ) {
      commitPending(null);
    }
  }

  function clearLocal() {
    noteSelectionChange();
    dismissFailedLeaving(null);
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
    noteSelectionChange();
    const gen = selectionGen.current;
    dismissFailedLeaving(id);
    setActiveSessionId(id);
    activeSessionIdRef.current = id;
    setMessages([]);
    setThreadError("");
    setLoadingSession(true);
    try {
      const found = await api.chatSession(id);
      if (selectionGen.current !== gen || activeSessionIdRef.current !== id)
        return;
      setMessages(found.messages);
      setSessions((current) => mergeSession(current, found.session));
    } catch (error) {
      if (selectionGen.current !== gen || activeSessionIdRef.current !== id)
        return;
      if (statusOf(error) === 404) {
        // The URL's session no longer exists: drop the selection, stay on Chat.
        clearLocal();
        onStateChangeRef.current?.({ sessionId: undefined });
      } else {
        setThreadError(messageOf(error));
      }
    } finally {
      if (selectionGen.current === gen) setLoadingSession(false);
    }
  }

  useEffect(() => {
    let live = true;
    api
      .agents()
      .then((list) => {
        if (live) setAgents(list);
      })
      .catch(() => {
        /* The surface keeps no rail of its own to render a list error; the
           picker shows its empty state when agents are unavailable. */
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
      if (!updated?.id) return;
      setSessions((current) => mergeSession(current, updated));
    } catch {
      /* The row keeps its fallback title; nothing to retry here. */
    }
  }

  /**
   * Every send — first attempt or retry — re-sends the SAME clientTurnId with
   * no resume marker. The server's dedupe decides: a completed turn replays
   * its stored pair, an outcome-unknown turn is reported as such (never
   * re-dispatched), and only a turn whose intent never persisted runs the
   * driver. A retry can therefore never double-send.
   */
  async function execute(turn: PendingTurn) {
    try {
      let sessionId = turn.sessionId;
      if (!sessionId) {
        // Request time advances the generation: among competing session-creating
        // requests only the newest may adopt its result. It also retires any
        // read that was in flight, so its loading state can never stick.
        noteSelectionChange();
        setLoadingSession(false);
        const genBeforeCreate = selectionGen.current;
        const created = await api.createChatSession({
          agentId: turn.agentId,
        });
        sessionId = created.id;
        setSessions((current) => mergeSession(current, created));
        if (pendingRef.current?.clientTurnId === turn.clientTurnId) {
          commitPending({ ...pendingRef.current, sessionId: created.id });
        }
        // Adopt the created session only if no newer navigation happened while
        // it was being created; the generation guard owns every such write.
        if (selectionGen.current === genBeforeCreate) {
          noteSelectionChange();
          dismissFailedLeaving(created.id);
          setActiveSessionId(created.id);
          activeSessionIdRef.current = created.id;
          setMessages([]);
          setThreadError("");
          setLoadingSession(false);
          onStateChangeRef.current?.({ sessionId: created.id });
        }
        void autoTitle(created.id, created.title, turn.message);
      }
      // Retrying after a failure re-sends the SAME turn (same clientTurnId)
      // without any resume marker: the server replays the stored pair or
      // reports the outcome as unknown — it never re-dispatches a turn whose
      // intent is stored, so a retry cannot double-send upstream.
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
      const current = pendingRef.current;
      if (!current || current.clientTurnId !== turn.clientTurnId) return;
      // The user left this session while the turn ran: settle the failure
      // silently. The turn is persisted server-side; returning to its session
      // must never resurrect an error card the user already walked away from.
      if (current.sessionId !== activeSessionIdRef.current) {
        commitPending(null);
        return;
      }
      commitPending({
        ...current,
        status: "error",
        error: messageOf(error),
        errorCode: codeOf(error),
      });
    }
  }

  function send() {
    const text = draft.trim();
    // Only a RUNNING turn blocks the composer. A failed turn never can: it is
    // either retryable on screen or already dismissed by leaving its session.
    if (!text || pendingRef.current?.status === "pending") return;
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
      errorCode: "",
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
    // The retry re-sends the SAME turn (same clientTurnId) with no resume
    // marker. If its outcome is unknown the answer is the typed outcome-
    // unknown error and this card becomes the start-new-session recovery —
    // the failed message is never silently re-sent.
    void execute(revived);
  }

  /**
   * Recovery for turns that cannot continue in their session (driver drift,
   * provider context lost, outcome unknown): create a fresh session with the
   * same agent and put the failed message back in the composer so it is never
   * lost and never silently re-sent.
   */
  function recoverWithNewSession(agentId: string, message: string) {
    // The recovery settles a failed turn on screen; an unrelated in-flight
    // turn keeps running untouched.
    const failed = pendingRef.current;
    if (failed && failed.status === "error") commitPending(null);
    setDraft(message);
    noteSelectionChange();
    setLoadingSession(false);
    void (async () => {
      try {
        // Adopt the created session only if no newer navigation happened
        // while it was being created; the generation guard owns that write.
        const gen = selectionGen.current;
        const created = await api.createChatSession({ agentId });
        setSessions((current) => mergeSession(current, created));
        setPreferredAgentId(agentId);
        if (selectionGen.current === gen) {
          dismissFailedLeaving(created.id);
          setActiveSessionId(created.id);
          activeSessionIdRef.current = created.id;
          setMessages([]);
          setThreadError("");
          onStateChangeRef.current?.({ sessionId: created.id });
        }
      } catch (error) {
        setThreadError(messageOf(error));
      }
    })();
  }

  /** The failed turn on screen recovers into a new session for its agent. */
  function startNewSession() {
    const failed = pendingRef.current;
    if (!failed || failed.status !== "error") return;
    recoverWithNewSession(failed.agentId, failed.message);
  }

  /** Any agent switch on an open session starts a new session (driver-bound). */
  function chooseAgent(target: AgentConfig) {
    setPickerOpen(false);
    if (!activeSessionIdRef.current) {
      setPreferredAgentId(target.id);
      return;
    }
    if (target.id === activeSession?.agentId) return;
    // Request time advances the generation: among competing picks only the
    // NEWEST request's completion may adopt — first-response-wins is wrong.
    // It also retires any read that was in flight (its loading state included).
    noteSelectionChange();
    setLoadingSession(false);
    const genBeforeCreate = selectionGen.current;
    void (async () => {
      setActionError("");
      try {
        const created = await api.createChatSession({ agentId: target.id });
        setSessions((current) => mergeSession(current, created));
        // A newer request or navigation owns the selection; this result joins
        // the local session list but must not adopt.
        if (selectionGen.current !== genBeforeCreate) return;
        noteSelectionChange();
        dismissFailedLeaving(created.id);
        setActiveSessionId(created.id);
        activeSessionIdRef.current = created.id;
        setMessages([]);
        setThreadError("");
        setLoadingSession(false);
        onStateChangeRef.current?.({ sessionId: created.id });
      } catch (error) {
        // An obsolete pick's failure must not alert inside a newer thread.
        if (selectionGen.current !== genBeforeCreate) return;
        setActionError(messageOf(error));
      }
    })();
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

  const visiblePending =
    pending && pending.sessionId === activeSessionId ? pending : null;
  const modelLabel = effectiveAgent?.model || "no model";

  return (
    <div className="chat-surface">
      <div className="chat-main">
        <div className="chat-main-head">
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
            {messages.map((entry) => {
              if (entry.role === "user") {
                // An intent-only turn — user message with a clientTurnId but
                // no assistant pair — is outcome-unknown (e.g. a crash between
                // intent-persist and dispatch). Render it distinctly with the
                // same start-new-session recovery, unless the same turn is the
                // live pending one whose card already owns the recovery.
                const incomplete =
                  entry.clientTurnId !== null &&
                  !messages.some(
                    (other) =>
                      other.role === "assistant" &&
                      other.clientTurnId === entry.clientTurnId,
                  ) &&
                  pending?.clientTurnId !== entry.clientTurnId;
                return (
                  <React.Fragment key={entry.id}>
                    <div className="chat-msg chat-msg-user">
                      <p className="chat-bubble">{entry.content}</p>
                    </div>
                    {incomplete && (
                      <OutcomeUnknownCard
                        onRecover={() => {
                          const agentId =
                            activeSession?.agentId ?? effectiveAgentId;
                          if (agentId)
                            recoverWithNewSession(agentId, entry.content);
                        }}
                      />
                    )}
                  </React.Fragment>
                );
              }
              return (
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
              );
            })}
            {visiblePending && (
              <>
                <div className="chat-msg chat-msg-user">
                  <p className="chat-bubble">{visiblePending.message}</p>
                </div>
                {visiblePending.status === "pending" ? (
                  <div className="chat-card chat-card-pending" role="status">
                    Working…
                  </div>
                ) : visiblePending.errorCode === "turn-outcome-unknown" ? (
                  // The outcome-unknown error card never offers Retry (a retry
                  // could double-send): the Retry becomes the start-new-session
                  // recovery, same pattern as driver drift.
                  <OutcomeUnknownCard onRecover={startNewSession} />
                ) : (
                  <div className="chat-card chat-card-error" role="alert">
                    <p className="chat-error-text">{visiblePending.error}</p>
                    {needsNewSession(visiblePending.errorCode) ? (
                      <>
                        {visiblePending.errorCode === "driver-drift" && (
                          <p className="chat-error-text">
                            Continuing requires a new session.
                          </p>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={startNewSession}
                        >
                          Start new session
                        </Button>
                      </>
                    ) : (
                      <Button variant="outline" size="sm" onClick={retry}>
                        Retry
                      </Button>
                    )}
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
              <Popover.Root open={pickerOpen} onOpenChange={setPickerOpen}>
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    className="chat-chip chat-agent-chip"
                    aria-haspopup="menu"
                    aria-label={
                      agentLabel ? `Agent: ${agentLabel}` : "Choose agent"
                    }
                  >
                    {agentLabel ?? "No agent"}
                  </button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    className="chat-menu chat-agent-menu"
                    role="menu"
                    aria-label="Agent picker"
                    side="top"
                    align="start"
                    sideOffset={8}
                    collisionPadding={8}
                  >
                    {agents.length === 0 && (
                      <p className="chat-menu-empty">No agents yet.</p>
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
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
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
                  pending?.status === "pending" ||
                  draft.trim() === "" ||
                  !effectiveAgentId
                }
              >
                Send
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
