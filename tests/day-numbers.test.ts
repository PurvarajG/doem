import assert from "node:assert/strict";
import test from "node:test";
import {
  busyMinutes, dayRoom, leftOn, minutesByTask, planLimit, plannedByDay, plannedMinutes, trackedByDay, trackedWeek, remainingMinutes, tasksOn, trackedMinutes, weekTaskCount,
} from "../lib/day-numbers";
import type { ExternalEvent } from "../lib/icloud";
import { addDays } from "../lib/parse";
import { PLAN_MINUTES_DEFAULT, type Task, type TimeEntry } from "../lib/types";

const TODAY = "2026-11-12"; // Thursday
const NOW = new Date(2026, 10, 12, 10, 0);
const d = (n: number) => addDays(TODAY, n);

let seq = 0;
function mk(over: Partial<Task> = {}): Task {
  seq += 1;
  return {
    id: `t${seq}`, title: `Task ${seq}`, boardOrder: 0, tags: [], scheduled: TODAY, minutes: 60, priority: 0,
    status: "open", isComplex: false, sortOrder: seq, createdAt: "2026-11-01T00:00:00.000Z", subtasks: [], ...over,
  };
}
const span = (from: string, to: string, minutes: number, over: Partial<Task> = {}) =>
  mk({ isComplex: true, scheduled: from, finishDate: to, minutes, ...over });

/** An entry of `minutes`, or a running one when left out. */
function entry(taskId: string, start: Date, minutes?: number): TimeEntry {
  seq += 1;
  const startedAt = start.toISOString();
  const endedAt = minutes === undefined ? undefined : new Date(start.getTime() + minutes * 60_000).toISOString();
  return { id: `e${seq}`, taskId, categoryId: "c", startedAt, endedAt, minutes, createdAt: startedAt, updatedAt: startedAt };
}

test("remaining is the estimate minus everything tracked, running timer included, never below 0", () => {
  const a = mk({ id: "a", minutes: 60 });
  const b = mk({ id: "b", minutes: 30 });
  const spent = minutesByTask(
    [entry("a", new Date(2026, 10, 10, 9, 0), 20), entry("a", new Date(2026, 10, 12, 9, 45)), entry("b", new Date(2026, 10, 12, 8, 0), 45)],
    NOW,
  );
  assert.equal(remainingMinutes(a, spent), 25);
  assert.equal(remainingMinutes(b, spent), 0);
  assert.equal(remainingMinutes(mk({ minutes: 15 }), spent), 15);
});

test("a multi-day task is spread over its days, and the parts add up exactly", () => {
  const t = span(d(1), d(3), 100);
  const parts = [0, 1, 2, 3, 4].map((n) => plannedMinutes([t], d(n), TODAY));
  assert.deepEqual(parts, [0, 34, 33, 33, 0]);
});

test("a span already under way spreads what remains over the days left", () => {
  const t = span(d(-2), d(1), 480, { id: "s" });
  const spent = new Map([["s", 180]]);
  assert.deepEqual([d(0), d(1), d(2)].map((iso) => leftOn(t, iso, TODAY, spent)), [150, 150, 0]);
});

test("a span hidden until later is spread from the day it shows", () => {
  const t = span(d(1), d(4), 60, { startOn: d(3) });
  assert.deepEqual([1, 2, 3, 4].map((n) => plannedMinutes([t], d(n), TODAY)), [0, 0, 30, 30]);
  assert.deepEqual(tasksOn([t], d(2), TODAY), []);
});

test("a task committed today counts today only, whatever day it was on", () => {
  const later = mk({ scheduled: d(2), committedOn: TODAY });
  const old = mk({ scheduled: d(-3), committedOn: TODAY });
  const undated = mk({ scheduled: null, committedOn: TODAY });
  const tasks = [later, old, undated];
  assert.equal(plannedMinutes(tasks, TODAY, TODAY), 180);
  assert.equal(plannedMinutes(tasks, d(2), TODAY), 0);
  assert.equal(tasksOn(tasks, TODAY, TODAY).length, 3);
});

test("done, trashed, undated, carried over and hidden tasks are not planned", () => {
  const tasks = [
    mk({ status: "done" }), mk({ status: "trashed" }), mk({ scheduled: null }), mk({ scheduled: d(-1) }),
    mk({ startOn: d(1) }), span(d(-5), d(-1), 60),
  ];
  assert.equal(plannedMinutes(tasks, TODAY, TODAY), 0);
  assert.deepEqual(tasksOn(tasks, TODAY, TODAY), []);
});

test("the week count takes a multi-day task once", () => {
  assert.equal(weekTaskCount([span(d(-1), d(3), 60), mk({ scheduled: d(6) }), mk({ scheduled: d(7) })], TODAY), 2);
});

const WAKING = { wakingStartHour: 7, wakingEndHour: 23 };

test("the planning limit is the user's, or eight hours until they choose", () => {
  assert.equal(planLimit({ planMinutes: 360 }), 360);
  assert.equal(planLimit({ planMinutes: null }), PLAN_MINUTES_DEFAULT);
  assert.equal(planLimit(null), 480);
});

test("tracked minutes split at midnight and count a running timer to now", () => {
  const spans = [
    entry("a", new Date(2026, 10, 11, 23, 30), 75),
    entry("a", new Date(2026, 10, 12, 9, 40)),
  ];
  assert.equal(trackedMinutes(spans, d(-1), NOW), 30);
  assert.equal(trackedMinutes(spans, TODAY, NOW), 45 + 20);
  assert.equal(trackedMinutes(spans, d(1), NOW), 0);
});

