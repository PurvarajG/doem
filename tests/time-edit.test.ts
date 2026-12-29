import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before, beforeEach } from "node:test";
import { SegmentOverlap } from "../lib/store/segments";
import { FOCUS_WORK_CATEGORY_ID } from "../lib/types";
import { freshDb, type TestDb } from "./helpers/db";

let db: TestDb;
let taskId: string;

before(async () => {
  db = await freshDb();
  taskId = (await db.store.addTask({ title: "Timed", scheduled: "2026-03-01", minutes: 30, priority: 0 })).id;
});
beforeEach(async () => {
  await db.query("delete from segments");
});
after(async () => db.close());

const at = (hm: string) => `2026-03-01T${hm}:00.000Z`;
const add = (hm: string, minutes: number) => db.store.addManualEntry({ taskId, startedAt: at(hm), minutes });
const raw = async (start: string, end: string) => {
  const id = randomUUID();
  await db.query(
    `insert into segments (id, started_at, ended_at, category_id, task_id, source) values ($1, $2, $3, $4, $5, 'timer')`,
    [id, start, end, FOCUS_WORK_CATEGORY_ID, taskId],
  );
  return id;
};
const span = async (id: string) =>
  (await db.query<{ s: string; e: string }>(
    `select started_at::text as s, ended_at::text as e from segments where id = $1`,
    [id],
  ))[0];
const refused = (edit: () => Promise<unknown>, message: RegExp) =>
  assert.rejects(edit, (error: Error) => error instanceof SegmentOverlap && message.test(error.message));

test("more minutes can't cover the next session", async () => {
  const first = await add("09:00", 30);
  await add("10:00", 30);
  const was = await span(first.id);
  await refused(() => db.store.updateTimeEntry(first.id, { minutes: 90 }), /already tracked/);
  assert.deepEqual(await span(first.id), was);
  assert.equal((await db.store.updateTimeEntry(first.id, { minutes: 60 }))?.minutes, 60, "up to the next is fine");
});

test("a moved start can't cover another session", async () => {
  await add("09:00", 30);
  const second = await add("10:00", 30);
  await refused(() => db.store.updateTimeEntry(second.id, { startedAt: at("09:15") }), /already tracked/);
});

test("a session can't be edited to end in the future", async () => {
  const startedAt = new Date(Date.now() - 10 * 60_000).toISOString();
  const entry = await db.store.addManualEntry({ taskId, startedAt, minutes: 5 });
  await refused(() => db.store.updateTimeEntry(entry.id, { minutes: 60 }), /future/);
});

test("an old entry that already overlaps can still be shortened", async () => {
  const long = await raw(at("09:00"), at("11:00"));
  await raw(at("09:30"), at("10:00"));
  assert.equal((await db.store.updateTimeEntry(long, { minutes: 90 }))?.minutes, 90);
  await refused(() => db.store.updateTimeEntry(long, { minutes: 150 }), /already tracked/);
});

test("a note alone leaves start and end exactly as they were", async () => {
  const id = await raw("2026-03-01T09:00:00.123456Z", "2026-03-01T09:00:40.654321Z");
  const was = await span(id);
  await db.store.updateTimeEntry(id, { note: "Short" });
  assert.deepEqual(await span(id), was);
});

test("a session that starts the instant another stops can still be lengthened", async () => {
  const boundary = "2026-03-01T09:30:00.123456Z";
  await raw(at("09:00"), boundary);
  const next = await raw(boundary, "2026-03-01T09:40:00.123456Z");
  assert.equal((await db.store.updateTimeEntry(next, { minutes: 20 }))?.minutes, 20);
});
