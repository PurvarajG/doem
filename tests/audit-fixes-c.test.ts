import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test, { after, before } from "node:test";
import vm from "node:vm";
import { segmentSubject } from "../components/tracking/segment-label";
import { trackedBlocks } from "../lib/calendar-blocks";
import { addDays, parseQuickAdd, toISODate } from "../lib/parse";
import { projectSummary } from "../lib/summary";
import { minutesByProject } from "../lib/tracking-stats";
import { TaskInvariantError } from "../lib/store/tasks";
import { freshDb, type TestDb } from "./helpers/db";

let db: TestDb;
before(async () => {
  db = await freshDb();
});
after(async () => db.close());

const task = (overrides: Record<string, unknown> = {}) =>
  db.store.addTask({ title: "A task", scheduled: "2026-03-01", minutes: 30, priority: 0, ...overrides });

const WEEKLY = { freq: "weekly" as const, interval: 1 };
const HOUR = 3_600_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

// 1. Changing the project of a finished task.
test("a done task stays done when its project changes, and keeps its next copy", async () => {
  const a = await db.store.addProject({ name: "Old home" });
  const b = await db.store.addProject({ name: "New home" });
  const t = await task({ projectId: a.project.id, recurrence: WEEKLY });
  const { task: done, next } = (await db.store.completeTask(t.id))!;

  const moved = (await db.store.updateTask(t.id, { projectId: b.project.id }))!;
  assert.equal(moved.status, "done");
  assert.equal(moved.completedAt, done.completedAt);
  assert.equal(moved.stageId, b.stages.find((s) => s.kind === "done")!.id);
  assert.ok(await db.store.getTask(next!.id), "the next copy was deleted");

  const loose = (await db.store.updateTask(t.id, { projectId: "" }))!;
  assert.equal(loose.status, "done");
  assert.equal(loose.completedAt, done.completedAt);
  assert.equal(loose.stageId, undefined);

  const back = (await db.store.updateTask(t.id, { projectId: a.project.id }))!;
  assert.equal(back.status, "done");
  assert.equal(back.stageId, a.stages.find((s) => s.kind === "done")!.id);
  assert.ok(await db.store.getTask(next!.id));
});

test("naming an open column still reopens a done task, with or without a new project", async () => {
  const a = await db.store.addProject({ name: "Reopen here" });
  const b = await db.store.addProject({ name: "Reopen there" });
  const t = await task({ projectId: a.project.id });
  await db.store.completeTask(t.id);

  const moved = (await db.store.updateTask(t.id, { projectId: b.project.id, stageId: b.stages[0].id }))!;
  assert.equal(moved.status, "open");
  assert.equal(moved.completedAt, undefined);
});

// 3. Time tracked on a task in the trash.
test("time on a trashed task keeps its title and project", async () => {
  const { project } = await db.store.addProject({ name: "Tracked home" });
  const t = await task({ title: "Trashed work", projectId: project.id });
  const entry = await db.store.addManualEntry({ taskId: t.id, startedAt: "2026-03-02T09:00:00.000Z", minutes: 60 });
  await db.store.trashTask(t.id);
  const kept = { title: "Trashed work", projectId: project.id };

  const segments = await db.store.listSegments("2026-03-02T00:00:00.000Z", "2026-03-03T00:00:00.000Z");
  assert.deepEqual(segments[0].trashedTask, kept);
  const entries = await db.store.listTimeEntries();
  assert.deepEqual(entries.find((e) => e.id === entry.id)!.trashedTask, kept);
  assert.deepEqual((await db.store.updateSegment(entry.id, { note: "noted" }))!.trashedTask, kept);
  assert.ok(!(await db.store.allTasks()).some((x) => x.id === t.id));

  const now = new Date();
  const rows = minutesByProject(segments, [], [project], now);
  assert.equal(rows[0].project?.id, project.id);
  const subject = segmentSubject(segments[0], [], [], [], [project]);
  assert.equal(subject.label, "Trashed work");
  assert.equal(subject.project?.id, project.id);
  assert.equal(subject.task, undefined);
  const block = trackedBlocks("2026-03-02", entries, null, [], now).find((x) => x.taskId === t.id)!;
  assert.equal(block.title, "Trashed work");
  assert.equal(block.projectId, project.id);
  const summary = projectSummary(project.id, [], [], entries, "2026-03-02", now);
  assert.equal(summary.recordedMinutes, 60);
  assert.equal(summary.total, 0);

  await db.store.restoreTask(t.id);
  assert.equal((await db.store.listTimeEntries()).find((e) => e.id === entry.id)!.trashedTask, undefined);
});

