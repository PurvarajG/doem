import { withTransaction } from "../db";

/** Raise this when a name or a column's meaning changes, so a reader can tell. */
const EXPORT_VERSION = 1;

/** The name in the file, and the table it comes from. */
export const EXPORT_TABLES = {
  folders: "folders",
  projects: "projects",
  columns: "project_stages",
  tasks: "tasks",
  subtasks: "subtasks",
  taskLinks: "task_links",
  time: "segments",
  categories: "categories",
  activities: "activities",
  notes: "general_note",
  quickTodos: "quick_todos",
  reviews: "day_reviews",
  boardTemplates: "board_templates",
  settings: "tracking_settings",
} as const;

/**
 * Whole rows, not the shapes the screens use: nothing is left out, Trash and
 * archived projects included, and a new column needs no change here. Postgres
 * writes the JSON, so a date stays "2026-03-01" in every time zone.
 */
export async function exportAll(): Promise<Record<string, unknown>> {
  return withTransaction(async (tx) => {
    const out: Record<string, unknown> = {
      app: "doem",
      version: EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
    };
    for (const [name, table] of Object.entries(EXPORT_TABLES)) {
      const rows = await tx.query<{ row: unknown }>(`select row_to_json(t) as row from ${table} t`);
      out[name] = rows.map((r) => r.row);
    }
    return out;
  });
}
