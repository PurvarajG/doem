import assert from "node:assert/strict";
import test from "node:test";
import { carriedTasks, planItFor, weekHeadline, weekRows, type WeekRow } from "../lib/week-capacity";
import { capacity } from "../lib/today";
import { addDays, toISODate } from "../lib/parse";
import { fmtWeekday } from "../lib/format";
import type { Task, TimeEntry, TrackingSettings } from "../lib/types";

const SETTINGS: TrackingSettings = {
  dayStartHour: 4,
  wakingStartHour: 7,
  wakingEndHour: 23,
  minGapMinutes: 10,
  moduleOrder: [],
  hiddenModules: [],
  collapsedModules: [],
  hiddenNavItems: [],
  updatedAt: new Date().toISOString(),
};

function task(overrides: Partial<Task>): Task {
  return {
    id: overrides.id ?? Math.random().toString(36),
    title: "task",
    tags: [],
    scheduled: "2026-08-26",
    minutes: 30,
    priority: 0,
    status: "open",
    isComplex: false,
    boardOrder: 0,
    sortOrder: 0,
    createdAt: new Date().toISOString(),
    subtasks: [],
    ...overrides,
  };
}

// ---- weekRows, carriedTasks, weekHeadline, planItFor ----
const NOW = new Date(2026, 5, 10, 9, 0, 0); // 09:00 local; the clock leaves 840m today, the 8h planning limit less
const T0 = toISODate(NOW);
const d = (n: number) => addDays(T0, n);

function row(over: Partial<WeekRow>): WeekRow {
  return {
    date: d(1), isToday: false, tasks: [], plannedMinutes: 0, ceilingMinutes: 480, freeMinutes: 480,
    overByMinutes: 0, over: false, ratio: 0, provisional: false, ...over,
  };
}

test("weekRows returns seven rows starting today", () => {
  const rows = weekRows([], T0, NOW, SETTINGS);
  assert.equal(rows.length, 7);
  assert.equal(rows[0].date, T0);
  assert.equal(rows[0].isToday, true);
  assert.equal(rows[6].date, d(6));
  assert.equal(rows[1].isToday, false);
});

test("weekRows today row agrees with capacity()", () => {
  const tasks = [
    task({ id: "a", scheduled: T0, minutes: 900 }),
    task({ id: "b", scheduled: d(2), minutes: 60, committedOn: T0 }),
  ];
  const cap = capacity(tasks, T0, NOW, SETTINGS);
  const r = weekRows(tasks, T0, NOW, SETTINGS)[0];
  assert.equal(r.plannedMinutes, cap.plannedMinutes);
  assert.equal(r.ceilingMinutes, cap.roomMinutes);
  assert.equal(r.over, cap.over);
  assert.equal(r.over, true);
  assert.equal(r.tasks.length, 2);
  assert.equal(r.freeMinutes, 0);
  assert.equal(r.overByMinutes, 960 - 480);
});

test("weekRows drops hidden-until tasks from their day and never shows undated tasks", () => {
  const tasks = [
    task({ id: "h", scheduled: d(2), startOn: d(4) }),
    task({ id: "u", scheduled: null }),
    task({ id: "ok", scheduled: d(2) }),
  ];
  const rows = weekRows(tasks, T0, NOW, SETTINGS);
  assert.deepEqual(rows[2].tasks.map((t) => t.id), ["ok"]);
  assert.equal(rows.flatMap((r) => r.tasks).some((t) => t.id === "u"), false);
});

test("weekRows can start on a later day, and no row is then today", () => {
  const tasks = [
    task({ scheduled: T0, minutes: 60 }),
    task({ scheduled: d(1), minutes: 90 }),
    task({ scheduled: d(7), minutes: 1200 }),
  ];
  const rows = weekRows(tasks, T0, NOW, SETTINGS, {}, d(1));
  assert.deepEqual(rows.map((r) => r.date), [1, 2, 3, 4, 5, 6, 7].map(d));
  assert.ok(rows.every((r) => !r.isToday));
  assert.deepEqual(rows[0], weekRows(tasks, T0, NOW, SETTINGS)[1]);
  assert.equal(rows[6].plannedMinutes, 1200);
  assert.equal(rows[6].over, true);
});

