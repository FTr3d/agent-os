import { resolve } from "node:path";
import { Store } from "./store.js";
import { Tasks } from "./tasks.js";
if (process.env.NODE_ENV === "production")
  throw new Error("Fixture seed is development only");
const store = new Store(resolve(process.env.AGENT_OS_DATA_DIR ?? "data"));
await store.init();
if (
  (await store.list()).length ||
  (await store.json("tasks", [])).length ||
  (await store.json("trash", [])).length
)
  throw new Error(
    "Seed refused: data directory is not empty. Choose a new disposable directory.",
  );
await store.create(
  "Start here.md",
  "# A workspace that is yours\n\nThis is disposable sample content, not your private X.\n\nEdit this file, save it, then open it on disk. Markdown stays Markdown.\n\n## Try the complete loop\n\n- Create a note in Projects/\n- Rename it, move it to trash, then restore it\n- Open Kanban and move a prepared task into Work\n\n[[Unsupported wiki links]] and frontmatter are preserved as text.",
);
await store.folder("Projects");
await store.create(
  "Projects/First vertical slice.md",
  "# First vertical slice\n\nA calm place to turn an intention into an outcome.\n\n## Acceptance\n\n- Notes live on the filesystem\n- Conflicts do not overwrite work\n- Every completed task has an outcome\n\nHermes and Google are disconnected. Work execution is explicitly simulated.",
);
const tasks = new Tasks(store);
const first = await tasks.create({
  title: "Make this workspace your own",
  brief:
    "Create a disposable note in X, save an edit, then verify it survives a refresh.",
});
await tasks.update(first.id, { revision: 1, status: "ready" });
await tasks.create({
  title: "Review the hosting boundary",
  brief:
    "Document what authentication and backup need before a future VPS deployment.",
});
console.log(
  "Disposable fixture seeded explicitly. No private X or credentials used.",
);
