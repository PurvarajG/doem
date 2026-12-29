import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { SegmentOverlap } from "../lib/store/segments";
import { TimerConflict } from "../lib/store/time";
import { FOCUS_WORK_CATEGORY_ID } from "../lib/types";
import { freshDb, type TestDb } from "./helpers/db";

let db: TestDb;

before(async () => {
  db = await freshDb();
});
after(async () => db.close());

function task(title = "Timed work") {
  return db.store.addTask({ title, scheduled: "2026-03-01", minutes: 30, priority: 0 });
}

test("only one timer may run, and the database is what enforces it", async () => {
  const a = await task("First");
  const b = await task("Second");

  await db.store.startTimer(a.id);
  await assert.rejects(() => db.store.startTimer(b.id), TimerConflict);

  // Bypassing the store entirely still fails: the unique index is the guard.
  // (Time is tracked in `segments` now — see lib/store/segments.ts.)
  await assert.rejects(() =>
    db.query(
      `insert into segments (id, started_at, category_id, task_id, running_lock)
       values ($1, now(), $2, $3, true)`,
      [randomUUID(), FOCUS_WORK_CATEGORY_ID, b.id],
    ),
  );

  await db.store.stopTimer();
});

test("a conflict names the task that is already running", async () => {
  const a = await task("Running");
  const b = await task("Blocked");
  await db.store.startTimer(a.id);

  await assert.rejects(
    () => db.store.startTimer(b.id),
    (error: TimerConflict) => {
      assert.equal(error.runningTaskId, a.id);
      return true;
    },
  );
  await db.store.stopTimer();
});

test("stopping records at least a minute and clears the running slot", async () => {
  const t = await task();
  await db.store.startTimer(t.id);

  const stopped = await db.store.stopTimer();
  assert.equal(stopped?.minutes, 1, "a few seconds of real work still counts as a minute");
  assert.ok(stopped?.endedAt);
  assert.equal(await db.store.runningEntry(), null);
});

test("switching hands the timer over in one step", async () => {
  const a = await task("Was running");
  const b = await task("Now running");
  await db.store.startTimer(a.id);

  const { stopped, started } = await db.store.switchTimer(b.id);
  assert.equal(stopped?.taskId, a.id);
  assert.equal(started.taskId, b.id);
  assert.equal((await db.store.runningEntry())?.taskId, b.id);

  await db.store.stopTimer();
});

test("manual entries are editable and deletable; running entries are not", async () => {
  const t = await task();
  const entry = await db.store.addManualEntry({
    taskId: t.id,
    startedAt: "2026-03-01T09:00:00.000Z",
    minutes: 45,
    note: "Offline work",
  });
  assert.equal(entry.minutes, 45);
  assert.equal(entry.endedAt, "2026-03-01T09:45:00.000Z");

  const edited = await db.store.updateTimeEntry(entry.id, { minutes: 90 });
  assert.equal(edited?.minutes, 90);
  assert.equal(edited?.endedAt, "2026-03-01T10:30:00.000Z", "end time follows the duration");

  await db.store.startTimer(t.id);
  const running = await db.store.runningEntry();
  assert.equal(
    await db.store.updateTimeEntry(running!.id, { minutes: 5 }),
    null,
    "a running entry can't be edited retrospectively",
  );
  await db.store.stopTimer();

  assert.equal(await db.store.deleteTimeEntry(entry.id), true);
});

test("a task timer inherits its project's default category", async () => {
  const category = await db.store.addCategory({ name: "Client Work", color: "#ff0000", kind: "work" });
  const { project } = await db.store.addProject({ name: "Acme" });
  await db.store.updateProject(project.id, { defaultCategoryId: category.id });
  const t = await task("Project-scoped");
  await db.store.updateTask(t.id, { projectId: project.id });

  await db.store.startTimer(t.id);
  const running = await db.store.runningEntry();
  const [segment] = await db.query<{ category_id: string }>(
    `select category_id from segments where id = $1`,
    [running!.id],
  );
  assert.equal(segment.category_id, category.id);
  await db.store.stopTimer();
});

test("a task with no project (or no default category) still falls back to Focus Work", async () => {
  const t = await task("No project");
  await db.store.startTimer(t.id);
  const running = await db.store.runningEntry();
  const [segment] = await db.query<{ category_id: string }>(
    `select category_id from segments where id = $1`,
    [running!.id],
  );
  assert.equal(segment.category_id, FOCUS_WORK_CATEGORY_ID);
  await db.store.stopTimer();
});