test("weekRows sorts by rank then sortOrder", () => {
  const tasks = [
    task({ id: "low", scheduled: d(1), priority: 0, sortOrder: 0 }),
    task({ id: "p1b", scheduled: d(1), priority: 1, sortOrder: 2 }),
    task({ id: "p1a", scheduled: d(1), priority: 1, sortOrder: 1 }),
  ];
  assert.deepEqual(weekRows(tasks, T0, NOW, SETTINGS)[1].tasks.map((t) => t.id), ["p1a", "p1b", "low"]);
});

test("weekRows future over-capacity day reports free, over and ratio", () => {
  const tasks = [task({ scheduled: d(2), minutes: 560 })];
  const r = weekRows(tasks, T0, NOW, SETTINGS)[2];
  assert.equal(r.ceilingMinutes, 480);
  assert.equal(r.over, true);
  assert.equal(r.overByMinutes, 80);
  assert.equal(r.freeMinutes, 0);
  assert.equal(r.ratio, 1);
  const quiet = weekRows([task({ scheduled: d(3), minutes: 240 })], T0, NOW, SETTINGS)[3];
  assert.equal(quiet.over, false);
  assert.equal(quiet.freeMinutes, 240);
  assert.equal(quiet.ratio, 0.5);
});

test("twelve hours on an eight-hour day is over, and the user's own limit moves the line", () => {
  const tasks = [task({ scheduled: d(3), minutes: 720 })];
  assert.equal(weekRows(tasks, T0, NOW, SETTINGS)[3].overByMinutes, 240);
  const roomy = weekRows(tasks, T0, NOW, { ...SETTINGS, planMinutes: 780 })[3];
  assert.deepEqual([roomy.over, roomy.ceilingMinutes, roomy.freeMinutes], [false, 780, 60]);
});

test("weekRows is provisional and never over when settings are null", () => {
  const rows = weekRows([task({ scheduled: d(2), minutes: 100 })], T0, NOW, null);
  assert.equal(rows[2].provisional, true);
  assert.equal(rows[2].over, false);
  assert.equal(weekRows([], T0, NOW, SETTINGS)[2].provisional, false);
});

test("carriedTasks are open past-dated tasks, oldest first then sortOrder", () => {
  const tasks = [
    task({ id: "b", scheduled: d(-1), sortOrder: 1 }),
    task({ id: "a2", scheduled: d(-3), sortOrder: 2 }),
    task({ id: "a1", scheduled: d(-3), sortOrder: 1 }),
    task({ id: "done", scheduled: d(-2), status: "done" }),
    task({ id: "today", scheduled: T0 }),
    task({ id: "none", scheduled: null }),
  ];
  assert.deepEqual(carriedTasks(tasks, T0).map((t) => t.id), ["a1", "a2", "b"]);
});

test("weekHeadline branches", () => {
  const t = (n: number) => Array.from({ length: n }, () => task({}));
  const wed = d(2);
  assert.equal(weekHeadline([row({})], 0), "Nothing planned in the next 7 days.");
  assert.equal(weekHeadline([row({ tasks: t(1), plannedMinutes: 30 })], 0), "1 task, 30m planned.");
  assert.equal(
    weekHeadline([row({ tasks: t(14), plannedMinutes: 1115 })], 2),
    "14 tasks, 18h 35m planned. 2 carried over.",
  );
  assert.equal(weekHeadline([row({ tasks: t(5), plannedMinutes: 2050 })], 0), "5 tasks, 34h 10m planned.");
  assert.equal(weekHeadline([row({})], 3), "3 carried over.");
  const over = (date: string, isToday = false) => row({ date, isToday, tasks: t(1), plannedMinutes: 10, over: true });
  assert.equal(
    weekHeadline([over(wed)], 0),
    `1 task, 10m planned. ${fmtWeekday(wed)} is over capacity.`,
  );
  assert.equal(weekHeadline([over(T0, true)], 0), "1 task, 10m planned. Today is over capacity.");
  assert.equal(
    weekHeadline([over(wed), over(d(4))], 0),
    `2 tasks, 20m planned. ${fmtWeekday(wed)} and ${fmtWeekday(d(4))} are over capacity.`,
  );
  assert.equal(
    weekHeadline([over(d(1)), over(d(2)), over(d(3))], 1),
    "3 tasks, 30m planned. 3 days are over capacity. 1 carried over.",
  );
});

