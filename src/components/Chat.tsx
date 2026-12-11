import React, { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowUp,
  Camera,
  Check,
  ChevronDown,
  Mic,
  PanelLeft,
  Paperclip,
  Plug,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
} from "lucide-react";
import { Popover } from "radix-ui";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import type {
  AgentConfig,
  AgentDriver,
  AgentKeyStatus,
  ChatMessage,
  ChatSession,
  ReasoningEffort,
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

/** Time-of-day greeting for the empty thread (local clock, never UTC). */
function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning.";
  if (hour < 18) return "Good afternoon.";
  return "Good evening.";
}

/** Starters seed the composer; they never send on their own. */
const STARTERS = [
  "Catch me up on today",
  "What should I work on next?",
  "Plan my week",
];

const REASONING_LEVELS: ReasoningEffort[] = ["low", "medium", "high"];

/** Starred models are a local preference; the picker just sorts them first. */
const STARS_KEY = "agent-os.chat.model-stars";

function readStars(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(STARS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function writeStars(models: string[]) {
  try {
    globalThis.localStorage?.setItem(STARS_KEY, JSON.stringify(models));
  } catch {
    // Storage can be blocked; stars then last for this page only.
  }
}

/** Web Speech API is Chromium-only; a missing constructor disables the button. */
type Dictation = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
};
type SpeechResultEvent = {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
};

function dictationCtor(): (new () => Dictation) | null {
  const scope = globalThis as unknown as {
    SpeechRecognition?: new () => Dictation;
    webkitSpeechRecognition?: new () => Dictation;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/** `File.text()` is modern-only; the reader keeps older engines working. */
async function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Read failed"));
    reader.readAsText(file);
  });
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
 * Menus are Radix Popovers (portal + collision flipping): they can never be
 * clipped by the surface or the scrolling rail list, they open where there is
 * room, and Escape/outside-click/focus restoration come from the primitive.
 */

/** Below 1280px the session rail is an overlay (Sheet, then full screen). */
const OVERLAY_RAIL_QUERY = "(max-width: 1279px)";

function overlayRailNow(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia(OVERLAY_RAIL_QUERY).matches
  );
}

