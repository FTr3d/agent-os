import { useEffect, useState } from "react";
import type { Task } from "../../shared/types";
import { api, isDemo } from "../api";
import type { Surface } from "./Sidebar";
export function Today({
  navigate,
  openWork,
}: {
  navigate: (s: Surface) => void;
  openWork: (task: Task) => void;
}) {
  const [tasks, setTasks] = useState<Task[]>([]),
    [count, setCount] = useState<number | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    Promise.all([api.tasks(), api.entries()])
      .then(([t, e]) => {
        setTasks(t);
        setCount(e.filter((e) => e.kind === "file").length);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  const available = tasks.filter((t) => ["ready", "doing"].includes(t.status));
  return (
    <div className="today-layout">
      <section className="focus-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">THE NEXT USEFUL THING</span>
            <h2>Ready for your attention</h2>
          </div>
          <button className="link-button" onClick={() => navigate("Kanban")}>
            View board ↗
          </button>
        </div>
        {error && (
          <div role="alert" className="notice error">
            {error}
          </div>
        )}
        {loading ? (
          <p className="muted">Loading local tasks…</p>
        ) : available.length ? (
          available.map((t) => (
            <article className="focus-task" key={t.id}>
              <div>
                <span className={"badge " + t.status}>
                  {t.status === "doing" ? "◉ In progress" : "○ Ready"}
                </span>
                <h3>{t.title}</h3>
                <p>{t.brief}</p>
              </div>
              <button className="primary" onClick={() => openWork(t)}>
                Open Work ↗
              </button>
            </article>
          ))
        ) : (
          <div className="calm-empty">
            <span>○</span>
            <h3>Nothing prepared yet.</h3>
            <p>Give an intention a brief, then move it to Ready.</p>
            <button onClick={() => navigate("Kanban")}>Open Kanban</button>
          </div>
        )}
        <div className="boundary-note">
          <span className="eyebrow">A DELIBERATE STARTING POINT</span>
          <h3>
            {isDemo
              ? "Sample data. Browser storage. No agent connected."
              : "Your files are real. The agent connection is not here yet."}
          </h3>
          <p>
            {isDemo
              ? "Notes and tasks are samples stored in this browser only. Nothing reads or writes your filesystem. Work is a labeled simulation, not Hermes execution."
              : "X reads and writes local Markdown. Tasks persist in local JSON. Work offers a labeled simulation, never a claim that Hermes ran."}
          </p>
        </div>
      </section>
      <aside className="today-rail">
        <section className="rail-section">
          <p className="eyebrow">YOUR KNOWLEDGE</p>
          <h2>A place to think.</h2>
          <p>
            {isDemo
              ? "Sample notes for exploring. Clearing site data deletes your changes."
              : "Notes that stay yours. Plain text you can open beyond this app."}
          </p>
          <div className="file-summary">
            ▧ <strong>{count === null ? "—" : count}</strong> Markdown{" "}
            {count === 1 ? "file" : "files"}
          </div>
          <button onClick={() => navigate("X Workspace")}>
            Open X Workspace ↗
          </button>
        </section>
        <section className="rail-section">
          <p className="eyebrow">CONNECTIONS</p>
          <div className="integration-row">
            <strong>Hermes</strong>
            <span className="badge warning">○ Disconnected</span>
          </div>
          <div className="integration-row">
            <strong>Google Calendar</strong>
            <span className="badge neutral">Not connected</span>
          </div>
          <p>
            No calendar events, sessions or execution metrics are being fetched.
          </p>
          <button disabled>Connect integrations · coming soon</button>
        </section>
      </aside>
    </div>
  );
}
