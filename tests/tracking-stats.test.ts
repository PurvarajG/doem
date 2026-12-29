import assert from "node:assert/strict";
import test, { describe } from "node:test";
import { coveragePercent, minutesByProject } from "../lib/tracking-stats";
import {
  accuracyByDay,
  planAccuracy,
  sessionStats,
  sessionsByDay,
  sparkSeries,
  weekTotals,
  weekdayAverage,
} from "../lib/tracking-stats";
import { rangeDays } from "../lib/day-numbers";
import type { Project, Segment, Task, TrackingSettings } from "../lib/types";

const now = new Date("2026-01-01T12:00:00.000Z");

const projects: Project[] = [
  { id: "proj-1", name: "Atlas Launch", color: "#0052ff", archived: false, sortOrder: 0, createdAt: "2026-01-01T00:00:00.000Z" },
  { id: "proj-2", name: "Homebase", color: "#ff0000", archived: false, sortOrder: 1, createdAt: "2026-01-01T00:00:00.000Z" },
];

const tasks: Task[] = [
  {
    id: "task-1",
    title: "Atlas task",
    projectId: "proj-1",
    boardOrder: 0,
    tags: [],
    scheduled: "2026-01-01",
    minutes: 30,
    priority: 0,
    status: "open",
    isComplex: false,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    subtasks: [],
  },
  {
    id: "task-2",
    title: "Projectless task",
    boardOrder: 0,
    tags: [],
    scheduled: "2026-01-01",
    minutes: 30,
    priority: 0,
    status: "open",
    isComplex: false,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    subtasks: [],
  },
];

function segment(patch: Partial<Segment>): Segment {
  return {
    id: crypto.randomUUID(),
    startedAt: "2026-01-01T09:00:00.000Z",
    endedAt: "2026-01-01T10:00:00.000Z",
    categoryId: "cat-1",
    source: "manual",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...patch,
  };
}

test("minutesByProject groups task-linked segments through the task's project", () => {
  const rows = minutesByProject(
    [
      segment({ taskId: "task-1" }),
      segment({ taskId: "task-2" }),
      segment({ activityId: "act-1", taskId: undefined }),
    ],
    tasks,
    projects,
    now,
  );

  const atlas = rows.find((r) => r.project?.id === "proj-1");
  const noProject = rows.find((r) => r.project === null);
  assert.equal(atlas?.minutes, 60);
  assert.equal(noProject?.minutes, 60, "a task with no project lands in the No project bucket");
  assert.equal(rows.some((r) => r.project?.id === "proj-2"), false, "an untracked project contributes nothing");
  assert.equal(
    rows.reduce((sum, r) => sum + r.minutes, 0),
    120,
    "the activity-only segment is excluded entirely",
  );
});

test("minutesByProject counts a running task segment up to now", () => {
  const rows = minutesByProject(
    [segment({ taskId: "task-1", startedAt: "2026-01-01T11:30:00.000Z", endedAt: undefined })],
    tasks,
    projects,
    now,
  );
  assert.equal(rows[0].minutes, 30);
});

// ---- Phase 9 additions. Local-time dates so tests do not depend on the machine zone. ----
const L = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
// Wed 2026-11-11 noon local.
const nowP9 = new Date(2026, 10, 11, 12, 0);

function seg(startedAt: string, endedAt: string | undefined, taskId?: string): Segment {
  return {
    id: `s-${startedAt}`,
    startedAt,
    endedAt,
    categoryId: "c",
    taskId,
    source: "manual",
    createdAt: startedAt,
    updatedAt: startedAt,
  } as Segment;
}

function tk(id: string, minutes: number, over: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    boardOrder: 0,
    tags: [],
    scheduled: "2026-11-11",
    minutes,
    priority: 0,
    status: "open",
    isComplex: false,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    subtasks: [],
    ...over,
  } as Task;
}

test("rangeDays is oldest first and ends at endISO", () => {
  assert.deepEqual(rangeDays("2026-03-02", 3), ["2026-02-28", "2026-03-01", "2026-03-02"]);
});

test("sessionsByDay counts segments by start day", () => {
  const out = sessionsByDay(
    [seg(L(2026, 11, 10, 23, 30), L(2026, 11, 11, 1, 0)), seg(L(2026, 11, 11, 9, 0), L(2026, 11, 11, 10, 0))],
    "2026-11-11",
    3,
  );
  assert.deepEqual(out, [0, 1, 1]);
});

test("weekTotals spans the Monday boundary", () => {
  const segs = [
    seg(L(2026, 11, 8, 10, 0), L(2026, 11, 8, 11, 0)), // Sun, last week: 60
    seg(L(2026, 11, 2, 10, 0), L(2026, 11, 2, 12, 0)), // Mon last week: 120
    seg(L(2026, 11, 9, 9, 0), L(2026, 11, 9, 9, 30)), // Mon this week: 30
    seg(L(2026, 11, 11, 11, 0), undefined), // running Wed: 60
  ];
  assert.deepEqual(weekTotals(segs, "2026-11-11", nowP9), { thisWeek: 90, lastWeek: 180 });
});

