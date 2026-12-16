import { useRef, useState } from "react";
import type {
  Calendar,
  ImportCalendarRequest,
  ImportCalendarResult,
} from "../../../shared/types";

/**
 * The import panel (calendar plan Task 6): a name, an .ics file picker or a
 * feed URL — one of the two — becomes (or refreshes) a read-only snapshot
 * calendar. Provider help explains where Google, Outlook and iCloud keep
 * their files and links; already-imported calendars list underneath with
 * their `RO` badge, because every row they hold is feed-owned.
 *
 * All request state is local: the panel calls `onImport` with the normalized
 * request and renders the answer (created/updated/skipped counts) or the
 * failure; the owner refreshes its calendar bundle in the background and
 * keeps this panel open until the person closes it, so a failed import's
 * entered values survive and a successful one can be repeated (the
 * re-import-diff story) without reopening.
 */

function errorMessage(error: unknown, fallback: string): string {
  return (error as Error).message || fallback;
}

/** Read the picked file's text (FileReader: jsdom and old browsers too). */
function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () =>
      reject(reader.error ?? new Error("The file could not be read"));
    reader.readAsText(file);
  });
}

/** A readable default name from the picked file or feed link. */
function suggestName(file: File | null, url: string): string {
  if (file) return file.name.replace(/\.ics$/i, "").trim();
  if (url.trim()) {
    try {
      const parsed = new URL(url.trim());
      const last = parsed.pathname.split("/").filter(Boolean).pop() ?? "";
      return (last.replace(/\.ics$/i, "") || parsed.hostname).trim();
    } catch {
      return "";
    }
  }
  return "";
}

export function ImportCalendar({
  calendars,
  onCancel,
  onImport,
}: {
  /** Every calendar row; the read-only ones list with their `RO` badge. */
  calendars: Calendar[];
  onCancel: () => void;
  /** Submit one import request; resolves with the feed's outcome. */
  onImport: (input: ImportCalendarRequest) => Promise<ImportCalendarResult>;
}) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ImportCalendarResult | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const readOnly = calendars.filter(
    (calendar) => calendar.kind === "imported" || calendar.read_only,
  );
  const ready = !busy && (file !== null || url.trim() !== "");

  async function submit(): Promise<void> {
    if (!ready) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      // The file read belongs inside the guarded region: a failed read
      // must surface as an error and release busy, never lock the panel.
      const finalName = name.trim() || suggestName(file, url);
      const request: ImportCalendarRequest = file
        ? { name: finalName, content: await readFileText(file) }
        : { name: finalName, url: url.trim() };
      setResult(await onImport(request));
      setName("");
      setUrl("");
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
    } catch (caught) {
      setError(errorMessage(caught, "The calendar could not be imported."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="calendar-viewpanel import-calendar"
      data-testid="import-calendar"
      aria-label="Import a calendar"
    >
      <h3>Import a calendar</h3>
      <p className="muted view-builder-hint">
        Import a Google, Outlook or iCloud calendar as a read-only snapshot:
        this workspace follows the feed, it never writes back to it.
      </p>
      {error ? (
        <p className="notice error" role="alert" data-testid="import-error">
          {error}
        </p>
      ) : null}
      {result ? (
        <p className="notice" role="status" data-testid="import-result">
          Imported {result.imported}, updated {result.updated}, skipped{" "}
          {result.skipped} — “{result.calendar.name}” is ready and read-only.
        </p>
      ) : null}
      <div className="view-builder-grid">
        <label className="view-builder-field">
          <span>Calendar name</span>
          <input
            type="text"
            data-testid="import-name"
            aria-label="Calendar name"
            value={name}
            placeholder={suggestName(file, url) || "My imported calendar"}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="view-builder-field">
          <span>.ics file</span>
          <input
            type="file"
            data-testid="import-file"
            aria-label="Calendar file"
            accept=".ics,text/calendar"
            disabled={busy}
            ref={fileInput}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setError("");
              setResult(null);
            }}
          />
        </label>
        <label className="view-builder-field">
          <span>Or feed URL</span>
          <input
            type="url"
            data-testid="import-url"
            aria-label="Feed URL"
            value={url}
            placeholder="https://example.com/calendar.ics"
            disabled={busy || file !== null}
            onChange={(e) => {
              setUrl(e.target.value);
              setError("");
              setResult(null);
            }}
          />
        </label>
      </div>
      <details className="view-builder-field" data-testid="import-help">
        <summary>Where do I find a calendar file or link?</summary>
        <ul>
          <li>
            <strong>Google Calendar:</strong> Settings → Import &amp; export →
            Export to download an .ics file, or open the calendar's settings and
            copy its “Secret address in iCal format”.
          </li>
          <li>
            <strong>Outlook:</strong> Calendar → Share → Publish a calendar for
            an ICS link, or File → Save Calendar for an .ics file.
          </li>
          <li>
            <strong>iCloud:</strong> icloud.com/calendar → share a calendar
            publicly for its link, or export the .ics from the Calendar app.
          </li>
        </ul>
      </details>
      <div className="view-builder-actions">
        <button
          type="button"
          data-testid="import-cancel"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          data-testid="import-submit"
          disabled={!ready}
          title={
            file !== null || url.trim() !== ""
              ? undefined
              : "Choose an .ics file or paste a feed URL first"
          }
          onClick={() => void submit()}
        >
          {busy ? "Importing…" : "Import calendar"}
        </button>
      </div>

      <div className="view-builder-field" data-testid="imported-calendars">
        <span>Imported calendars</span>
        {readOnly.length === 0 ? (
          <p className="muted view-builder-hint" data-testid="imported-none">
            Nothing imported yet.
          </p>
        ) : (
          <ul className="import-calendar-list">
            {readOnly.map((calendar) => (
              <li
                key={calendar.id}
                data-testid={`imported-calendar-${calendar.id}`}
              >
                <span
                  className="view-calendar-dot"
                  style={{ background: calendar.color }}
                  aria-hidden="true"
                />
                {calendar.name}
                <span
                  className="import-calendar-ro"
                  title="Read-only: this feed is followed, not written"
                >
                  RO
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
