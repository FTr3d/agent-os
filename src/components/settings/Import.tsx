import { useState } from "react";

import type {
  HermesImportApplyResult,
  HermesImportPreview,
} from "../../../shared/types";
import { api, ApiError } from "../../client/api";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import "./providers.css";

/**
 * Settings -> Import (agent-wiring plan, T6/T7): paste a Hermes config.yaml,
 * see the PREVIEW diff merged by name, tick what should land, and apply the
 * selection. Preview never writes; apply writes exactly the ticked items.
 * stdio servers are shown as skipped — they run on their own machine.
 */
export function ImportPanel({ onClose }: { onClose?: () => void }) {
  const [config, setConfig] = useState("");
  const [preview, setPreview] = useState<HermesImportPreview | null>(null);
  const [applied, setApplied] = useState<HermesImportApplyResult | null>(null);
  const [selectedRoutes, setSelectedRoutes] = useState<Set<string>>(new Set());
  const [selectedConnections, setSelectedConnections] = useState<Set<string>>(
    new Set(),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function showPreview() {
    setError("");
    setMessage("");
    setApplied(null);
    setLoading(true);
    try {
      const result = await api.importHermesPreview(config);
      setPreview(result);
      setSelectedRoutes(
        new Set(
          result.routes.filter((item) => item.ticked).map((item) => item.name),
        ),
      );
      setSelectedConnections(
        new Set(
          result.connections
            .filter((item) => item.ticked)
            .map((item) => item.name),
        ),
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Preview failed.");
    } finally {
      setLoading(false);
    }
  }

  async function apply() {
    if (!preview) return;
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const result = await api.importHermesApply({
        config,
        apply: {
          routes: [...selectedRoutes],
          connections: [...selectedConnections],
        },
      });
      setApplied(result);
      setMessage(
        "Applied. Preview the same file again to verify the empty diff.",
      );
      const fresh = await api.importHermesPreview(config);
      setPreview(fresh);
      setSelectedRoutes(
        new Set(
          fresh.routes.filter((item) => item.ticked).map((item) => item.name),
        ),
      );
      setSelectedConnections(
        new Set(
          fresh.connections
            .filter((item) => item.ticked)
            .map((item) => item.name),
        ),
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Apply failed.");
    } finally {
      setLoading(false);
    }
  }

  const actionable =
    (preview?.routes ?? []).filter(
      (item) => item.ticked && selectedRoutes.has(item.name),
    ).length +
    (preview?.connections ?? []).filter(
      (item) => item.ticked && selectedConnections.has(item.name),
    ).length;

  return (
    <div
      className="import-panel"
      role="region"
      aria-label="Import Hermes config"
    >
      <div className="wiring-header">
        <h2>Import Hermes config</h2>
        {onClose && (
          <Button variant="outline" onClick={onClose} aria-label="Close panel">
            Close
          </Button>
        )}
      </div>
      {error && <p className="wiring-error">{error}</p>}
      {message && <p className="wiring-note">{message}</p>}
      {applied && (
        <section
          className="wiring-section"
          aria-labelledby="import-applied-heading"
        >
          <h3 id="import-applied-heading">Last apply</h3>
          <ul className="wiring-list" aria-label="Applied items">
            {applied.appliedRoutes.map((route) => (
              <li key={route.id} className="wiring-row">
                <Badge>{route.action}</Badge>
                <span className="wiring-name">{route.name}</span>
              </li>
            ))}
            {applied.appliedConnections.map((connection) => (
              <li key={connection.id} className="wiring-row">
                <Badge variant="outline">{connection.action}</Badge>
                <span className="wiring-name">{connection.name}</span>
                <span className="wiring-meta">connection</span>
              </li>
            ))}
            {applied.appliedRoutes.length === 0 &&
              applied.appliedConnections.length === 0 && (
                <li className="wiring-note">
                  Nothing changed — the diff was empty.
                </li>
              )}
          </ul>
        </section>
      )}

      <section
        className="wiring-section"
        aria-labelledby="import-paste-heading"
      >
        <h3 id="import-paste-heading">Paste config.yaml</h3>
        <Label htmlFor="import-config">Hermes config.yaml</Label>
        <Textarea
          id="import-config"
          className="wiring-pre"
          rows={10}
          value={config}
          onChange={(event) => setConfig(event.target.value)}
          placeholder={
            "delegation:\n  backends:\n    model_map:\n      options:\n        - name: …"
          }
        />
        <Button
          onClick={() => void showPreview()}
          disabled={loading || !config.trim()}
        >
          Preview
        </Button>
      </section>

      {preview && (
        <section
          className="wiring-section"
          aria-labelledby="import-preview-heading"
        >
          <h3 id="import-preview-heading">Preview</h3>
          <ul className="wiring-list" aria-label="Imported routes">
            {preview.routes.map((item) => (
              <li key={item.name} className="wiring-row">
                <div className="wiring-row-main">
                  {(() => {
                    const checked = selectedRoutes.has(item.name);
                    return (
                      <input
                        type="checkbox"
                        aria-label={`Import ${item.name}`}
                        checked={checked}
                        disabled={!item.ticked}
                        onChange={() => {
                          const next = new Set(selectedRoutes);
                          if (checked) next.delete(item.name);
                          else next.add(item.name);
                          setSelectedRoutes(next);
                        }}
                      />
                    );
                  })()}
                  <Badge
                    variant={
                      item.action === "unchanged"
                        ? "outline"
                        : item.action === "update"
                          ? "secondary"
                          : "default"
                    }
                  >
                    {item.action}
                  </Badge>
                  <span className="wiring-name">{item.name}</span>
                  <span className="wiring-meta">
                    {item.provider} · {item.model}
                    {item.reasoningEffort ? ` · ${item.reasoningEffort}` : ""}
                  </span>
                </div>
                <p className="wiring-note">{item.description}</p>
                {item.fallbackNames.length > 0 && (
                  <p className="wiring-note">
                    fallbacks: {item.fallbackNames.join(" → ")}
                    {item.unresolvedFallbacks.length > 0 &&
                      ` (unresolved: ${item.unresolvedFallbacks.join(", ")})`}
                  </p>
                )}
                <p className="wiring-note">
                  {item.credential.id
                    ? item.credential.needsKey
                      ? `credential ${item.credential.label} (needs key)`
                      : `credential ${item.credential.label}`
                    : `new placeholder credential: ${item.credential.label} — needs key`}
                </p>
              </li>
            ))}
          </ul>

          {preview.connections.length > 0 && (
            <>
              <h3>Connections</h3>
              <ul className="wiring-list" aria-label="Imported connections">
                {preview.connections.map((connection) => (
                  <li key={connection.name} className="wiring-row">
                    <div className="wiring-row-main">
                      <input
                        type="checkbox"
                        aria-label={`Import connection ${connection.name}`}
                        checked={selectedConnections.has(connection.name)}
                        disabled={!connection.ticked}
                        onChange={() => {
                          const next = new Set(selectedConnections);
                          if (selectedConnections.has(connection.name))
                            next.delete(connection.name);
                          else next.add(connection.name);
                          setSelectedConnections(next);
                        }}
                      />
                      <Badge
                        variant={
                          connection.action === "unchanged"
                            ? "outline"
                            : "default"
                        }
                      >
                        {connection.action}
                      </Badge>
                      <span className="wiring-name">{connection.name}</span>
                      <span className="wiring-meta">
                        {connection.transport} · {connection.url}
                        {connection.hasToken ? " · token present" : ""}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          {preview.keptRoutes.length > 0 && (
            <p className="wiring-note">
              Untouched (absent from the import):{" "}
              {preview.keptRoutes.map((route) => route.name).join(", ")}
            </p>
          )}
          {preview.keptConnections.length > 0 && (
            <p className="wiring-note">
              Connections untouched:{" "}
              {preview.keptConnections
                .map((connection) => connection.name)
                .join(", ")}
            </p>
          )}
          {preview.skipped.length > 0 && (
            <div>
              <h3>Skipped — stdio servers run on your machine</h3>
              <ul className="wiring-list" aria-label="Skipped servers">
                {preview.skipped.map((entry) => (
                  <li key={entry.name} className="wiring-row">
                    <span className="wiring-name">{entry.name}</span>
                    <span className="wiring-meta">{entry.reason}</span>
                    {entry.command && (
                      <code className="wiring-pre">{entry.command}</code>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {preview.warnings.length > 0 && (
            <ul className="wiring-note" aria-label="Warnings">
              {preview.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}

          <Button
            onClick={() => void apply()}
            disabled={loading || actionable === 0}
          >
            Apply selected ({actionable})
          </Button>
        </section>
      )}
    </div>
  );
}

export default ImportPanel;
