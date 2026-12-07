import { useEffect, useState } from "react";
import { Sidebar, type Surface } from "./components/Sidebar";
import { XWorkspace } from "./components/XWorkspace";
import { TaskBoard } from "./components/TaskBoard";
import { Projects } from "./components/Projects";
import { Today } from "./components/Today";
import { Work } from "./components/Work";
import { isDemo } from "./api";
import type { Task } from "../shared/types";
const copy: Record<
  Exclude<Surface, "X Workspace">,
  { eyebrow: string; title: string; subtitle: string }
> = {
  Today: {
    eyebrow: "MAKE SPACE FOR WHAT MATTERS",
    title: "A little clarity. Then, forward.",
    subtitle: "One place to choose the next useful thing.",
  },
  Projects: {
    eyebrow: "OUTCOMES, NOT ISOLATED TASKS",
    title: "Projects",
    subtitle: "Link the work that already exists to the result it serves.",
  },
  Kanban: {
    eyebrow: "INTENTION → OUTCOME",
    title: "Kanban",
    subtitle: "Prepare the work, move it deliberately, leave an outcome.",
  },
  Work: {
    eyebrow: "FOCUSED EXECUTION",
    title: "Work",
    subtitle: "Carry a prepared task into a bounded workspace.",
  },
};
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
    [selectedTask, setSelectedTask] = useState<Task | null>(null),
    [notePath, setNotePath] = useState<string | null>(null);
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
  function openNote(path: string) {
    setNotePath(path);
    setSurface("X Workspace");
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
                {surface === "X Workspace"
                  ? "YOUR KNOWLEDGE LAYER"
                  : copy[surface].eyebrow}
              </p>
              <h1>
                {surface === "X Workspace" ? surface : copy[surface].title}
              </h1>
              <p>
                {surface === "X Workspace"
                  ? isDemo
                    ? "Sample Markdown. Saved only in this browser."
                    : "Plain Markdown. Real files. You stay in control."
                  : copy[surface].subtitle}
              </p>
            </div>
            <span className="version-label">STARTER / 0.1</span>
          </div>
          {surface === "Today" ? (
            <Today navigate={navigate} openWork={openWork} />
          ) : surface === "Projects" ? (
            <Projects openWork={openWork} openNote={openNote} />
          ) : surface === "Kanban" ? (
            <TaskBoard openWork={openWork} />
          ) : surface === "Work" ? (
            <Work initialTask={selectedTask} onTaskChange={setSelectedTask} />
          ) : (
            <XWorkspace
              reportDirty={setDirty}
              requestedPath={notePath}
              onOpened={() => setNotePath(null)}
            />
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
