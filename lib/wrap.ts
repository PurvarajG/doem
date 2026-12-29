import { minutesByTask, trackedByDay, type TrackedSpan } from "./day-numbers";
import { fmtHours, rank } from "./format";
import { isHiddenUntil } from "./next";
import { addDays, daysBetween, toISODate } from "./parse";
import { planAccuracy } from "./tracking-stats";
import type { Task, TimeEntry } from "./types";

/** Open tasks untouched for this many days show under "Gone quiet". */
export const QUIET_AFTER_DAYS = 14;
/** Undated project tasks one weekly reset brings back, at most. */
export const BACKLOG_SHOWN = 5;

function startedOn(e: TimeEntry, dayISO: string): boolean {
  return toISODate(new Date(e.startedAt)) === dayISO;
}

/** Tasks with status 'done' whose completedAt falls on dayISO, oldest completion first. */
export function doneOn(tasks: Task[], dayISO: string): Task[] {
  return tasks
    .filter(
      (t) =>
        t.status === "done" &&
        !!t.completedAt &&
        toISODate(new Date(t.completedAt)) === dayISO,
    )
    .sort(
      (a, b) =>
        new Date(a.completedAt as string).getTime() -
        new Date(b.completedAt as string).getTime(),
    );
}

/** The one calm line for the top of the wrap page. */
export function calmLine(doneCount: number, tracked: number): string {
  if (doneCount <= 0 && tracked <= 0) return "Nothing marked done today.";
  if (doneCount <= 0) return `${fmtHours(tracked)} tracked, nothing marked done.`;
  if (tracked <= 0) return `${doneCount} done.`;
  return `${doneCount} done, ${fmtHours(tracked)} tracked.`;
}

export type EstimateMiss = { task: Task; planned: number; actual: number; over: number };

/** The biggest gaps between estimate and tracked time for tasks touched on dayISO. */
export function estimateMisses(
  tasks: Task[],
  entries: TimeEntry[],
  dayISO: string,
  now: Date,
  limit = 3,
): EstimateMiss[] {
  const spent = minutesByTask(entries, now);
  const startedToday = new Set(entries.filter((e) => startedOn(e, dayISO)).map((e) => e.taskId));
  const doneToday = new Set(doneOn(tasks, dayISO).map((t) => t.id));

  const out: EstimateMiss[] = [];
  for (const task of tasks) {
    if (task.noEstimate || (!doneToday.has(task.id) && !startedToday.has(task.id))) continue;
    const planned = task.minutes;
    const actual = spent.get(task.id) ?? 0;
    if (!(planned > 0) || !(actual > 0)) continue;
    const over = actual - planned;
    // An unfinished task is not under its estimate, only not done yet.
    if (over === 0 || (over < 0 && task.status !== "done")) continue;
    out.push({ task, planned, actual, over });
  }
  out.sort(
    (a, b) => Math.abs(b.over) - Math.abs(a.over) || a.task.title.localeCompare(b.task.title),
  );
  return out.slice(0, Math.max(0, limit));
}

function byRankThenOrder(a: Task, b: Task): number {
  return rank(a) - rank(b) || a.sortOrder - b.sortOrder;
}

/** Wrap's Tomorrow list: what is planned for tomorrow, and what Today will show as carried over. */
export function tomorrowTasks(
  tasks: Task[],
  todayISO: string,
): { planned: Task[]; carried: Task[] } {
  const tomorrow = addDays(todayISO, 1);
  const planned: Task[] = [];
  const carried: Task[] = [];
  for (const t of tasks) {
    if (t.status !== "open" || t.scheduled === null) continue;
    if (isHiddenUntil(t, tomorrow)) continue;
    if (t.scheduled === tomorrow) {
      planned.push(t);
      continue;
    }
    if (t.scheduled > todayISO) continue;
    const spansTomorrow =
      t.isComplex && t.finishDate !== undefined && t.finishDate >= tomorrow;
    if (spansTomorrow) continue;
    carried.push(t);
  }
  return { planned: planned.sort(byRankThenOrder), carried: carried.sort(byRankThenOrder) };
}

/**
 * The day this week's reset began: the latest reset day up to and including
 * today. weeklyResetDay is 0 (Sunday) to 6, as stored in settings.
 */
export function lastResetDay(todayISO: string, weeklyResetDay: number): string {
  const [y, m, d] = todayISO.split("-").map(Number);
  return addDays(todayISO, -((new Date(y, m - 1, d).getDay() - weeklyResetDay + 7) % 7));
}

/** Local YYYY-MM-DD of the latest sign of life on a task. */
export function lastTouched(task: Task, entries: TimeEntry[]): string {
  const stamps: string[] = [task.createdAt];
  if (task.stageEnteredAt) stamps.push(task.stageEnteredAt);
  if (task.completedAt) stamps.push(task.completedAt);
  if (task.touchedAt) stamps.push(task.touchedAt);
  for (const e of entries) {
    if (e.taskId !== task.id) continue;
    stamps.push(e.startedAt);
    if (e.endedAt) stamps.push(e.endedAt);
  }
  let best = "";
  for (const s of stamps) {
    const day = toISODate(new Date(s));
    if (day > best) best = day;
  }
  return best;
}

/** Open tasks untouched for `days` or more days, oldest first. One with a day still to come has a plan. */
export function goneQuiet(
  tasks: Task[],
  entries: TimeEntry[],
  todayISO: string,
  days: number = QUIET_AFTER_DAYS,
): Task[] {
  const rows: { task: Task; touched: string }[] = [];
  for (const task of tasks) {
    if (task.status !== "open" || isHiddenUntil(task, todayISO)) continue;
    if (task.scheduled !== null && task.scheduled > todayISO) continue;
    const touched = lastTouched(task, entries);
    if (daysBetween(touched, todayISO) >= days) rows.push({ task, touched });
  }
  rows.sort(
    (a, b) =>
      (a.touched < b.touched ? -1 : a.touched > b.touched ? 1 : 0) ||
      a.task.title.localeCompare(b.task.title),
  );
  return rows.map((r) => r.task);
}

export type WeekNumbers = { done: number; trackedMinutes: number; accuracy: number | null };

/** Three calm numbers for the last 7 days ending today. */
export function weekNumbers(
  tasks: Task[],
  entries: TimeEntry[],
  spans: TrackedSpan[],
  todayISO: string,
  now: Date,
): WeekNumbers {
  const first = addDays(todayISO, -6);
  const inWindow = (iso: string) => iso >= first && iso <= todayISO;

  let done = 0;
  for (const t of tasks) {
    if (t.status === "done" && t.completedAt && inWindow(toISODate(new Date(t.completedAt)))) {
      done += 1;
    }
  }

  const { percent: accuracy } = planAccuracy(tasks, minutesByTask(entries, now), first, todayISO);
  const trackedMinutes = trackedByDay(spans, todayISO, 7, now).reduce((sum, m) => sum + m, 0);
  return { done, trackedMinutes, accuracy };
}