test("planItFor prefers carried over undated, checks fit, respects exclude", () => {
  const free = row({ freeMinutes: 60 });
  const carried = task({ id: "c", scheduled: d(-1), minutes: 45 });
  const undated = task({ id: "u", scheduled: null, minutes: 30, priority: 1 });
  assert.equal(planItFor([undated, carried], free, T0, NOW, null)?.id, "c");
  assert.equal(planItFor([undated, carried], free, T0, NOW, null, new Set(["c"]))?.id, "u");
  const big = task({ id: "big", scheduled: d(-1), minutes: 90 });
  assert.equal(planItFor([big, undated], free, T0, NOW, null)?.id, "u");
  assert.equal(planItFor([big], free, T0, NOW, null), null);
  assert.equal(planItFor([undated], free, T0, NOW, null, new Set(["u"])), null);
});

test("planItFor returns null when the day has tasks or no free time", () => {
  const undated = task({ id: "u", scheduled: null, minutes: 30 });
  assert.equal(planItFor([undated], row({ tasks: [task({})], freeMinutes: 60 }), T0, NOW, null), null);
  assert.equal(planItFor([undated], row({ freeMinutes: 0 }), T0, NOW, null), null);
});

test("planItFor skips hidden-until and blocked undated tasks", () => {
  const blocker = task({ id: "blk", scheduled: d(3) });
  const hidden = task({ id: "h", scheduled: null, minutes: 20, startOn: d(5) });
  const blocked = task({ id: "bl", scheduled: null, minutes: 20, blockedBy: ["blk"] });
  assert.equal(planItFor([blocker, hidden, blocked], row({ freeMinutes: 60 }), T0, NOW, null), null);
});

// ---- multi-day tasks span every day of their range ----
const span = (overrides: Partial<Task>) => task({ isComplex: true, ...overrides });
const ids = (r: { tasks: Task[] }) => r.tasks.map((t) => t.id);

test("weekRows shows a complex task on each day of its span and spreads its minutes over them", () => {
  const tasks = [span({ id: "s", scheduled: d(2), finishDate: d(4), minutes: 120 })];
  const rows = weekRows(tasks, T0, NOW, SETTINGS);
  for (const i of [2, 3, 4]) {
    assert.deepEqual(ids(rows[i]), ["s"], `day ${i}`);
    assert.equal(rows[i].plannedMinutes, 40);
    assert.equal(rows[i].freeMinutes, 480 - 40);
    assert.equal(rows[i].ratio, 40 / 480);
  }
  for (const i of [0, 1, 5, 6]) assert.deepEqual(ids(rows[i]), [], `day ${i}`);
});

test("weekRows shows a span that started yesterday today and on the following days", () => {
  const tasks = [span({ id: "s", scheduled: d(-1), finishDate: d(2), minutes: 60 })];
  const rows = weekRows(tasks, T0, NOW, SETTINGS);
  assert.deepEqual([0, 1, 2, 3].map((i) => ids(rows[i])), [["s"], ["s"], ["s"], []]);
  assert.deepEqual(rows.slice(0, 4).map((r) => r.plannedMinutes), [20, 20, 20, 0]);
});

test("weekRows stops a span that runs past today+6 at the last row", () => {
  const tasks = [span({ id: "s", scheduled: d(5), finishDate: d(12), minutes: 30 })];
  const rows = weekRows(tasks, T0, NOW, SETTINGS);
  assert.equal(rows.length, 7);
  assert.deepEqual([4, 5, 6].map((i) => ids(rows[i])), [[], ["s"], ["s"]]);
});

test("weekRows keeps a hidden-until complex task off the days before its start-on date", () => {
  const tasks = [span({ id: "s", scheduled: d(1), finishDate: d(5), startOn: d(3), minutes: 30 })];
  const rows = weekRows(tasks, T0, NOW, SETTINGS);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((i) => ids(rows[i])), [[], [], ["s"], ["s"], ["s"], []]);
});

test("weekRows leaves non-complex tasks on their start day only, and ignores finishDate without isComplex", () => {
  const tasks = [
    task({ id: "n", scheduled: d(2), minutes: 30 }),
    task({ id: "f", scheduled: d(2), finishDate: d(4), minutes: 30 }),
  ];
  const rows = weekRows(tasks, T0, NOW, SETTINGS);
  assert.deepEqual(ids(rows[2]).sort(), ["f", "n"]);
  assert.deepEqual(ids(rows[3]), []);
});