// 5. "in 30m".
test('"in 30m" is neither a date nor an estimate', () => {
  const now = new Date(2026, 10, 12, 9);
  for (const text of ["Call mum in 30m", "Call mum in 4m"]) {
    const parsed = parseQuickAdd(text, now);
    assert.equal(parsed.title, text);
    assert.equal(parsed.scheduled, undefined);
    assert.equal(parsed.noEstimate, true);
  }
  assert.equal(parseQuickAdd("a in 3m", now).scheduled, "2027-02-12");
  assert.equal(parseQuickAdd("a +6m", now).scheduled, "2027-05-12");
  assert.equal(parseQuickAdd("Read in bed 30m", now).minutes, 30);
});

// 6. Time cannot be added in the future.
const LATE_END = /That would end in the future\. Pick a shorter time\./;
const LATE_START = /That would start in the future\. Pick an earlier time\./;

test("no way of adding past time accepts the future", async () => {
  const t = await task();
  const categoryId = (await db.store.listCategories())[0].id;
  await assert.rejects(() => db.store.addManualEntry({ taskId: t.id, startedAt: at(48 * HOUR), minutes: 120 }), LATE_START);
  await assert.rejects(() => db.store.addManualEntry({ taskId: t.id, startedAt: at(-HOUR / 2), minutes: 120 }), LATE_END);
  for (const add of [db.store.addManualSegment, db.store.fillGap]) {
    await assert.rejects(() => add({ categoryId, startedAt: at(HOUR), endedAt: at(2 * HOUR) }), LATE_START);
    await assert.rejects(() => add({ categoryId, startedAt: at(-HOUR), endedAt: at(HOUR) }), LATE_END);
  }
  const past = await db.store.addManualSegment({ categoryId, startedAt: at(-30 * HOUR), endedAt: at(-29 * HOUR) });
  await assert.rejects(() => db.store.updateSegment(past.id, { endedAt: at(HOUR) }), LATE_END);
});

// 7. A multi-day task's start moved past its finish.
test("moving the start past the finish moves the finish by as many days", async () => {
  const t = await task({ isComplex: true, scheduled: "2026-03-01", finishDate: "2026-03-03" });
  const moved = (await db.store.updateTask(t.id, { scheduled: "2026-03-10" }))!;
  assert.equal(moved.finishDate, "2026-03-12");
  const within = (await db.store.updateTask(t.id, { scheduled: "2026-03-11" }))!;
  assert.equal(within.finishDate, "2026-03-12");
});

test("an impossible start and finish get a plain message", async () => {
  const t = await task({ isComplex: true, scheduled: "2026-03-05", finishDate: "2026-03-06" });
  await assert.rejects(
    () => db.store.updateTask(t.id, { finishDate: "2026-03-01" }),
    (e: Error) => e instanceof TaskInvariantError && e.message === "The finish date can't be before the start date.",
  );
  await assert.rejects(
    () => db.store.updateTask(t.id, { scheduled: null }),
    { message: "A task over several days needs a start date." },
  );
});

// 8. Menu bar order.
test("the menu bar lists high priority first and unset last", async () => {
  const main = readFileSync(path.join(import.meta.dirname, "../electron/main.js"), "utf8");
  const source = main.slice(main.indexOf("async function loadTrayData"), main.indexOf("/** One read in flight"));
  const today = toISODate(new Date());
  const tasks = [0, 3, 1, 2].map((priority, i) => ({
    id: String(priority), priority, status: "open", scheduled: addDays(today, 0), sortOrder: i,
  }));
  const load = vm.runInNewContext(`(${source})`, {
    trayApi: async (url: string) => (url.startsWith("/api/tasks") ? tasks : url.startsWith("/api/segments") ? { segments: [] } : []),
    localISODate: () => today,
    TRAY_RECENT_MAX: 3,
    TRAY_ACTIVITIES_MAX: 3,
  });
  const data = await load();
  assert.equal(data.todayTasks.map((t: { id: string }) => t.id).join(), "1,2,3,0");
});
