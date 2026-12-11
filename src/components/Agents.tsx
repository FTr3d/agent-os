import { useEffect, useRef, useState } from "react";

import type {
  AgentConfig,
  AgentCreateRequest,
  AgentDriver,
  AgentKeyStatus,
  AgentToolId,
  AgentUpdateRequest,
  Route,
} from "../../shared/types";
import { api, ApiError, isDemo } from "../api";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Textarea } from "./ui/textarea";
import { ConfirmDialog } from "./ui/confirm-dialog";
import "./agents.css";

/** Driver labels for badges, selects and key-status rows. */
const DRIVER_LABELS: Record<AgentDriver, string> = {
  "openai-compatible": "OpenAI-compatible",
  "hermes-cloud": "Hermes cloud",
  "hermes-local": "Hermes local",
};

const DRIVER_ORDER: AgentDriver[] = [
  "openai-compatible",
  "hermes-cloud",
  "hermes-local",
];

/** Static tool list for the editor checkboxes; labels are human-readable. */
const TOOL_OPTIONS: { id: AgentToolId; label: string }[] = [
  { id: "note_search", label: "Search notes" },
  { id: "note_read", label: "Read notes" },
  { id: "date", label: "Current date" },
];

/** Editor draft; `agentId: null` is the create form. */
type Draft = {
  /** Identity of one editing session: survives field edits, new on open. */
  form: number;
  agentId: string | null;
  name: string;
  driver: AgentDriver;
  baseUrl: string;
  model: string;
  systemPrompt: string;
  playbook: string;
  tools: AgentToolId[];
  /** The route the agent's own turns run on; null = legacy driver fields. */
  defaultRouteId: string | null;
};

let nextFormId = 0;

/** Only the Agents state that belongs in the shared URL. */
export type AgentsStatePatch = { agentId?: string };

export type AgentsProps = {
  /** Deep link / Back-Forward selection (`?surface=Agents&agentId=…`). */
  initialAgentId?: string;
  onStateChange?: (patch: AgentsStatePatch) => void;
  /** Opens `?surface=Chat&sessionId=<new>` after a session is created. */
  onOpenChatSession?: (sessionId: string) => void;
};

function draftFor(agent: AgentConfig | null): Draft {
  return {
    form: ++nextFormId,
    ...(agent
      ? {
          agentId: agent.id,
          name: agent.name,
          driver: agent.driver,
          baseUrl: agent.baseUrl,
          model: agent.model,
          systemPrompt: agent.systemPrompt,
          playbook: agent.playbook,
          tools: [...agent.tools],
          defaultRouteId: agent.defaultRouteId ?? null,
        }
      : {
          agentId: null,
          name: "",
          driver: "openai-compatible",
          baseUrl: "",
          model: "",
          systemPrompt: "",
          playbook: "",
          tools: [],
          defaultRouteId: null,
        }),
  };
}

/**
 * Read-only credential presence per driver. The demo twin honestly reports
 * `set: false` for every driver, so demo mode suppresses the "key not set"
 * warning entirely instead of nagging about credentials it never needs.
 */
function keyStatusText(status: AgentKeyStatus): string {
  if (status.set) return "Key set";
  return isDemo ? "No key needed in demo" : "Key not set";
}

