import { useEffect, useState } from "react";
import { Sidebar, type Surface } from "./components/Sidebar";
import { XWorkspace } from "./components/XWorkspace";
import { TaskBoard } from "./components/TaskBoard";
import { Today } from "./components/Today";
import { Work } from "./components/Work";
import { isDemo } from "./api";
import type { Task } from "../shared/types";
export default function App() {
  const [surface, setSurface] = useState<Surface>("Today"),
    [light, setLight] = useState(() => {
      try {
        return localStorage.getItem("agent-os-theme") === "light";
      } catch {
        return false;
      }
    }),
    [dirty, setDirty] = useState(false),
    [selectedTask, setSelectedTask] = useState<Task | null>(null);
  useEffect(() => {
    document.documentElement.dataset.theme = light ? "light" : "dark";
    try {
      localStorage.setItem("agent-os-theme", light ? "light" : "dark");
    } catch {
      /* Theme still works without storage. */
    }
  }, [light]);
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
  function navigate(s: Surface) {
    if (surface === s) return;
    if (dirty && !window.confirm("Discard unsaved note changes?")) return;
    setDirty(false);
    setSurface(s);
  }
  function openWork(task: Task) {
    setSelectedTask(task);
    setSurface("Work");
  }
  return (
    <div className="app-shell">
      <Sidebar
        active={surface}
        onNavigate={navigate}
        light={light}
        toggleTheme={() => setLight(!light)}
      />
      <main>
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <span>/</span> <strong>{surface}</strong>
          </div>
          <span className={isDemo ? "local-chip demo-chip" : "local-chip"}>
            <span className="status-dot" />
            {isDemo
              ? "DEMO · browser storage · disconnected"
              : "Local development"}
          </span>
        </header>
        {isDemo && (
          <div className="notice demo-banner" role="note">
            <strong>DEMO — sample data only.</strong> Changes stay in this
            browser, not your filesystem or real X. No sync, backup, credentials
            or agent connection. Do not enter private data.
          </div>
        )}
        <div className="content">
          <div className="page-heading">
            <div>
              <p className="eyebrow">
                {surface === "Today"
                  ? "MAKE SPACE FOR WHAT MATTERS"
                  : surface === "X Workspace"
                    ? "YOUR KNOWLEDGE LAYER"
                    : surface === "Kanban"
                      ? "INTENTION → OUTCOME"
                      : "FOCUSED EXECUTION"}
              </p>
              <h1>
                {surface === "Today"
                  ? "A little clarity. Then, forward."
                  : surface}
              </h1>
              <p>
                {surface === "Today"
                  ? "One place to choose the next useful thing."
                  : surface === "X Workspace"
                    ? isDemo
                      ? "Sample Markdown. Saved only in this browser."
                      : "Plain Markdown. Real files. You stay in control."
                    : surface === "Kanban"
                      ? "Prepare the work, move it deliberately, leave an outcome."
                      : "Carry a prepared task into a bounded workspace."}
              </p>
            </div>
            <span className="version-label">STARTER / 0.1</span>
          </div>
          {surface === "Today" ? (
            <Today navigate={navigate} openWork={openWork} />
          ) : surface === "Kanban" ? (
            <TaskBoard openWork={openWork} />
          ) : surface === "Work" ? (
            <Work initialTask={selectedTask} onTaskChange={setSelectedTask} />
          ) : (
            <XWorkspace reportDirty={setDirty} />
          )}
        </div>
        <footer className="app-footer">
          Development starter{" "}
          <span>
            {isDemo
              ? "Browser-only samples · simulated Work · disconnected"
              : "Filesystem X · fixture tasks · no hosted auth"}
          </span>
        </footer>
      </main>
    </div>
  );
}
