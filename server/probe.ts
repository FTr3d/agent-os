/**
 * Read-only source probe. Prints paths, schemas, counts and role values — never
 * message text, titles or note content. Run: npm run probe
 */
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  openReadOnly,
  tableColumns,
  hasTable,
  scalar,
} from "./ingest/sqlite.js";

const report: Record<string, unknown> = {
  note: "Schemas and counts only. No message text.",
};
const hermesHome =
  process.env.HERMES_HOME || join(process.env.HOME || "", ".hermes");
const codexHome =
  process.env.CODEX_HOME || join(process.env.HOME || "", ".codex");

if (existsSync(join(hermesHome, "state.db"))) {
  const file = join(hermesHome, "state.db");
  const db = openReadOnly(file);
  try {
    const columns = tableColumns(db, "sessions");
    report.hermes = {
      home: hermesHome,
      bytes: statSync(file).size,
      sessionColumns: columns,
      sessions: hasTable(db, "sessions")
        ? scalar(db, "select count(*) from sessions")
        : 0,
      messages: hasTable(db, "messages")
        ? scalar(db, "select count(*) from messages")
        : 0,
      roles: hasTable(db, "messages")
        ? db
            .prepare(
              "select role, count(*) as n from messages group by role order by n desc",
            )
            .all()
        : [],
      hasPromptCacheClock: columns.includes("prompt_cache_clock"),
      hasFts: hasTable(db, "messages_fts"),
    };
  } finally {
    db.close();
  }
} else {
  report.hermes = { home: hermesHome, state: "no state.db found" };
}

const stateFile = ["state_5.sqlite", "state.sqlite"]
  .map((name) => join(codexHome, name))
  .find((file) => existsSync(file));
const historyFile = ["thread_history_1.sqlite", "thread_history.sqlite"]
  .map((name) => join(codexHome, name))
  .find((file) => existsSync(file));
if (stateFile && historyFile) {
  const state = openReadOnly(stateFile);
  const history = openReadOnly(historyFile);
  try {
    report.codex = {
      home: codexHome,
      state: {
        file: stateFile,
        threads: hasTable(state, "threads")
          ? scalar(state, "select count(*) from threads")
          : 0,
      },
      history: {
        file: historyFile,
        turnColumns: tableColumns(history, "thread_turns"),
        turns: hasTable(history, "thread_turns")
          ? scalar(history, "select count(*) from thread_turns")
          : 0,
        itemColumns: tableColumns(history, "thread_items"),
        items: hasTable(history, "thread_items")
          ? scalar(history, "select count(*) from thread_items")
          : 0,
        itemTypes: hasTable(history, "thread_items")
          ? history
              .prepare(
                "select item_type, count(*) as n from thread_items group by item_type order by n desc limit 12",
              )
              .all()
          : [],
        turnStatuses: hasTable(history, "thread_turns")
          ? history
              .prepare(
                "select status, count(*) as n from thread_turns group by status order by n desc",
              )
              .all()
          : [],
      },
    };
  } finally {
    state.close();
    history.close();
  }
} else {
  report.codex = {
    home: codexHome,
    state: "state_5/thread_history_1 not found",
  };
}

report.cloud =
  process.env.HERMES_URL && process.env.HERMES_TOKEN
    ? { url: process.env.HERMES_URL, token: "set (not printed)" }
    : { state: "set HERMES_URL and HERMES_TOKEN to enable" };

console.log(JSON.stringify(report, null, 2));
