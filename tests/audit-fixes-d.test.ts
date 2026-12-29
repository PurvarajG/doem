import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { suggestStart } from "../lib/record-start";
import { projectSummary } from "../lib/summary";
import { TimerConflict } from "../lib/store/segments";
import { freshDb, type TestDb } from "./helpers/db";

let db: TestDb;
before(async () => {
  db = await freshDb();
});
after(async () => db.close());

const task = (overrides: Record<string, unknown> = {}) =>
  db.store.addTask({ title: "A task", scheduled: "2026-03-01", minutes: 30, priority: 0, ...overrides });

test("switching from an activity ends it as the task starts", async () => {
  const [category] = await db.store.listCategories();
  const activity = await db.store.startSegment({ categoryId: category.id });
  const t = await task();
  await assert.rejects(db.store.startTimer(t.id), TimerConflict);
  // Stopping a task timer leaves the activity alone.
  assert.equal(await db.store.stopTimer(), null);
  assert.equal((await db.store.runningSegment())!.id, activity.id);

  const { stopped, started } = await db.store.switchTimer(t.id);
  assert.equal(stopped, null);
  const ended = (await db.store.getSegment(activity.id))!;
  assert.equal(ended.endedAt, started.startedAt);
  assert.equal((await db.store.runningSegment())!.id, started.id);
  await db.store.stopTimer();
});

test("an entry may end in the current minute, whatever the seconds", async () => {
  for (const e of await db.store.listTimeEntries()) await db.store.deleteTimeEntry(e.id);
  for (const s of await db.store.listSegments("2000-01-01T00:00:00.000Z", "2100-01-01T00:00:00.000Z")) {
    await db.store.deleteSegment(s.id);
  }
  const minute = 60_000;
  const start = new Date(Math.floor(Date.now() / minute) * minute - 100 * minute);
  const t = await task();
  const entry = await db.store.addManualEntry({ taskId: t.id, startedAt: start.toISOString(), minutes: 10 });
  const longer = (Math.floor(Date.now() / minute) * minute - start.getTime()) / minute;
  // Seconds past the current minute are not "the future".
  const late = new Date(start.getTime() + 59_999).toISOString();
  const saved = await db.store.updateTimeEntry(entry.id, { startedAt: late, minutes: longer });
  assert.equal(saved!.minutes, longer);
  await assert.rejects(db.store.updateTimeEntry(entry.id, { minutes: longer + 2 }), /future/);
});

test("today with no room for that length leaves the start empty", () => {
  const now = new Date(2026, 11, 22, 0, 5);
  assert.equal(suggestStart([], "2026-12-22", 30, now), "");
  assert.equal(suggestStart([], "2026-12-22", 5, now), "00:00");
  const full = [{ startedAt: new Date(2026, 11, 22, 0, 0).toISOString(), endedAt: now.toISOString() }];
  assert.equal(suggestStart(full, "2026-12-22", 5, now), "");
});

test("a task in the list counts where it is now, whatever an old mark says", () => {
  const entry = {
    id: "e",
    taskId: "t",
    categoryId: "c",
    startedAt: "2026-03-02T09:00:00.000Z",
    endedAt: "2026-03-02T10:00:00.000Z",
    minutes: 60,
    trashedTask: { title: "A task", projectId: "old" },
    createdAt: "",
    updatedAt: "",
  };
  const moved = { id: "t", projectId: "new", status: "open", title: "A task" } as never;
  const now = new Date("2026-03-02T12:00:00.000Z");
  assert.equal(projectSummary("old", [moved], [], [entry], "2026-03-02", now).recordedMinutes, 0);
  assert.equal(projectSummary("new", [moved], [], [entry], "2026-03-02", now).recordedMinutes, 60);
});