test("totals count stopped and manual entries only", async () => {
  const t = await task("Totals");
  await db.store.addManualEntry({
    taskId: t.id,
    startedAt: "2026-03-01T09:00:00.000Z",
    minutes: 20,
  });
  await db.store.addManualEntry({
    taskId: t.id,
    startedAt: "2026-03-02T09:00:00.000Z",
    minutes: 25,
  });
  await db.store.startTimer(t.id);

  const totals = await db.store.recordedMinutesByTask();
  assert.equal(totals[t.id], 45, "the live timer stays out of the total");
  await db.store.stopTimer();
});

test("finishing a task stops its timer, and only its own", async () => {
  const mine = await task("Finish me");
  const other = await task("Leave me alone");

  await db.store.startTimer(mine.id);
  await db.store.completeTask(mine.id);
  assert.equal(await db.store.runningEntry(), null);
  assert.equal((await db.store.listTimeEntries(mine.id)).length, 1, "the time is kept");

  await db.store.startTimer(other.id);
  await db.store.completeTask((await task("Unrelated")).id);
  assert.equal((await db.store.runningEntry())?.taskId, other.id);
  await db.store.stopTimer();
});

test("trashing a task stops its timer, and only its own", async () => {
  const mine = await task("Bin me");
  const other = await task("Still timing");

  await db.store.startTimer(mine.id);
  await db.store.trashTask(mine.id);
  assert.equal(await db.store.runningEntry(), null);
  assert.equal((await db.store.listTimeEntries(mine.id)).length, 1, "the time is kept");

  await db.store.startTimer(other.id);
  await db.store.trashTask((await task("Not being timed")).id);
  assert.equal((await db.store.runningEntry())?.taskId, other.id);
  await db.store.stopTimer();
});

test("a task that expires stops its timer", async () => {
  const t = await db.store.addTask({
    title: "Short lived",
    scheduled: "2026-03-01",
    expiresOn: "2026-03-01",
    minutes: 30,
    priority: 0,
  });
  await db.store.startTimer(t.id);
  await db.store.expireDueTasks("2026-03-02");
  assert.equal(await db.store.runningEntry(), null);
});

test("recording time over an entry is refused, and says what is there", async () => {
  const a = await task("Recorded first");
  const b = await task("Recorded second");
  const at = (h: number) => new Date(2026, 4, 4, h, 0).toISOString();
  await db.store.addManualEntry({ taskId: a.id, startedAt: at(9), minutes: 120 });
  const inTheWay = (error: Error) => {
    assert.ok(error instanceof SegmentOverlap);
    assert.match(error.message, /already tracked from 09:00 to 11:00/);
    return true;
  };

  await assert.rejects(() => db.store.addManualEntry({ taskId: b.id, startedAt: at(10), minutes: 60 }), inTheWay);
  await db.store.addManualEntry({ taskId: b.id, startedAt: at(11), minutes: 30 });
  await assert.rejects(
    () => db.store.addManualEntry({ taskId: b.id, startedAt: at(8), minutes: 240 }),
    inTheWay,
    "with several in the way, the earliest is named",
  );

  // An entry that ends when it starts covers nothing.
  await db.query(`insert into segments (id, started_at, ended_at, category_id) values ($1, $2, $2, $3)`, [
    randomUUID(),
    at(14),
    FOCUS_WORK_CATEGORY_ID,
  ]);
  await db.store.addManualEntry({ taskId: b.id, startedAt: at(13), minutes: 120 });
});

test("recording time over the running timer is refused", async () => {
  const a = await task("Being timed");
  const b = await task("Recorded over it");
  // Earlier tests left a few timed moments behind, which would be named first.
  await db.query(`delete from segments`);
  await db.store.startTimer(a.id);
  await new Promise((resolve) => setTimeout(resolve, 5));

  await assert.rejects(
    () =>
      db.store.addManualEntry({
        taskId: b.id,
        startedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        minutes: 5,
      }),
    (error: Error) => {
      assert.ok(error instanceof SegmentOverlap);
      assert.match(error.message, /to now/);
      return true;
    },
  );
  await db.store.stopTimer();
});