test("weekdayAverage skips weekends and zero days", () => {
  // Series ends Sun 2026-11-15, 7 days: Mon..Sun
  const r = weekdayAverage([60, 0, 120, 30, 0, 500, 500], "2026-11-15");
  assert.deepEqual(r, { average: 70, weekdays: 3 });
  assert.deepEqual(weekdayAverage([0, 0, 90], "2026-11-15"), { average: 0, weekdays: 0 });
});

const done = (id: string, minutes: number, day: number) =>
  tk(id, minutes, { status: "done", completedAt: L(2026, 11, day, 11, 0) });

test("planAccuracy scores each finished task on all its time", () => {
  const tasks = [done("a", 60, 11), done("b", 30, 11), done("c", 45, 11), done("free", 0, 11)];
  const spent = new Map([["a", 30], ["b", 60], ["free", 20]]); // 0.5, 0.5 and 30 over, nothing on c
  assert.deepEqual(planAccuracy(tasks, spent, "2026-11-11", "2026-11-11"), { percent: 50, overByAvg: 30 });
});

test("starting a task does not lower planAccuracy", () => {
  const spent = new Map([["a", 60], ["b", 1]]);
  const before = planAccuracy([done("a", 60, 11)], spent, "2026-11-05", "2026-11-11");
  assert.deepEqual(before, { percent: 100, overByAvg: 0 });
  assert.deepEqual(planAccuracy([done("a", 60, 11), tk("b", 60)], spent, "2026-11-05", "2026-11-11"), before);
});

test("planAccuracy counts tasks finished in the period only, and is null with none", () => {
  const spent = new Map([["a", 60], ["b", 30]]);
  const tasks = [done("a", 60, 11), done("b", 60, 4)];
  assert.equal(planAccuracy(tasks, spent, "2026-11-05", "2026-11-11").percent, 100);
  assert.deepEqual(planAccuracy([tk("a", 60)], spent, "2026-11-05", "2026-11-11"), { percent: null, overByAvg: 0 });
});

test("planAccuracy skips tasks nobody estimated", () => {
  const spent = new Map([["a", 60], ["b", 90]]);
  const tasks = [done("a", 60, 11), { ...done("b", 30, 11), noEstimate: true }];
  assert.deepEqual(planAccuracy(tasks, spent, "2026-11-11", "2026-11-11"), { percent: 100, overByAvg: 0 });
});

test("accuracyByDay goes by the day a task was finished, 0 on a day with none", () => {
  assert.deepEqual(accuracyByDay([done("a", 60, 11)], new Map([["a", 45]]), "2026-11-11", 2), [0, 75]);
});

test("sessionStats reports count and longest", () => {
  const out = sessionStats(
    [seg(L(2026, 11, 11, 8, 0), L(2026, 11, 11, 8, 20)), seg(L(2026, 11, 11, 9, 0), L(2026, 11, 11, 10, 0))],
    nowP9,
  );
  assert.deepEqual(out, { count: 2, longest: 60 });
});

test("sparkSeries averages consecutive buckets", () => {
  assert.deepEqual(sparkSeries([1, 2, 3]), [1, 2, 3]);
  assert.deepEqual(sparkSeries([2, 4, 6, 8, 10], 2), [4, 9]);
  assert.ok(sparkSeries(Array.from({ length: 28 }, (_, i) => i)).length <= 12);
});

const COVERAGE_SETTINGS: TrackingSettings = {
  dayStartHour: 4,
  wakingStartHour: 7,
  wakingEndHour: 23,
  minGapMinutes: 10,
  moduleOrder: [],
  hiddenModules: [],
  collapsedModules: [],
  hiddenNavItems: [],
  updatedAt: "2026-03-01T09:00:00.000Z",
};

function coverageSeg(startedAt: string, endedAt: string): Segment {
  return { id: startedAt, startedAt, endedAt, categoryId: "c", source: "backfill", createdAt: startedAt, updatedAt: startedAt };
}

describe("coveragePercent", () => {
  test("a logged night's sleep counts only its waking-hours part", () => {
    // 23:40 to 07:30 is 470 minutes, but only 07:00 to 07:30 is inside waking hours.
    const sleep = coverageSeg(L(2026, 3, 1, 23, 40), L(2026, 3, 2, 7, 30));
    const pct = coveragePercent([sleep], "2026-03-02", "2026-03-03", COVERAGE_SETTINGS, new Date(2026, 2, 3, 9));
    assert.equal(pct, Math.round((30 / (16 * 60)) * 100));
  });

  test("today counts tracked time up to now only", () => {
    const s = coverageSeg(L(2026, 3, 5, 7), L(2026, 3, 5, 8));
    assert.equal(coveragePercent([s], "2026-03-05", "2026-03-05", COVERAGE_SETTINGS, new Date(2026, 2, 5, 9)), 50);
  });
});
