import type { ExternalEvent } from "./icloud";
import { mondayOfWeek } from "./calendar";
import { addDays, daysBetween, toISODate } from "./parse";
import { DAY_END_HOUR, PLAN_MINUTES_DEFAULT, type Task, type TimeEntry, type TrackingSettings } from "./types";

/**
 * One function per number, so every screen that shows it shows the same one.
 * All pure: tasks, entries and `now` are passed in.
 */

/** What a day's numbers need besides the tasks. Anything left out counts as none. */
export type DayData = { entries?: TimeEntry[]; events?: ExternalEvent[] };

/** Minutes tracked per task id. */
export type Spent = ReadonlyMap<string, number>;

const NOTHING: Spent = new Map();

/** All the time ever tracked on each task, a running timer included. */
export function minutesByTask(entries: TimeEntry[], now: Date): Spent {
  const totals = new Map<string, number>();
  for (const e of entries) {
    const minutes = e.endedAt
      ? (e.minutes ?? 0)
      : Math.max(0, Math.floor((now.getTime() - new Date(e.startedAt).getTime()) / 60_000));
    totals.set(e.taskId, (totals.get(e.taskId) ?? 0) + minutes);
  }
  return totals;
}

/** What a task still needs: its estimate minus the time tracked on it, never below 0. */
export function remainingMinutes(task: Task, spent: Spent = NOTHING): number {
  return Math.max(0, task.minutes - (spent.get(task.id) ?? 0));
}

type Span = { from: string; to: string };

/** The days an open task still sits on, seen from today: one day, or what is left of a multi-day span. */
function daysLeft(t: Task, todayISO: string): Span | null {
  if (t.status !== "open") return null;
  const today = { from: todayISO, to: todayISO };
  const committed = t.committedOn === todayISO;
  if (t.scheduled === null) return committed ? today : null;
  const to = t.isComplex ? (t.finishDate ?? t.scheduled) : t.scheduled;
  const from = [t.scheduled, todayISO, t.isComplex ? (t.startOn ?? "") : ""].reduce((a, b) => (a > b ? a : b));
  const hidden = !t.isComplex && !!t.startOn && t.startOn > t.scheduled;
  // A task pulled into today from another day is today's, and only today's.
  if (committed && (from > todayISO || to < todayISO || hidden)) return today;
  return from > to || hidden ? null : { from, to };
}

/** The share of `minutes` that falls on `date`: whole minutes that add up exactly over the span. */
function share(minutes: number, { from, to }: Span, date: string): number {
  if (date < from || date > to) return 0;
  const days = daysBetween(from, to) + 1;
  return Math.floor(minutes / days) + (daysBetween(from, date) < minutes % days ? 1 : 0);
}

/** Open tasks that count toward `date` (today or later). */
export function tasksOn(tasks: Task[], date: string, todayISO: string): Task[] {
  return tasks.filter((t) => {
    const span = daysLeft(t, todayISO);
    return span !== null && span.from <= date && date <= span.to;
  });
}

/** How many different tasks sit on the next seven days. */
export function weekTaskCount(tasks: Task[], todayISO: string): number {
  const ids = new Set<string>();
  for (let i = 0; i < 7; i++) for (const t of tasksOn(tasks, addDays(todayISO, i), todayISO)) ids.add(t.id);
  return ids.size;
}

/** What one task still needs on `date`. A multi-day task's remaining minutes are spread over its days left. */
export function leftOn(task: Task, date: string, todayISO: string, spent: Spent = NOTHING): number {
  const span = daysLeft(task, todayISO);
  return span ? share(remainingMinutes(task, spent), span, date) : 0;
}

/** Work still planned for `date` (today or later). */
export function plannedMinutes(tasks: Task[], date: string, todayISO: string, spent: Spent = NOTHING): number {
  return tasks.reduce((sum, t) => sum + leftOn(t, date, todayISO, spent), 0);
}

/** Local dates, oldest first, `days` long, ending at endISO (inclusive). */
export function rangeDays(endISO: string, days: number): string[] {
  return Array.from({ length: Math.max(0, days) }, (_, i) => addDays(endISO, i - (days - 1)));
}

/** One task's part in the plan of `date`, done or not. */
function planOn(t: Task, date: string, todayISO: string, spent: Spent): number {
  if (t.status === "trashed") return 0;
  if (t.status === "open" && date >= todayISO) {
    const span = daysLeft(t, todayISO);
    return span ? share(t.isComplex ? remainingMinutes(t, spent) : t.minutes, span, date) : 0;
  }
  // Finished, or a day gone by: the estimate, on the days it was planned for.
  const to = t.isComplex ? (t.finishDate ?? t.scheduled) : t.scheduled;
  if (t.scheduled !== null && to !== null && t.scheduled <= date && date <= to) {
    return share(t.minutes, { from: t.scheduled, to }, date);
  }
  return t.committedOn === date ? t.minutes : 0;
}

