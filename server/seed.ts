import { resolve } from "node:path";
import { Store } from "./core/store.js";
import { Tasks } from "./tasks/tasks.js";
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
  "# A workspace that is yours\n\nThis is disposable sample content, not your private X.\n\nEdit this file, save it, then open it on disk. Markdown stays Markdown.\n\n## Try the complete loop\n\n- Create a note, then rename it\n- Move it to trash, then restore it\n- Open Kanban and move a prepared task into Work\n\n[[Unsupported wiki links]] and frontmatter are preserved as text.",
);
const tasks = new Tasks(store);
const first = await tasks.create({
  title: "Make this workspace your own",
  brief:
    "Create a disposable note in X, save an edit, then verify it survives a refresh.",
});
await tasks.update(first.id, { revision: 1, status: "ready" });
const second = await tasks.create({
  title: "Review the hosting boundary",
  brief:
    "Document what authentication and backup need before a future VPS deployment.",
});
// The calendar surface (Task 1): one seeded due date demonstrates the field
// through its single write path. No calendar or event row is seeded — the
// calendar view starts empty.
await tasks.setDue(second.id, "2026-12-31", true, 1);
console.log(
  "Disposable fixture seeded explicitly. No private X or credentials used.",
);
