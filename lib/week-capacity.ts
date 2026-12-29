import type { Task, TrackingSettings } from "./types";
import { dayRoom, minutesByTask, plannedMinutes, tasksOn, type DayData } from "./day-numbers";
import { fmtHours, fmtWeekday, rank } from "./format";
import { isBlocked, isHiddenUntil, rankSuggestions } from "./next";
import { addDays } from "./parse";
import { capacity, isCarried, overBy } from "./today";

export type WeekRow = {
  /** YYYY-MM-DD */
  date: string;
  isToday: boolean;
  /** Open tasks of that day, sorted by rank() then sortOrder. */
  tasks: Task[];
  /** What those tasks still need; a multi-day task adds only this day's share. */
  plannedMinutes: number;
  /** How much planned work the day can hold. */
  ceilingMinutes: number;
  /** max(0, ceiling - planned) */
  freeMinutes: number;
  /** max(0, planned - ceiling) */
  overByMinutes: number;
  over: boolean;
  /** planned / ceiling clamped to 0..1; 0 when ceiling is 0. */
  ratio: number;
  /** Settings not loaded, or no waking hours: show no ceiling yet. */
  provisional: boolean;
};

function byRankThenOrder(a: Task, b: Task): number {
  return rank(a) - rank(b) || a.sortOrder - b.sortOrder;
}

/** Seven rows from `startISO`, today unless given. A today row agrees with the Today screen's capacity(). */
export function weekRows(
  tasks: Task[],
  todayISO: string,
  now: Date,
  settings: TrackingSettings | null,
  data: DayData = {},
  startISO: string = todayISO,
): WeekRow[] {
  const provisional = !settings || settings.wakingEndHour <= settings.wakingStartHour;
  const spent = minutesByTask(data.entries ?? [], now);
  const cap = capacity(tasks, todayISO, now, settings, data);

  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(startISO, i);
    const isToday = date === todayISO;
    const planned = plannedMinutes(tasks, date, todayISO, spent);
    const ceilingMinutes = isToday ? cap.roomMinutes : dayRoom(date, now, settings, data).minutes;
    return {
      date,
      isToday,
      tasks: tasksOn(tasks, date, todayISO).sort(byRankThenOrder),
      plannedMinutes: planned,
      ceilingMinutes,
      freeMinutes: isToday ? cap.freeMinutes : Math.max(0, ceilingMinutes - planned),
      overByMinutes: isToday ? overBy(cap) : Math.max(0, planned - ceilingMinutes),
      over: isToday ? cap.over : !provisional && planned > ceilingMinutes,
      ratio: ceilingMinutes > 0 ? Math.min(1, planned / ceilingMinutes) : 0,
      provisional,
    };
  });
}

/** Open tasks dated before today, oldest first; the same order layoutToday uses. */
export function carriedTasks(tasks: Task[], todayISO: string): Task[] {
  return tasks
    .filter((t) => isCarried(t, todayISO) && t.committedOn !== todayISO)
    .sort((a, b) => (a.scheduled ?? "").localeCompare(b.scheduled ?? "") || a.sortOrder - b.sortOrder);
}

/** "14 tasks, 18h 35m planned. Tuesday is over capacity. 2 carried over." */
export function weekHeadline(rows: WeekRow[], carriedCount: number): string {
  const total = new Set(rows.flatMap((r) => r.tasks.map((t) => t.id))).size;
  const minutes = rows.reduce((sum, r) => sum + r.plannedMinutes, 0);
  if (total === 0 && carriedCount <= 0) return "Nothing planned in the next 7 days.";

  const parts: string[] = [];
  if (total > 0) parts.push(`${total} ${total === 1 ? "task" : "tasks"}, ${fmtHours(minutes)} planned.`);

  const overRows = rows.filter((r) => r.over);
  const name = (r: WeekRow) => (r.isToday ? "Today" : fmtWeekday(r.date));
  if (overRows.length === 1) parts.push(`${name(overRows[0])} is over capacity.`);
  else if (overRows.length === 2) parts.push(`${name(overRows[0])} and ${name(overRows[1])} are over capacity.`);
  else if (overRows.length >= 3) parts.push(`${overRows.length} days are over capacity.`);

  if (carriedCount > 0) parts.push(`${carriedCount} carried over.`);
  return parts.join(" ");
}

/** A carried or undated task that fits an empty day's free time, for the "Plan it for Wednesday" chip. */
export function planItFor(
  tasks: Task[],
  row: WeekRow,
  todayISO: string,
  now: Date,
  runningTaskId: string | null,
  exclude?: ReadonlySet<string>,
): Task | null {
  if (row.tasks.length !== 0 || row.freeMinutes <= 0) return null;
  const fits = (t: Task) => t.minutes > 0 && t.minutes <= row.freeMinutes && !exclude?.has(t.id);

  const carried = rankSuggestions(tasks, now, runningTaskId)
    .map((s) => s.task)
    .filter((t) => t.scheduled !== null && t.scheduled < todayISO);
  const first = carried.find(fits);
  if (first) return first;

  const byId = new Map(tasks.map((t) => [t.id, t]));
  return (
    tasks
      .filter(
        (t) =>
          t.status === "open" && t.scheduled === null && !isHiddenUntil(t, row.date) && !isBlocked(t, byId),
      )
      .sort(byRankThenOrder)
      .find(fits) ?? null
  );
}