/**
 * The whole plan of each day, finished tasks included: what tracked time is
 * compared with. `plannedMinutes` is the part of it still to do.
 */
export function plannedByDay(
  tasks: Task[],
  endISO: string,
  days: number,
  todayISO: string,
  spent: Spent = NOTHING,
): number[] {
  return rangeDays(endISO, days).map((date) => tasks.reduce((sum, t) => sum + planOn(t, date, todayISO, spent), 0));
}

type DaySettings = Partial<Pick<TrackingSettings, "planMinutes" | "wakingStartHour" | "wakingEndHour">> | null;

/** How much the user can plan per day, tasks and events together. */
export function planLimit(settings: Pick<DaySettings & object, "planMinutes"> | null): number {
  return settings?.planMinutes ?? PLAN_MINUTES_DEFAULT;
}

function hourOn(dateISO: string, hour: number): Date {
  const [y, m, d] = dateISO.split("-").map(Number);
  return new Date(y, m - 1, d, hour);
}

export type TrackedSpan = { startedAt: string; endedAt?: string };

/** Tracked minutes that fall on a local date: split at midnight, a running timer counted to `now`. */
export function trackedMinutes(spans: TrackedSpan[], date: string, now: Date): number {
  const from = hourOn(date, 0).getTime();
  const to = hourOn(date, 24).getTime();
  const ms = spans.reduce((sum, s) => {
    const start = Math.max(new Date(s.startedAt).getTime(), from);
    const end = Math.min(s.endedAt ? new Date(s.endedAt).getTime() : now.getTime(), to);
    return sum + Math.max(0, end - start);
  }, 0);
  return Math.round(ms / 60_000);
}

/** `trackedMinutes` for each day, oldest first, `days` long, ending at endISO (inclusive). */
export function trackedByDay(spans: TrackedSpan[], endISO: string, days: number, now: Date): number[] {
  return rangeDays(endISO, days).map((date) => trackedMinutes(spans, date, now));
}

/** `trackedMinutes` for each day of todayISO's week, Monday to Sunday. The week's total is their sum. */
export function trackedWeek(spans: TrackedSpan[], todayISO: string, now: Date): number[] {
  return trackedByDay(spans, addDays(mondayOfWeek(todayISO), 6), 7, now);
}

export type BusySpan = { start: Date; end: Date; titles: string[] };

/** Calendar time between two moments: overlaps merged, all-day events left out, earliest first. */
export function busySpans(events: ExternalEvent[], from: Date, to: Date): BusySpan[] {
  const spans: BusySpan[] = [];
  const timed = events
    .filter((e) => !e.allDay)
    .map((e) => ({
      start: new Date(Math.max(new Date(e.start).getTime(), from.getTime())),
      end: new Date(Math.min(new Date(e.end).getTime(), to.getTime())),
      titles: [e.title],
    }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  for (const s of timed) {
    const last = spans.at(-1);
    if (last && s.start <= last.end) {
      if (s.end > last.end) last.end = s.end;
      last.titles.push(...s.titles);
    } else spans.push(s);
  }
  return spans;
}

/** Minutes of `date`'s waking hours that calendar events take, from `since` on when given. */
export function busyMinutes(events: ExternalEvent[], date: string, settings: DaySettings, since?: Date): number {
  const wake = hourOn(date, settings?.wakingStartHour ?? 0);
  const from = since && since > wake ? since : wake;
  const spans = busySpans(events, from, hourOn(date, settings?.wakingEndHour ?? DAY_END_HOUR));
  return Math.round(spans.reduce((sum, s) => sum + s.end.getTime() - s.start.getTime(), 0) / 60_000);
}

/** `limitMinutes` is the planning limit when that is what decides the room, null when the clock does. */
export type DayRoom = { minutes: number; limitMinutes: number | null };

/**
 * How much planned work `date` can hold. A later day holds the planning limit
 * less its calendar events. Today that also loses the time tracked on tasks, and
 * can't be more than the waking time left less the events still to come.
 */
export function dayRoom(date: string, now: Date, settings: DaySettings, { entries = [], events = [] }: DayData = {}): DayRoom {
  const limitMinutes = planLimit(settings);
  const forTasks = limitMinutes - busyMinutes(events, date, settings);
  if (date !== toISODate(now)) return { minutes: Math.max(0, forTasks), limitMinutes };
  const end = hourOn(date, settings?.wakingEndHour ?? DAY_END_HOUR);
  const clock = Math.round((end.getTime() - now.getTime()) / 60_000);
  const byClock = Math.max(0, clock - busyMinutes(events, date, settings, now));
  const byLimit = Math.max(0, forTasks - trackedMinutes(entries, date, now));
  return byClock <= byLimit ? { minutes: byClock, limitMinutes: null } : { minutes: byLimit, limitMinutes };
}