test("a future day holds the planning limit, not the waking day", () => {
  assert.deepEqual(dayRoom(d(1), NOW, WAKING), { minutes: 480, limitMinutes: 480 });
  assert.deepEqual(dayRoom(d(1), NOW, { ...WAKING, planMinutes: 300 }), { minutes: 300, limitMinutes: 300 });
});

test("today holds the smaller of the time left and the limit less what is tracked on tasks", () => {
  const entries = [entry("a", new Date(2026, 10, 12, 7, 0), 90)];
  assert.deepEqual(dayRoom(TODAY, NOW, WAKING, { entries }), { minutes: 390, limitMinutes: 480 });
  // At 20:00 the clock is the tighter of the two.
  const evening = new Date(2026, 10, 12, 20, 0);
  assert.deepEqual(dayRoom(TODAY, evening, WAKING, { entries }), { minutes: 180, limitMinutes: null });
  // Ten hours tracked: nothing left, never negative.
  const long = [entry("a", new Date(2026, 10, 12, 0, 0), 600)];
  assert.equal(dayRoom(TODAY, NOW, WAKING, { entries: long }).minutes, 0);
});

test("the plan of a day keeps finished tasks and full estimates, oldest day first", () => {
  const tasks = [
    mk({ id: "a", minutes: 60 }),
    mk({ minutes: 15, status: "done" }),
    mk({ minutes: 60, scheduled: d(-2) }),
    mk({ minutes: 99, status: "trashed" }),
    mk({ minutes: 99, scheduled: null }),
  ];
  assert.deepEqual(plannedByDay(tasks, TODAY, 4, TODAY, new Map([["a", 45]])), [0, 60, 0, 75]);
});

test("the plan of a day spreads a multi-day task, and is never less than what is left", () => {
  const done = span(d(-3), TODAY, 80, { status: "done" });
  assert.deepEqual(plannedByDay([done], TODAY, 4, TODAY), [20, 20, 20, 20]);
  // Nothing done yet: what is left has piled up on the days that remain.
  const late = span(d(-2), d(1), 240);
  assert.deepEqual(plannedByDay([late], d(1), 4, TODAY), [60, 60, 120, 120]);
  assert.equal(plannedMinutes([late], TODAY, TODAY), 120);
});

test("the plan of a day includes a task committed to it, before and after it is done", () => {
  const open = mk({ scheduled: d(-4), committedOn: TODAY, minutes: 50 });
  assert.deepEqual(plannedByDay([open], TODAY, 1, TODAY), [50]);
  assert.deepEqual(plannedByDay([{ ...open, status: "done" }], TODAY, 1, TODAY), [50]);
});

function event(from: Date, to: Date): ExternalEvent {
  seq += 1;
  return { id: `ev${seq}`, title: "Meeting", start: from.toISOString(), end: to.toISOString(), allDay: false };
}
const at = (n: number, h: number, m = 0) => new Date(2026, 10, 12 + n, h, m);

test("busy minutes merge overlaps, stay inside waking hours and leave all-day events out", () => {
  const events: ExternalEvent[] = [
    event(at(1, 9), at(1, 11)),
    event(at(1, 10), at(1, 10, 30)),
    event(at(1, 10, 30), at(1, 12)),
    event(at(1, 22), at(2, 1)), // one hour before 23:00
    event(at(1, 5), at(1, 7, 15)), // fifteen minutes after 07:00
    event(at(1, 15), at(1, 15)),
    { id: "day", title: "Holiday", start: d(1), end: d(2), allDay: true },
  ];
  assert.equal(busyMinutes(events, d(1), WAKING), 180 + 60 + 15);
  assert.equal(busyMinutes(events, d(3), WAKING), 0);
});

test("events come off the planning limit of a later day", () => {
  const events = [event(at(1, 9), at(1, 12))];
  assert.deepEqual(dayRoom(d(1), NOW, WAKING, { events }), { minutes: 300, limitMinutes: 480 });
  assert.equal(dayRoom(d(1), NOW, { ...WAKING, planMinutes: 120 }, { events }).minutes, 0);
});

test("today, past events come off the limit and only events to come off the clock", () => {
  const events = [event(at(0, 8), at(0, 10, 30)), event(at(0, 20), at(0, 22))];
  // 480 less 4h 30m of events; the clock has 13h less 2h 30m.
  assert.deepEqual(dayRoom(TODAY, NOW, WAKING, { events }), { minutes: 210, limitMinutes: 480 });
  // At 19:00 four hours are left, two of them taken.
  assert.deepEqual(dayRoom(TODAY, at(0, 19), WAKING, { events }), { minutes: 120, limitMinutes: null });
});

test("tracked days come oldest first, and the week runs Monday to Sunday", () => {
  const spans = [
    { startedAt: at(-1, 23, 30).toISOString(), endedAt: at(0, 0, 45).toISOString() },
    { startedAt: at(-3, 9).toISOString(), endedAt: at(-3, 9, 20).toISOString() },
    { startedAt: at(0, 9).toISOString() },
  ];
  // 2026-11-12 is a Thursday, and NOW is 10:00.
  assert.deepEqual(trackedByDay(spans, TODAY, 3, NOW), [0, 30, 105]);
  assert.deepEqual(trackedWeek(spans, TODAY, NOW), [20, 0, 30, 105, 0, 0, 0]);
});
