import { dayRoom, leftOn, minutesByTask, plannedMinutes, tasksOn, type DayData } from "./day-numbers";
import { fmt, fmtTime, rank } from "./format";
import { isHiddenUntil, rankSuggestions, suggest, type Suggestion } from "./next";
import { addDays, toISODate } from "./parse";
import { DAY_END_HOUR, type Task, type TrackingSettings } from "./types";

export type TodayLayout = {
  upNext: Suggestion | null;
  alternatives: Suggestion[];
  committed: Task[];
  couldAlso: Task[];
  carried: Task[];
  done: Task[];
};

/** A multi-day task whose span covers today. */
function spansToday(t: Task, todayISO: string): boolean {
  return (
    t.isComplex &&
    t.scheduled !== null &&
    t.finishDate !== undefined &&
    t.scheduled <= todayISO &&
    todayISO <= t.finishDate
  );
}

export function isPlanned(t: Task, todayISO: string): boolean {
  if (t.status !== "open" || isHiddenUntil(t, todayISO)) return false;
  return t.scheduled === todayISO || spansToday(t, todayISO);
}

export function isCarried(t: Task, todayISO: string): boolean {
  if (t.status !== "open" || isHiddenUntil(t, todayISO)) return false;
  if (t.scheduled === null || t.scheduled >= todayISO) return false;
  return !spansToday(t, todayISO);
}

function byRankThenOrder(a: Task, b: Task): number {
  return rank(a) - rank(b) || a.sortOrder - b.sortOrder;
}

export function layoutToday(
  tasks: Task[],
  todayISO: string,
  now: Date,
  runningTaskId: string | null,
  skipIds?: ReadonlySet<string>,
): TodayLayout {
  const opts = { skipIds };
  const upNext = suggest(tasks, now, runningTaskId, opts);
  const alternatives = rankSuggestions(tasks, now, runningTaskId, opts).slice(1);
  const upId = upNext?.task.id ?? null;

  const committed = tasks
    .filter((t) => t.status === "open" && t.committedOn === todayISO && t.id !== upId)
    .sort(byRankThenOrder);
  const committedIds = new Set(committed.map((t) => t.id));
  const isOther = (t: Task) => t.id !== upId && !committedIds.has(t.id) && t.committedOn !== todayISO;

  const couldAlso = tasks.filter((t) => isPlanned(t, todayISO) && isOther(t)).sort(byRankThenOrder);
  const carried = tasks
    .filter((t) => isCarried(t, todayISO) && isOther(t))
    .sort((a, b) => (a.scheduled ?? "").localeCompare(b.scheduled ?? "") || a.sortOrder - b.sortOrder);
  const done = tasks
    .filter(
      (t) => t.status === "done" && !!t.completedAt && toISODate(new Date(t.completedAt)) === todayISO,
    )
    .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));

  return { upNext, alternatives, committed, couldAlso, carried, done };
}

export type Capacity = {
  endHour: number;
  endLabel: string;
  /** How much planned work today can still hold. */
  roomMinutes: number;
  /** The planning limit when that decides the room, null when the clock does. */
  limitMinutes: number | null;
  /** How many open tasks are on today. Carried-over ones are not. */
  taskCount: number;
  /** What those tasks still need. */
  plannedMinutes: number;
  committedMinutes: number;
  freeMinutes: number;
  dayDone: boolean;
  over: boolean;
};

export function capacity(
  tasks: Task[],
  todayISO: string,
  now: Date,
  settings: (Pick<TrackingSettings, "wakingEndHour" | "planMinutes"> & { wakingStartHour?: number }) | null,
  data: DayData = {},
): Capacity {
  const endHour = settings?.wakingEndHour ?? DAY_END_HOUR;
  const endLabel = fmtTime(`${String(endHour).padStart(2, "0")}:00`);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), endHour, 0, 0, 0);
  const { minutes: roomMinutes, limitMinutes } = dayRoom(todayISO, now, settings, data);
  const dayDone = now.getTime() >= end.getTime();

  const spent = minutesByTask(data.entries ?? [], now);
  const planned = plannedMinutes(tasks, todayISO, todayISO, spent);
  const committedMinutes = tasks
    .filter((t) => t.committedOn === todayISO)
    .reduce((sum, t) => sum + leftOn(t, todayISO, todayISO, spent), 0);
  return {
    endHour,
    endLabel,
    roomMinutes,
    limitMinutes,
    taskCount: tasksOn(tasks, todayISO, todayISO).length,
    plannedMinutes: planned,
    committedMinutes,
    freeMinutes: Math.max(0, roomMinutes - planned),
    dayDone,
    over: !dayDone && planned > roomMinutes,
  };
}

const COUNT_WORDS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

function countPhrase(n: number): string {
  if (n === 1) return "One task";
  return `${n <= 10 ? COUNT_WORDS[n] : n} tasks`;
}

/** How far the planned work overshoots the room today. The Free today KPI and the headline both read this. */
export function overBy(cap: Capacity): number {
  return Math.max(0, cap.plannedMinutes - cap.roomMinutes);
}

/** Counts the tasks its free time is based on. Carried-over ones take no time today, so they stand apart. */
export function headline(cap: Capacity, carriedCount = 0): string {
  if (cap.dayDone) return "Day's done.";
  const today = todayLine(cap);
  return carriedCount > 0 ? `${today} ${carriedCount} carried over.` : today;
}

function todayLine(cap: Capacity): string {
  if (cap.taskCount === 0) return "Nothing left for today.";
  const count = countPhrase(cap.taskCount);
  if (cap.limitMinutes !== null) {
    const day = `your ${fmt(cap.limitMinutes)} day`;
    if (cap.over) return `${count} left, over ${day} by ${fmt(overBy(cap))}.`;
    return `${count} left, and ${fmt(cap.freeMinutes)} still free in ${day}.`;
  }
  if (cap.over) return `${count} left, over by ${fmt(overBy(cap))} before ${cap.endLabel}.`;
  return `${count} left, and ${fmt(cap.freeMinutes)} still free before ${cap.endLabel}.`;
}

/** The one Inbox rule: open, no day, no project, and not hidden until a later date. An undated project task is backlog, not inbox. */
export function isInbox(t: Task, todayISO: string): boolean {
  return t.status === "open" && t.scheduled === null && !t.projectId && !isHiddenUntil(t, todayISO);
}

export function inboxCount(tasks: Task[], todayISO: string): number {
  return tasks.filter((t) => isInbox(t, todayISO)).length;
}

export function weekDays(todayISO: string): string[] {
  const [y, m, d] = todayISO.split("-").map(Number);
  const sinceMonday = (new Date(y, m - 1, d).getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => addDays(todayISO, i - sinceMonday));
}

export function isPastWrap(now: Date, wrapHour: number): boolean {
  return now.getHours() >= wrapHour;
}
