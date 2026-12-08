import { useEffect, useRef, useState } from "react";

import type {
  AgentConfig,
  AgentCreateRequest,
  AgentDriver,
  AgentKeyStatus,
  AgentToolId,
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
  agentId: string | null;
  name: string;
  driver: AgentDriver;
  baseUrl: string;
  model: string;
  systemPrompt: string;
  playbook: string;
  tools: AgentToolId[];
};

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
  return agent
    ? {
        agentId: agent.id,
        name: agent.name,
        driver: agent.driver,
        baseUrl: agent.baseUrl,
        model: agent.model,
        systemPrompt: agent.systemPrompt,
        playbook: agent.playbook,
        tools: [...agent.tools],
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
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<AgentConfig | null>(null);
  const [forceDelete, setForceDelete] = useState<AgentConfig | null>(null);

  const stateChangeRef = useRef(onStateChange);
  stateChangeRef.current = onStateChange;
  const draftRef = useRef(draft);
  draftRef.current = draft;

  async function refresh() {
    try {
      setAgents(await api.agents());
      setLoadError("");
    } catch (error) {
      setLoadError((error as Error).message);
    }
  }

  useEffect(() => {
    let live = true;
    api
      .agents()
      .then((list) => {
        if (live) setAgents(list);
      })
      .catch((error) => {
        if (live) setLoadError((error as Error).message);
      });
    api
      .agentKeys()
      .then((list) => {
        if (live) setKeys(list);
      })
      .catch(() => {
        // Key status is advisory; a missing /agents/keys never blocks editing.
        if (live) setKeys([]);
      });
    return () => {
      live = false;
    };
  }, []);

  /**
   * Deep links and Back/Forward are authoritative for the requested agent.
   * Locally published selections echo back through `initialAgentId` and are
   * adopted idempotently; a create form is never clobbered by a null request.
   */
  const requestedId = initialAgentId ?? null;
  const requestedIdRef = useRef(requestedId);
  useEffect(() => {
    const adopt = (id: string) => {
      const found = agents?.find((entry) => entry.id === id);
      if (found) {
        setDraft(draftFor(found));
        return;
      }
      if (!agents) return; // still loading; re-run when the list lands
      // A stale id fails back to the grid and is dropped from the URL.
      if (draftRef.current?.agentId !== null) setDraft(null);
      stateChangeRef.current?.({ agentId: undefined });
    };
    if (requestedIdRef.current !== requestedId) {
      requestedIdRef.current = requestedId;
      if (requestedId) {
        adopt(requestedId);
      } else if (draftRef.current?.agentId !== null) {
        setDraft(null);
      }
      return;
    }
    if (requestedId && agents && draftRef.current?.agentId !== requestedId) {
      adopt(requestedId);
    }
  }, [requestedId, agents]);

  function openCreate() {
    setActionError("");
    setDraft(draftFor(null));
    stateChangeRef.current?.({ agentId: undefined });
  }

  function openEdit(target: AgentConfig) {
    setActionError("");
    setDraft(draftFor(target));
    stateChangeRef.current?.({ agentId: target.id });
  }

  function closeEditor() {
    setDraft(null);
    setActionError("");
    stateChangeRef.current?.({ agentId: undefined });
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
    };
  }

  async function save() {
    if (!draft || !canSave || busy) return;
    setBusy(true);
    setActionError("");
    try {
      const saved =
        draft.agentId === null
          ? await api.createAgent(payloadFor(draft))
          : await api.updateAgent(draft.agentId, payloadFor(draft));
      setDraft(draftFor(saved));
      stateChangeRef.current?.({ agentId: saved.id });
      await refresh();
    } catch (error) {
      setActionError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function duplicate() {
    if (!draft?.agentId || busy) return;
    setBusy(true);
    setActionError("");
    try {
      const copy = await api.createAgent({
        ...payloadFor(draft),
        name: `${draft.name.trim()} copy`,
      });
      setDraft(draftFor(copy));
      stateChangeRef.current?.({ agentId: copy.id });
      await refresh();
    } catch (error) {
      setActionError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** `force` also removes the agent's chat sessions (server-side trash). */
  async function performDelete(target: AgentConfig, force: boolean) {
    setBusy(true);
    setActionError("");
    try {
      await api.deleteAgent(target.id, force);
      setConfirmDelete(null);
      setForceDelete(null);
      setDraft(null);
      stateChangeRef.current?.({ agentId: undefined });
      await refresh();
    } catch (error) {
      if (!force && error instanceof ApiError && error.status === 409) {
        // Sessions are bound to this agent: surface the force option.
        setConfirmDelete(null);
        setForceDelete(target);
      } else {
        setActionError((error as Error).message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function newSession(target: AgentConfig) {
    setActionError("");
    try {
      const created = await api.createChatSession({ agentId: target.id });
      onOpenChatSession?.(created.id);
    } catch (error) {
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
                    Running an agent whose driver has no credential will fail
                    until its key is set in the server environment.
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