export function Agents({
  initialAgentId,
  onStateChange,
  onOpenChatSession,
}: AgentsProps) {
  const [agents, setAgents] = useState<AgentConfig[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [keys, setKeys] = useState<AgentKeyStatus[]>([]);
  /** Route table for the default-route picker; null with unavailable=true in the demo. */
  const [routes, setRoutes] = useState<Route[] | null>(null);
  const [routesUnavailable, setRoutesUnavailable] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pendingOps, setPendingOps] = useState(0);
  const [actionError, setActionError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<AgentConfig | null>(null);
  const [forceDelete, setForceDelete] = useState<AgentConfig | null>(null);

  const busy = pendingOps > 0;
  const stateChangeRef = useRef(onStateChange);
  stateChangeRef.current = onStateChange;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  /**
   * Each mount is one Agents activation. A late response must never outlive
   * the activation that started it: after leaving (or being replaced by) this
   * mount, no completion may publish or navigate anywhere.
   */
  const activationRef = useRef(0);
  /**
   * In-flight agent-list loads, kept as STATE (not a ref): a missing-id
   * rejection must wait for these — a list that predates a fresh create is
   * not authoritative — but when the last load settles the selection effect
   * has to re-run to re-evaluate that rejection. A ref-only counter leaves it
   * suspended forever, because decrementing a ref re-runs nothing.
   */
  const [listPending, setListPending] = useState(0);
  const listGenRef = useRef(0);
  /** The selection this component considers live (published or adopted). */
  const publishedIdRef = useRef<string | null | undefined>(undefined);

  function publishSelection(agentId: string | undefined) {
    publishedIdRef.current = agentId ?? null;
    stateChangeRef.current?.({ agentId });
  }

  async function refresh() {
    const generation = ++listGenRef.current;
    setListPending((count) => count + 1);
    try {
      const list = await api.agents();
      if (generation !== listGenRef.current) return; // superseded
      setAgents(list);
      setLoadError("");
    } catch (error) {
      if (generation !== listGenRef.current) return;
      setLoadError((error as Error).message);
    } finally {
      // Every settlement bumps state so the selection effect re-runs and a
      // deferred rejection is re-evaluated even when this response was
      // superseded and updated nothing else.
      setListPending((count) => count - 1);
    }
  }

  /** The saved agent becomes visible immediately, before the next refresh. */
  function mergeAgent(saved: AgentConfig) {
    setAgents((current) => {
      if (!current) return current;
      return current.some((entry) => entry.id === saved.id)
        ? current.map((entry) => (entry.id === saved.id ? saved : entry))
        : [...current, saved];
    });
  }

  useEffect(() => {
    const activation = ++activationRef.current;
    void refresh();
    let live = true;
    api
      .agentKeys()
      .then((list) => {
        if (live) setKeys(list);
      })
      .catch(() => {
        // Key status is advisory; a missing /agents/keys never blocks editing.
        if (live) setKeys([]);
      });
    // The default-route picker (agent-wiring T3/T7): routes come from the
    // server; the browser demo has none and the editor degrades to a hint.
    let liveRoutes = true;
    Promise.resolve(api.routes?.())
      .then((list) => {
        if (liveRoutes && list) {
          setRoutes(list);
          setRoutesUnavailable(false);
        }
      })
      .catch(() => {
        if (liveRoutes) {
          setRoutes(null);
          setRoutesUnavailable(true);
        }
      });
    return () => {
      live = false;
      liveRoutes = false;
      // Retire this activation; in-flight work may no longer act on its behalf.
      if (activationRef.current === activation) activationRef.current = 0;
    };
  }, []);

  /**
   * Deep links and Back/Forward are authoritative for the requested agent. A
   * selection this component published (or just adopted) echoes back through
   * `initialAgentId`; echoes never touch the live draft, so a create/duplicate
   * completion cannot be undone or judged against a stale agent list by its
   * own navigation. A missing id is only rejected once no agent load is still
   * in flight, so a request that predates a fresh create cannot clear it.
   */
  const requestedId = initialAgentId ?? null;
  useEffect(() => {
    if (requestedId === publishedIdRef.current) return; // echo of our state
    if (requestedId === null) {
      // Back/Forward (or a foreign publisher) dropped the selection.
      if (draftRef.current) setDraft(null);
      publishedIdRef.current = null;
      return;
    }
    const found = agents?.find((entry) => entry.id === requestedId);
    if (found) {
      publishedIdRef.current = requestedId;
      setDraft(draftFor(found));
      return;
    }
    // Wait for authoritative data: `listPending` is state, so this re-runs
    // when the last in-flight load settles — including one whose response was
    // superseded and never touched `agents`.
    if (!agents || listPending > 0) return;
    // A stale id fails back to the grid and is dropped from the URL.
    if (draftRef.current) setDraft(null);
    publishSelection(undefined);
  }, [requestedId, agents, listPending]);

  function openCreate() {
    setActionError("");
    setDraft(draftFor(null));
    publishSelection(undefined);
  }

  function openEdit(target: AgentConfig) {
    setActionError("");
    setDraft(draftFor(target));
    publishSelection(target.id);
  }

  function closeEditor() {
    setDraft(null);
    setActionError("");
    publishSelection(undefined);
  }

  function patchDraft(patch: Partial<Draft>) {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }

  function toggleTool(tool: AgentToolId, checked: boolean) {
    setDraft((current) => {
      if (!current) return current;
      const tools = checked
        ? [...new Set([...current.tools, tool])]
        : current.tools.filter((entry) => entry !== tool);
      return { ...current, tools };
    });
  }

  const canSave =
    !!draft &&
    draft.name.trim() !== "" &&
    (draft.driver !== "openai-compatible" || draft.baseUrl.trim() !== "");

  function payloadFor(source: Draft): AgentCreateRequest {
    return {
      name: source.name.trim(),
      driver: source.driver,
      model: source.model.trim(),
      // baseUrl is only meaningful for openai-compatible; hermes carry "".
      baseUrl:
        source.driver === "openai-compatible" ? source.baseUrl.trim() : "",
      systemPrompt: source.systemPrompt,
      playbook: source.playbook,
      tools: [...source.tools],
      defaultRouteId: source.defaultRouteId,
    };
  }

  async function save() {
    const started = draft;
    if (!started || !canSave || busy) return;
    const activation = activationRef.current;
    setPendingOps((count) => count + 1);
    setActionError("");
    try {
      const saved =
        started.agentId === null
          ? await api.createAgent(payloadFor(started))
          : await api.updateAgent(started.agentId, payloadFor(started));
      if (activationRef.current !== activation) return;
      // The saved agent enters the local list BEFORE its selection is
      // published: the selection effect must never judge a just-created id
      // against a list that predates it.
      mergeAgent(saved);
      void refresh();
      const current = draftRef.current;
      if (current === started) {
        // Untouched since the click: adopt the server-normalized values.
        setDraft(draftFor(saved));
      } else if (current && current.form === started.form) {
        // Edited while the request was in flight: the later edits win. Only
        // attach the new id to a create form so a second save updates it
        // instead of creating a duplicate.
        if (started.agentId === null)
          setDraft({ ...current, agentId: saved.id });
      } else {
        return; // closed or replaced while pending: respect that
      }
      publishSelection(saved.id);
    } catch (error) {
      if (activationRef.current !== activation) return;
      setActionError((error as Error).message);
    } finally {
      setPendingOps((count) => count - 1);
    }
  }

  async function duplicate() {
    const started = draft;
    if (!started?.agentId || busy) return;
    const activation = activationRef.current;
    setPendingOps((count) => count + 1);
    setActionError("");
    try {
      const copy = await api.createAgent({
        ...payloadFor(started),
        name: `${started.name.trim()} copy`,
      });
      if (activationRef.current !== activation) return;
      mergeAgent(copy);
      void refresh();
      // Only adopt the copy when the form was untouched: later edits belong
      // to the original agent and must not be swallowed by the switch.
      if (draftRef.current !== started) return;
      setDraft(draftFor(copy));
      publishSelection(copy.id);
    } catch (error) {
      if (activationRef.current !== activation) return;
      setActionError((error as Error).message);
    } finally {
      setPendingOps((count) => count - 1);
    }
  }

  /** `force` also removes the agent's chat sessions (server-side trash). */
  async function performDelete(target: AgentConfig, force: boolean) {
    const form = draftRef.current;
    const activation = activationRef.current;
    setPendingOps((count) => count + 1);
    setActionError("");
    try {
      await api.deleteAgent(target.id, force);
      if (activationRef.current !== activation) return;
      setConfirmDelete(null);
      setForceDelete(null);
      setAgents((current) =>
        current ? current.filter((entry) => entry.id !== target.id) : current,
      );
      void refresh();
      // Close only the editor that owned this delete; a form opened while the
      // request was in flight stays open.
      const current = draftRef.current;
      if (current === null || (form !== null && current.form === form.form)) {
        setDraft(null);
        publishSelection(undefined);
      }
    } catch (error) {
      if (activationRef.current !== activation) return;
      if (!force && error instanceof ApiError && error.status === 409) {
        // Sessions are bound to this agent: surface the force option.
        setConfirmDelete(null);
        setForceDelete(target);
      } else {
        setActionError((error as Error).message);
      }
    } finally {
      setPendingOps((count) => count - 1);
    }
  }

  async function newSession(target: AgentConfig) {
    const activation = activationRef.current;
    setActionError("");
    try {
      const created = await api.createChatSession({ agentId: target.id });
      // The session is created, but a late response must never yank the user
      // out of whatever surface they moved to while the request was pending.
      if (activationRef.current !== activation) return;
      onOpenChatSession?.(created.id);
    } catch (error) {
      if (activationRef.current !== activation) return;
      setActionError((error as Error).message);
    }
  }

  const unsetKeyWarning =
    !isDemo && keys.length > 0 && keys.some((entry) => !entry.set);

  return (
    <div className="agents-surface">
      <div className="ag-toolbar">
        <div>
          <h2>Agent roster</h2>
          <p className="ag-caption">
            Drivers, models, prompts and tools. Last-used is not tracked yet.
          </p>
        </div>
        <Button onClick={openCreate}>New agent</Button>
      </div>
      {actionError && (
        <div className="ag-alert" role="alert">
          {actionError}
        </div>
      )}
      {loadError && (
        <div className="ag-alert" role="alert">
          {loadError}
        </div>
      )}
      {agents && agents.length === 0 && (
        <p className="ag-empty" role="status">
          No agents yet. Create one to chat with it.
        </p>
      )}
      {agents && agents.length > 0 && (
        <ul className="ag-grid" aria-label="Agents">
          {agents.map((entry) => (
            <li key={entry.id}>
              <Card className="ag-card" role="group" aria-label={entry.name}>
                <CardHeader>
                  <CardTitle>
                    <h3 className="ag-card-title">{entry.name}</h3>
                  </CardTitle>
                  <Badge variant="outline">{DRIVER_LABELS[entry.driver]}</Badge>
                </CardHeader>
                <CardContent>
                  <p className="ag-model">{entry.model || "No model set"}</p>
                  <p className="ag-tools">
                    {entry.tools.length === 1
                      ? "1 tool"
                      : `${entry.tools.length} tools`}
                  </p>
                </CardContent>
                <CardFooter>
                  <Button size="sm" onClick={() => void newSession(entry)}>
                    New session
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openEdit(entry)}
                  >
                    Edit
                  </Button>
                </CardFooter>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        open={draft !== null}
        onOpenChange={(open) => {
          if (!open) closeEditor();
        }}
      >
        <DialogContent
          className="ag-editor"
          aria-label={draft?.agentId ? "Edit agent" : "New agent"}
        >
          <DialogHeader>
            <DialogTitle>
              {draft?.agentId ? "Edit agent" : "New agent"}
            </DialogTitle>
            <DialogDescription>
              Name, driver, model, prompts and tools for this agent.
            </DialogDescription>
          </DialogHeader>
          {draft && (
            <form
              className="ag-form"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <div className="ag-field">
                <Label htmlFor="agent-name">Name</Label>
                <Input
                  id="agent-name"
                  value={draft.name}
                  onChange={(event) => patchDraft({ name: event.target.value })}
                />
              </div>
              <div className="ag-field">
                <Label htmlFor="agent-driver">Driver</Label>
                <Select
                  value={draft.driver}
                  onValueChange={(value) =>
                    patchDraft({ driver: value as AgentDriver })
                  }
                >
                  <SelectTrigger
                    type="button"
                    id="agent-driver"
                    aria-label="Driver"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DRIVER_ORDER.map((driver) => (
                      <SelectItem key={driver} value={driver}>
                        {DRIVER_LABELS[driver]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {draft.driver === "openai-compatible" && (
                <div className="ag-field">
                  <Label htmlFor="agent-base-url">Base URL</Label>
                  <Input
                    id="agent-base-url"
                    value={draft.baseUrl}
                    placeholder="https://api.openai.com/v1"
                    onChange={(event) =>
                      patchDraft({ baseUrl: event.target.value })
                    }
                  />
                </div>
              )}
              <div className="ag-field">
                <Label htmlFor="agent-model">Model</Label>
                <Input
                  id="agent-model"
                  value={draft.model}
                  onChange={(event) =>
                    patchDraft({ model: event.target.value })
                  }
                />
              </div>
              <div className="ag-field">
                <Label htmlFor="agent-default-route">Default route</Label>
                {routesUnavailable ? (
                  <p className="ag-keys-note">
                    The route picker is unavailable here: this view has no
                    server route table.
                  </p>
                ) : (
                  <Select
                    value={draft.defaultRouteId ?? "legacy"}
                    onValueChange={(value) =>
                      patchDraft({
                        defaultRouteId: value === "legacy" ? null : value,
                      })
                    }
                  >
                    <SelectTrigger
                      type="button"
                      id="agent-default-route"
                      aria-label="Default route"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="legacy">
                        Legacy driver fields (no route)
                      </SelectItem>
                      {(routes ?? []).map((route) => (
                        <SelectItem key={route.id} value={route.id}>
                          {route.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <p className="ag-keys-note">
                  The agent's own turns run on this route when its credential
                  has a key; otherwise the driver fields above serve.
                </p>
              </div>
              <div className="ag-field">
                <Label htmlFor="agent-system-prompt">System prompt</Label>
                <Textarea
                  id="agent-system-prompt"
                  value={draft.systemPrompt}
                  onChange={(event) =>
                    patchDraft({ systemPrompt: event.target.value })
                  }
                />
              </div>
              <div className="ag-field">
                <Label htmlFor="agent-playbook">Playbook</Label>
                <Textarea
                  id="agent-playbook"
                  value={draft.playbook}
                  onChange={(event) =>
                    patchDraft({ playbook: event.target.value })
                  }
                />
              </div>
              <fieldset className="ag-field ag-tools-field">
                <legend>Tools</legend>
                {TOOL_OPTIONS.map((tool) => (
                  <div className="ag-tool-row" key={tool.id}>
                    <Checkbox
                      id={`agent-tool-${tool.id}`}
                      aria-label={tool.label}
                      checked={draft.tools.includes(tool.id)}
                      onCheckedChange={(checked) =>
                        toggleTool(tool.id, checked === true)
                      }
                    />
                    <Label htmlFor={`agent-tool-${tool.id}`}>
                      {tool.label}
                    </Label>
                  </div>
                ))}
              </fieldset>
              <section className="ag-keys" aria-label="Driver key status">
                <h3>Driver key status</h3>
                <p className="ag-keys-note">
                  Read-only, straight from the server environment. Key values
                  are never shown.
                </p>
                {keys.map((status) => (
                  <div className="ag-key-row" key={status.driver}>
                    <span className="ag-key-driver">
                      {DRIVER_LABELS[status.driver]}
                    </span>
                    <span
                      className={
                        status.set
                          ? "ag-key-state"
                          : isDemo
                            ? "ag-key-state"
                            : "ag-key-state ag-key-unset"
                      }
                    >
                      {keyStatusText(status)}
                    </span>
                  </div>
                ))}
                {keys.length === 0 && (
                  <p className="ag-keys-note">Key status unavailable.</p>
                )}
                {unsetKeyWarning && (
                  <p className="ag-key-warning">
                    A credential is required only by endpoints that enforce
                    authentication — keyless local endpoints still run without
                    one. Set keys in the server environment before calling
                    authenticated endpoints.
                  </p>
                )}
              </section>
              <DialogFooter className="ag-actions">
                <Button type="submit" disabled={!canSave || busy}>
                  Save agent
                </Button>
                {draft.agentId !== null && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void duplicate()}
                    >
                      Duplicate
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={busy}
                      onClick={() => {
                        const target = agents?.find(
                          (entry) => entry.id === draft.agentId,
                        );
                        if (target) setConfirmDelete(target);
                      }}
                    >
                      Delete
                    </Button>
                  </>
                )}
                <Button type="button" variant="ghost" onClick={closeEditor}>
                  Cancel
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete agent?"
        description="The agent configuration is removed. Chat sessions are kept unless you force deletion later."
        confirmLabel="Delete agent"
        cancelLabel="Cancel"
        destructive
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          if (confirmDelete) void performDelete(confirmDelete, false);
        }}
      />
      <ConfirmDialog
        open={forceDelete !== null}
        title="Agent still has chat sessions"
        description="This agent still has chat sessions. Deleting it now also moves those chat sessions (and their transcripts) to trash. Cancel to keep everything."
        confirmLabel="Delete agent and sessions"
        cancelLabel="Cancel"
        destructive
        onCancel={() => setForceDelete(null)}
        onConfirm={() => {
          if (forceDelete) void performDelete(forceDelete, true);
        }}
      />
    </div>
  );
}
