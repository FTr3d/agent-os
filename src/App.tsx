import { useEffect, useState } from "react";
import { Sidebar, type Surface } from "./components/Sidebar";
import { XWorkspace } from "./components/XWorkspace";
import { TaskBoard } from "./components/TaskBoard";
import { Today } from "./components/Today";
import { Work } from "./components/Work";
import type { Task } from "../shared/types";
export default function App() {
  const [surface, setSurface] = useState<Surface>("Today"),
    [light, setLight] = useState(
      () => localStorage.getItem("agent-os-theme") === "light",
    ),
    [dirty, setDirty] = useState(false),
    [selectedTask, setSelectedTask] = useState<Task | null>(null);
  useEffect(() => {
    document.documentElement.dataset.theme = light ? "light" : "dark";
    localStorage.setItem("agent-os-theme", light ? "light" : "dark");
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
          <span className="local-chip">
            <span className="status-dot" />
            Local development
          </span>
        </header>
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
                    ? "Plain Markdown. Real files. You stay in control."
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
          <span>Filesystem X · fixture tasks · no hosted auth</span>
        </footer>
      </main>
    </div>
  );
}
