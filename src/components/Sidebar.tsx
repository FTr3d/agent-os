import { isDemo } from "../api";
export type Surface =
  | "Today"
  | "Notes"
  | "Review"
  | "Projects"
  | "Kanban"
  | "Work";
export function Sidebar({
  active,
  onNavigate,
  light,
  toggleTheme,
  authRequired = false,
}: {
  active: Surface;
  onNavigate: (s: Surface) => void;
  light: boolean;
  toggleTheme: () => void;
  authRequired?: boolean;
}) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark">
          a<span>o</span>
        </span>
        <div>
          Agent OS<small>PERSONAL WORKSPACE</small>
        </div>
      </div>
      <div className="workspace-label">
        <span className="workspace-dot" />{" "}
        {isDemo ? "Sample workspace" : "Local workspace"}{" "}
        <span className="local-badge">{isDemo ? "DEMO" : "DEV"}</span>
      </div>
      <nav aria-label="Main navigation">
        <p className="nav-section">WORKSPACE</p>
        {(
          [
            "Today",
            "Notes",
            "Review",
            "Projects",
            "Kanban",
            "Work",
          ] as Surface[]
        ).map((s, i) => (
          <button
            key={s}
            aria-current={active === s ? "page" : undefined}
            className={active === s ? "nav-item active" : "nav-item"}
            onClick={() => onNavigate(s)}
          >
            <span className="nav-symbol" aria-hidden="true">
              {["◷", "▧", "◈", "◇", "▤", "⌘"][i]}
            </span>
            {s}
          </button>
        ))}
        <p className="nav-section secondary-label">CONNECTIONS</p>
        {["Calendar", "Chat", "Agents", "Jobs"].map((s) => (
          <button
            className="nav-item"
            key={s}
            disabled
            title="Coming soon — integration not connected"
          >
            {s}
            <small>Soon</small>
          </button>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="connection">
          <span className="status-dot warning" />
          Hermes disconnected
        </div>
        <p>No remote execution connected.</p>
        <button className="theme-button" onClick={toggleTheme}>
          {light ? "◐ Dark appearance" : "◑ Light appearance"}
        </button>
        <div className="identity">
          <span>LO</span>
          <div>
            {isDemo ? "Demo visitor" : "Local operator"}
            <small>
              {isDemo
                ? "Browser only · not authenticated"
                : authRequired
                  ? "Single-user · signed session"
                  : "No authentication · loopback only"}
            </small>
          </div>
        </div>
      </div>
    </aside>
  );
}