test("weekRows leaves a done spanning task out", () => {
  const rows = weekRows([span({ scheduled: d(1), finishDate: d(3), status: "done" })], T0, NOW, SETTINGS);
  assert.equal(rows.flatMap((r) => r.tasks).length, 0);
});

test("weekHeadline counts a spanning task and its minutes once", () => {
  const tasks = [
    span({ id: "s", scheduled: d(1), finishDate: d(3), minutes: 100 }),
    task({ id: "n", scheduled: d(2), minutes: 20 }),
  ];
  const rows = weekRows(tasks, T0, NOW, SETTINGS);
  assert.equal(rows.flatMap((r) => r.tasks).length, 4);
  assert.equal(weekHeadline(rows, 0), "2 tasks, 2h planned.");
});

test("weekHeadline counts a span that started before today once, today row included", () => {
  const tasks = [span({ id: "s", scheduled: d(-1), finishDate: d(2), minutes: 60 })];
  assert.equal(weekHeadline(weekRows(tasks, T0, NOW, SETTINGS), 0), "1 task, 1h planned.");
});

test("weekHeadline is the sum of the rows, so a span past the week counts only its days in it", () => {
  const rows = weekRows([span({ scheduled: d(5), finishDate: d(8), minutes: 240 })], T0, NOW, SETTINGS);
  assert.deepEqual(rows.map((r) => r.plannedMinutes), [0, 0, 0, 0, 0, 60, 60]);
  assert.equal(weekHeadline(rows, 0), "1 task, 2h planned.");
});

test("time already tracked on a task comes off its day", () => {
  const start = new Date(2026, 5, 10, 8, 0);
  const at = start.toISOString();
  const entry: TimeEntry = { id: "e", taskId: "a", categoryId: "c", startedAt: at, endedAt: new Date(2026, 5, 10, 8, 40).toISOString(), minutes: 40, createdAt: at, updatedAt: at };
  const tasks = [task({ id: "a", scheduled: T0, minutes: 60 }), task({ id: "b", scheduled: d(1), minutes: 30 })];
  const rows = weekRows(tasks, T0, NOW, SETTINGS, { entries: [entry, { ...entry, id: "f", taskId: "b" }] });
  assert.equal(rows[0].plannedMinutes, 20);
  assert.equal(rows[1].plannedMinutes, 0);
  assert.equal(capacity(tasks, T0, NOW, SETTINGS, { entries: [entry] }).plannedMinutes, 20);
});

test("a task committed today is on today's row only", () => {
  const rows = weekRows([task({ id: "b", scheduled: d(2), minutes: 60, committedOn: T0 })], T0, NOW, SETTINGS);
  assert.deepEqual([ids(rows[0]), ids(rows[2])], [["b"], []]);
  assert.equal(weekHeadline(rows, 0), "1 task, 1h planned.");
});

test("weekRows takes calendar events off each day, today included", () => {
  const ev = (n: number, h: number, hours: number) => ({
    id: `${n}-${h}`, title: "Offsite", allDay: false,
    start: new Date(2026, 5, 10 + n, h).toISOString(), end: new Date(2026, 5, 10 + n, h + hours).toISOString(),
  });
  const tasks = [task({ scheduled: T0, minutes: 60 }), task({ scheduled: d(1), minutes: 360 })];
  const data = { events: [ev(0, 15, 3), ev(1, 9, 3)] };
  const rows = weekRows(tasks, T0, NOW, SETTINGS, data);
  assert.deepEqual([rows[0].ceilingMinutes, rows[0].freeMinutes], [300, 240]);
  assert.equal(capacity(tasks, T0, NOW, SETTINGS, data).freeMinutes, 240);
  assert.deepEqual([rows[1].ceilingMinutes, rows[1].over, rows[1].overByMinutes], [300, true, 60]);
  assert.equal(rows[2].ceilingMinutes, 480);
});

test("a carried task committed to today is today's, not carried over", () => {
  const old = task({ scheduled: d(-3) });
  const pulled = task({ scheduled: d(-3), committedOn: T0 });
  assert.deepEqual(carriedTasks([old, pulled], T0), [old]);
});
