import { DatabaseSync } from "node:sqlite";

/**
 * Read-only by construction: `mode=ro` in the URI and `readOnly` on the handle.
 * Never `immutable` (the owning app may hold the file open) and never a copy.
 */
export function openReadOnly(file: string): DatabaseSync {
  return new DatabaseSync(`file:${file}?mode=ro`, { readOnly: true });
}

export function tableColumns(db: DatabaseSync, table: string): string[] {
  try {
    return (
      db.prepare(`pragma table_info("${table}")`).all() as {
        name: string;
      }[]
    ).map((c) => c.name);
  } catch {
    return [];
  }
}

export function hasTable(db: DatabaseSync, table: string): boolean {
  try {
    return !!db
      .prepare("select name from sqlite_master where type='table' and name=?")
      .get(table);
  } catch {
    return false;
  }
}

/** Explicit projection only: never SELECT *. Unknown columns are dropped. */
export function projection(
  db: DatabaseSync,
  table: string,
  wanted: string[],
): string[] {
  const columns = new Set(tableColumns(db, table));
  return wanted.filter((c) => columns.has(c));
}

export function selectRows(
  db: DatabaseSync,
  table: string,
  wanted: string[],
  where = "",
  params: (string | number)[] = [],
  order = "",
  limit = 500,
  offset = 0,
): Record<string, unknown>[] {
  const cols = projection(db, table, wanted);
  if (!cols.length) return [];
  const sql =
    `select ${cols.map((c) => `"${c}"`).join(", ")} from "${table}"` +
    (where ? ` where ${where}` : "") +
    (order ? ` order by ${order}` : "") +
    ` limit ${Math.max(1, Math.min(limit, 5000))}` +
    (offset ? ` offset ${Math.max(0, offset)}` : "");
  return db.prepare(sql).all(...params) as Record<string, unknown>[];
}

export function scalar(
  db: DatabaseSync,
  sql: string,
  params: (string | number)[] = [],
): number {
  const row = db.prepare(sql).get(...params) as
    Record<string, unknown> | undefined;
  const value = row ? Object.values(row)[0] : 0;
  return typeof value === "number" ? value : Number(value) || 0;
}
