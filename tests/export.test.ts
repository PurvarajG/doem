import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { GET } from "../app/api/export/route";
import { EXPORT_TABLES } from "../lib/store/export";
import { freshDb, type TestDb } from "./helpers/db";

let db: TestDb;

before(async () => {
  db = await freshDb();
});
after(async () => db.close());

type Row = Record<string, unknown>;
type Export = { app: string; version: number; exportedAt: string } & Record<string, Row[]>;

test("the export holds everything, with a version number, as a download", async () => {
  const folder = await db.store.addFolder({ name: "Clients" });
  const { project } = await db.store.addProject({ name: "Site", folderId: folder.id });
  const task = await db.store.addTask({ title: "Ünïcode ✓", scheduled: "2026-03-01", minutes: 30, priority: 0, projectId: project.id });
  const binned = await db.store.addTask({ title: "Binned", scheduled: "2026-03-01", minutes: 30, priority: 0 });
  await db.store.trashTask(binned.id);
  await db.store.addSubtask(task.id, "Step");
  await db.store.saveNote("Remember this");
  await db.store.saveDayReview("2026-03-01", { energy: null, note: "Good day" });
  const [category] = await db.store.listCategories();
  await db.query(
    `insert into segments (id, started_at, ended_at, category_id, task_id)
     values (gen_random_uuid(), '2026-03-01T09:00:00Z', '2026-03-01T10:00:00Z', $1, $2)`,
    [category.id, task.id],
  );

  const res = await GET();
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-disposition") ?? "", /^attachment; filename="doem-export-\d{4}-\d{2}-\d{2}\.json"$/);
  const out = (await res.json()) as Export;
  assert.equal(out.app, "doem");
  assert.equal(out.version, 1);
  assert.ok(!Number.isNaN(Date.parse(out.exportedAt)));

  assert.equal(out.folders[0].name, "Clients");
  assert.equal(out.projects[0].folder_id, folder.id);
  assert.ok(out.columns.length >= 4);
  const row = out.tasks.find((t) => t.id === task.id)!;
  assert.equal(row.title, "Ünïcode ✓");
  assert.equal(row.scheduled, "2026-03-01", "a date stays a date, in any time zone");
  assert.ok(out.tasks.some((t) => t.id === binned.id), "Trash is included");
  assert.equal(out.subtasks[0].title, "Step");
  assert.equal(Date.parse(String(out.time[0].started_at)), Date.parse("2026-03-01T09:00:00Z"));
  assert.ok(out.activities.length > 0);
  assert.equal(out.notes[0].body, "Remember this");
  assert.equal(out.reviews[0].note, "Good day");
});

test("a table added later cannot be forgotten", async () => {
  const tables = await db.query<{ name: string }>(
    `select table_name as name from information_schema.tables where table_schema = 'public'`,
  );
  // Replaced by segments: the migration copies every row across.
  const left = tables.map((t) => t.name).filter((n) => n !== "time_entries");
  assert.deepEqual(Object.values(EXPORT_TABLES).sort(), left.sort());
});