/** Tracks the overlay-rail breakpoint so navigation can close the overlay. */
function useOverlayRail(): boolean {
  const [overlay, setOverlay] = useState(overlayRailNow);
  useEffect(() => {
    const media = window.matchMedia(OVERLAY_RAIL_QUERY);
    const update = () => setOverlay(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return overlay;
}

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
  const [actionsFor, setActionsFor] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ChatSession | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameError, setRenameError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ChatSession | null>(null);
  const [actionError, setActionError] = useState("");
  // Below 1280px the rail is an overlay: it must start closed (never cover a
  // phone viewport), close after navigation and give Escape + focus return.
  const overlayRail = useOverlayRail();
  const [railOpen, setRailOpen] = useState(() => !overlayRailNow());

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
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const dictationRef = useRef<Dictation | null>(null);

  const [modelOpen, setModelOpen] = useState(false);
  const [modelQuery, setModelQuery] = useState("");
  const [addingModel, setAddingModel] = useState(false);
  const [customModel, setCustomModel] = useState("");
  const [stars, setStars] = useState<string[]>(readStars);
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [dictationSupported] = useState(() => dictationCtor() !== null);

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

  function closeRail() {
    setRailOpen(false);
    // Focus restoration: closing the overlay must never strand focus inside
    // the hidden rail; the toggle that reopens it takes focus back.
    window.setTimeout(() => toggleRef.current?.focus(), 0);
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
    // Overlay modes: navigation closes the sheet/full-screen list.
    if (overlayRail) closeRail();
  }

  function newChat() {
    setPickerOpen(false);
    setActionsFor(null);
    clearLocal();
    onStateChangeRef.current?.({ sessionId: undefined });
    if (overlayRail) closeRail();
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

  /** Model and reasoning live on the agent; saving patches that agent. */
  async function patchAgent(
    target: AgentConfig,
    changes: { model?: string; reasoning?: ReasoningEffort },
  ) {
    setActionError("");
    try {
      const updated = await api.updateAgent(target.id, changes);
      setAgents((list) =>
        list.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
      return true;
    } catch (error) {
      setActionError(messageOf(error));
      return false;
    }
  }

  async function chooseModel(model: string) {
    if (!effectiveAgent) return;
    const clean = model.trim();
    if (!clean) return;
    if (await patchAgent(effectiveAgent, { model: clean })) {
      setModelOpen(false);
      setAddingModel(false);
      setCustomModel("");
    }
  }

  async function chooseReasoning(level: ReasoningEffort) {
    if (!effectiveAgent) return;
    if (await patchAgent(effectiveAgent, { reasoning: level }))
      setReasoningOpen(false);
  }

  /** Re-read agents so a model added elsewhere shows up without a reload. */
  async function refreshAgents() {
    try {
      setAgents(await api.agents());
    } catch (error) {
      setActionError(messageOf(error));
    }
  }

  function toggleStar(model: string) {
    setStars((current) => {
      const next = current.includes(model)
        ? current.filter((item) => item !== model)
        : [...current, model];
      writeStars(next);
      return next;
    });
  }

  /** A text file rides in the message body: the chat API carries no attachments. */
  async function attachFile(file: File) {
    let text = "";
    try {
      text = await readFileText(file);
    } catch (error) {
      setActionError(messageOf(error));
      return;
    }
    const clipped = text.length > 20000 ? `${text.slice(0, 20000)}\n…` : text;
    const language = file.name.split(".").pop() ?? "";
    setDraft(
      (current) =>
        `${current}${current.trim() ? "\n\n" : ""}Attached: ${file.name}\n\`\`\`${language}\n${clipped}\n\`\`\`\n`,
    );
    composerRef.current?.focus();
  }

  function toggleDictation() {
    const Ctor = dictationCtor();
    if (!Ctor) return;
    if (listening) {
      dictationRef.current?.stop();
      return;
    }
    const recognition = new Ctor();
    recognition.lang = navigator.language || "en-US";
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      let spoken = "";
      for (
        let index = event.resultIndex;
        index < event.results.length;
        index += 1
      )
        spoken += event.results[index][0]?.transcript ?? "";
      const text = spoken.trim();
      if (text)
        setDraft((current) => `${current}${current.trim() ? " " : ""}${text}`);
    };
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
    dictationRef.current = recognition;
    setListening(true);
    recognition.start();
  }

  useEffect(
    () => () => {
      dictationRef.current?.stop();
    },
    [],
  );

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
        // the rail list but must not adopt.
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
      // A failed turn on the deleted session can never be retried: settle it.
      const failed = pendingRef.current;
      if (
        failed &&
        failed.status === "error" &&
        failed.sessionId === target.id
      ) {
        commitPending(null);
      }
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
  const reasoningLabel = effectiveAgent?.reasoning
    ? `${effectiveAgent.reasoning[0].toUpperCase()}${effectiveAgent.reasoning.slice(1)}`
    : "Reasoning";
  // One row per distinct model, grouped by driver; starred rows float first.
  const visibleModels = [...new Set(agents.map((entry) => entry.model.trim()))]
    .filter(Boolean)
    .filter((model) =>
      model.toLowerCase().includes(modelQuery.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(stars.includes(b)) - Number(stars.includes(a)) ||
        a.localeCompare(b),
    );
  const modelGroups = (Object.keys(DRIVER_LABELS) as AgentDriver[])
    .map((driver) => ({
      driver,
      models: visibleModels.filter((model) =>
        agents.some(
          (entry) => entry.driver === driver && entry.model.trim() === model,
        ),
      ),
    }))
    .filter((group) => group.models.length > 0);

  // Escape closes the rail overlay (Sheet / full-screen list) and returns
  // focus to the toggle. Menus are Radix popovers and own Escape while open.
  useEffect(() => {
    if (!railOpen || !overlayRail) return;
    const onKey = (event: KeyboardEvent) => {
      if (pickerOpen || actionsFor !== null) return;
      if (event.key === "Escape") closeRail();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [railOpen, overlayRail, pickerOpen, actionsFor]);

  return (
    <div className="chat-surface">
      {railOpen && (
        <div
          className="chat-rail-backdrop"
          onClick={closeRail}
          aria-hidden="true"
        />
      )}
      <aside
        className={railOpen ? "chat-rail" : "chat-rail chat-rail-collapsed"}
        aria-label="Sessions"
        aria-hidden={railOpen ? undefined : true}
      >
        <div className="chat-rail-head">
          <div className="chat-rail-head-row">
            <button type="button" className="chat-new" onClick={newChat}>
              <Plus aria-hidden="true" />
              New chat
            </button>
            <button
              type="button"
              className="chat-rail-close"
              aria-label="Close sessions"
              onClick={closeRail}
            >
              ✕
            </button>
          </div>
          <Input
            className="chat-search"
            aria-label="Search sessions"
            placeholder="Search chats"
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
                      <Popover.Root
                        open={actionsFor === entry.id}
                        onOpenChange={(open) =>
                          setActionsFor(open ? entry.id : null)
                        }
                      >
                        <Popover.Trigger asChild>
                          <button
                            type="button"
                            className="chat-row-actions"
                            aria-label={`Session actions for ${displayTitle(entry)}`}
                            aria-haspopup="menu"
                          >
                            ⋯
                          </button>
                        </Popover.Trigger>
                        <Popover.Portal>
                          <Popover.Content
                            className="chat-menu"
                            role="menu"
                            aria-label="Session actions"
                            side="bottom"
                            align="end"
                            sideOffset={6}
                            collisionPadding={8}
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
                          </Popover.Content>
                        </Popover.Portal>
                      </Popover.Root>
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
            ref={toggleRef}
            aria-expanded={railOpen}
            aria-label={railOpen ? "Hide sessions" : "Show sessions"}
            onClick={() => setRailOpen((open) => !open)}
          >
            <PanelLeft aria-hidden="true" />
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
          <div
            className={
              messages.length === 0 && !visiblePending
                ? "chat-thread chat-thread-empty"
                : "chat-thread"
            }
            role="log"
            aria-label="Conversation"
          >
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
                <div className="chat-welcome">
                  <h1>{greeting()}</h1>
                  <p>
                    Ask your agent anything — your first message starts a new
                    session.
                  </p>
                  <div className="chat-starters">
                    {STARTERS.map((prompt) => (
                      <button
                        type="button"
                        className="chat-starter"
                        key={prompt}
                        onClick={() => {
                          setDraft(prompt);
                          composerRef.current?.focus();
                        }}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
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
            <Textarea
              aria-label="Message"
              className="chat-input"
              placeholder="Ask your agent…"
              rows={1}
              ref={composerRef}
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
            <div className="chat-composer-row chat-composer-foot">
              <Popover.Root open={plusOpen} onOpenChange={setPlusOpen}>
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    className="chat-icon-button"
                    aria-label="Add to message"
                    aria-haspopup="menu"
                  >
                    <Plus aria-hidden="true" />
                  </button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    className="chat-menu chat-plus-menu"
                    role="menu"
                    aria-label="Add to message"
                    side="top"
                    align="start"
                    sideOffset={8}
                    collisionPadding={8}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className="chat-menu-item"
                      onClick={() => {
                        setPlusOpen(false);
                        fileRef.current?.click();
                      }}
                    >
                      <Paperclip aria-hidden="true" />
                      <span>Attach file</span>
                      <em>text</em>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="chat-menu-item"
                      disabled
                      title="Agent tools are configured on the Agents surface"
                    >
                      <Sparkles aria-hidden="true" />
                      <span>Skills</span>
                      <em>Soon</em>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="chat-menu-item"
                      disabled
                      title="No plugin host yet"
                    >
                      <Plug aria-hidden="true" />
                      <span>Plugins</span>
                      <em>Soon</em>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="chat-menu-item"
                      disabled
                      title="Chat carries text only — no image attachments yet"
                    >
                      <Camera aria-hidden="true" />
                      <span>Camera</span>
                      <em>Soon</em>
                    </button>
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
              <input
                ref={fileRef}
                type="file"
                className="chat-file"
                accept=".md,.markdown,.txt,.json,.csv,.log,.yml,.yaml"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void attachFile(file);
                }}
              />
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
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
              <Popover.Root
                open={reasoningOpen}
                onOpenChange={setReasoningOpen}
              >
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    className="chat-pill chat-reasoning-trigger"
                    aria-haspopup="menu"
                    aria-label={`Reasoning: ${reasoningLabel}`}
                    disabled={
                      !effectiveAgent ||
                      effectiveAgent.driver !== "openai-compatible"
                    }
                    title={
                      effectiveAgent &&
                      effectiveAgent.driver !== "openai-compatible"
                        ? "Reasoning effort is an OpenAI-compatible setting"
                        : "Reasoning effort"
                    }
                  >
                    {reasoningLabel}
                    <ChevronDown aria-hidden="true" />
                  </button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    className="chat-menu chat-reasoning-menu"
                    role="menu"
                    aria-label="Reasoning effort"
                    side="top"
                    align="end"
                    sideOffset={8}
                    collisionPadding={8}
                  >
                    {REASONING_LEVELS.map((level) => (
                      <button
                        type="button"
                        role="menuitem"
                        className="chat-menu-item"
                        key={level}
                        onClick={() => void chooseReasoning(level)}
                      >
                        <span>{level[0].toUpperCase() + level.slice(1)}</span>
                        {effectiveAgent?.reasoning === level && (
                          <Check aria-hidden="true" />
                        )}
                      </button>
                    ))}
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
              <Popover.Root
                open={modelOpen}
                onOpenChange={(open) => {
                  setModelOpen(open);
                  if (!open) {
                    setAddingModel(false);
                    setModelQuery("");
                  }
                }}
              >
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    className="chat-pill chat-model-trigger"
                    aria-haspopup="menu"
                    aria-label={`Model: ${modelLabel}`}
                    disabled={!effectiveAgent}
                  >
                    {modelLabel}
                    <ChevronDown aria-hidden="true" />
                  </button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    className="chat-menu chat-model-menu"
                    role="menu"
                    aria-label="Model picker"
                    side="top"
                    align="end"
                    sideOffset={8}
                    collisionPadding={8}
                  >
                    <input
                      className="chat-menu-search"
                      aria-label="Search models"
                      placeholder="Search models"
                      value={modelQuery}
                      onChange={(event) => setModelQuery(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.preventDefault();
                      }}
                    />
                    <div className="chat-menu-scroll">
                      {modelGroups.length === 0 && (
                        <p className="chat-menu-empty">
                          No model configured. Add one below.
                        </p>
                      )}
                      {modelGroups.map((group) => (
                        <section
                          className="chat-model-group"
                          key={group.driver}
                        >
                          <h4>{DRIVER_LABELS[group.driver].toUpperCase()}</h4>
                          {group.models.map((model) => (
                            <div className="chat-model-row" key={model}>
                              <button
                                type="button"
                                className="chat-star"
                                aria-pressed={stars.includes(model)}
                                aria-label={`${stars.includes(model) ? "Unstar" : "Star"} ${model}`}
                                onClick={() => toggleStar(model)}
                              >
                                <Star aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="chat-model-option"
                                onClick={() => void chooseModel(model)}
                              >
                                <span className="chat-model-name">{model}</span>
                                {effectiveAgent?.model === model && (
                                  <Check
                                    aria-hidden="true"
                                    className="chat-model-check"
                                  />
                                )}
                              </button>
                            </div>
                          ))}
                        </section>
                      ))}
                    </div>
                    {addingModel ? (
                      <div className="chat-model-add">
                        <input
                          autoFocus
                          aria-label="Custom model id"
                          placeholder="provider/model-id"
                          value={customModel}
                          onChange={(event) =>
                            setCustomModel(event.target.value)
                          }
                          onKeyDown={(event) => {
                            if (event.key !== "Enter") return;
                            event.preventDefault();
                            void chooseModel(customModel);
                          }}
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={!customModel.trim()}
                          onClick={() => void chooseModel(customModel)}
                        >
                          Use
                        </Button>
                      </div>
                    ) : (
                      <div className="chat-menu-foot">
                        <button
                          type="button"
                          onClick={() => void refreshAgents()}
                        >
                          <RefreshCw aria-hidden="true" />
                          Refresh models
                        </button>
                        <button
                          type="button"
                          onClick={() => setAddingModel(true)}
                        >
                          <Plus aria-hidden="true" />
                          Add custom model…
                        </button>
                      </div>
                    )}
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
              <button
                type="button"
                className={
                  listening
                    ? "chat-icon-button chat-listening"
                    : "chat-icon-button"
                }
                aria-label={listening ? "Stop dictation" : "Dictate"}
                aria-pressed={listening}
                disabled={!dictationSupported}
                title={
                  dictationSupported
                    ? "Dictate into the message"
                    : "Dictation isn't available in this browser"
                }
                onClick={toggleDictation}
              >
                <Mic aria-hidden="true" />
              </button>
              <Button
                type="submit"
                className="chat-send"
                aria-label="Send"
                disabled={
                  pending?.status === "pending" ||
                  draft.trim() === "" ||
                  !effectiveAgentId
                }
              >
                <ArrowUp aria-hidden="true" />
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
