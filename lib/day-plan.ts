import type { ExternalEvent } from "./icloud";
import type { Task } from "./types";
import { busySpans } from "./day-numbers";
import { fmtTime } from "./format";

export type PlanBlock =
  | { kind: "task"; task: Task; start: string; end: string; minutes: number; fixed: boolean; current: boolean }
  | { kind: "event"; title: string; start: string; end: string; minutes: number }
  | { kind: "free"; start: string; end: string; minutes: number; fits: Task | null };

export type DayPlan = { label: string; from: string; to: string; blocks: PlanBlock[]; leftover: Task[] };

const MIN_FREE = 15;
const DEFAULT_MINUTES = 15;

export function hhmm(total: number): string {
  const t = Math.max(0, Math.min(total, 24 * 60));
  return fmtTime(`${Math.floor(t / 60)}:${t % 60}`);
}

export function parseHM(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

type Placed = {
  /** Absent for a calendar event, which has a title instead. */
  task?: Task;
  title?: string;
  start: number;
  end: number;
  minutes: number;
  fixed: boolean;
  current: boolean;
};

/**
 * Derived schedule for the rest of today: the running task first, timed tasks
 * at their dueTime, the others packed in list order, all around the calendar's
 * events. Free gaps of 15 minutes
 * or more are shown. Pure: `now` is passed in.
 */
export function dayPlan(input: {
  open: Task[];
  now: Date;
  endHour: number;
  runningTaskId: string | null;
  events?: ExternalEvent[];
  /** How long to give a task. Its estimate when left out. */
  minutesFor?: (task: Task) => number;
}): DayPlan {
  const { open, now, endHour, runningTaskId, events = [], minutesFor = (t: Task) => t.minutes } = input;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const hasSub = now.getSeconds() > 0 || now.getMilliseconds() > 0;
  const fromMin = Math.ceil((nowMin + (hasSub ? 1 : 0)) / 5) * 5;
  const toMin = endHour * 60;
  const label = now.getHours() < 12 ? "This morning" : now.getHours() < 17 ? "This afternoon" : "This evening";
  const from = hhmm(fromMin);
  const to = hhmm(toMin);

  if (nowMin >= toMin || fromMin >= toMin) {
    return { label, from, to, blocks: [], leftover: [...open] };
  }

  const eff = (t: Task) => minutesFor(t) || DEFAULT_MINUTES;
  const placed: Placed[] = [];
  const leftover: Task[] = [];
  let cursor = fromMin;

  const running = runningTaskId ? open.find((t) => t.id === runningTaskId) : undefined;
  if (running) {
    const minutes = eff(running);
    placed.push({ task: running, start: fromMin, end: fromMin + minutes, minutes, fixed: false, current: true });
    cursor = fromMin + minutes;
  }

  const minuteOf = (d: Date) => d.getHours() * 60 + d.getMinutes();
  const time = (minute: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, minute);
  const busy: Placed[] = busySpans(events, time(fromMin), time(toMin)).map((s) => {
    const start = minuteOf(s.start);
    const end = minuteOf(s.end);
    const title = s.titles.length === 1 ? s.titles[0] : `${s.titles.length} events`;
    return { title, start, end, minutes: end - start, fixed: true, current: false };
  });
  /** The first start at or after `start` with no event in the way. */
  const clearOf = (start: number, minutes: number) =>
    busy.reduce((s, e) => (s < e.end && s + minutes > e.start ? e.end : s), start);

  // Fixed blocks: events, and tasks with a dueTime in [from, to), ordered by time, shifted past overlaps.
  const timed = open
    .filter((t) => t !== running)
    .map((t) => ({ t, at: t.dueTime ? parseHM(t.dueTime) : null }))
    .filter((x): x is { t: Task; at: number } => x.at !== null && x.at >= fromMin && x.at < toMin)
    .sort((a, b) => a.at - b.at);
  const fixed: Placed[] = [];
  let prevEnd = cursor;
  for (const { t, at } of timed) {
    const minutes = eff(t);
    const start = clearOf(Math.max(at, prevEnd), minutes);
    if (start >= toMin) {
      leftover.push(t);
      continue;
    }
    fixed.push({ task: t, start, end: start + minutes, minutes, fixed: true, current: false });
    prevEnd = start + minutes;
  }
  fixed.push(...busy);
  fixed.sort((a, b) => a.start - b.start);
  const fixedSet = new Set(fixed.map((f) => f.task));

  // Pack the rest in list order.
  const rest = open.filter((t) => t !== running && !fixedSet.has(t) && !leftover.includes(t));
  let fi = 0;
  for (const t of rest) {
    const minutes = eff(t);
    let done = false;
    while (fi < fixed.length) {
      const f = fixed[fi];
      if (cursor + minutes <= f.start) {
        placed.push({ task: t, start: cursor, end: cursor + minutes, minutes, fixed: false, current: false });
        cursor += minutes;
        done = true;
        break;
      }
      // Does not fit before this fixed block: jump past it, leaving the gap free.
      placed.push(f);
      cursor = Math.max(cursor, f.end);
      fi += 1;
    }
    if (done) continue;
    if (cursor + minutes <= toMin) {
      placed.push({ task: t, start: cursor, end: cursor + minutes, minutes, fixed: false, current: false });
      cursor += minutes;
    } else {
      leftover.push(t);
    }
  }
  while (fi < fixed.length) placed.push(fixed[fi++]);

  placed.sort((a, b) => a.start - b.start);

  // Free blocks from the gaps.
  type Gap = { start: number; end: number };
  const gaps: Gap[] = [];
  let at = fromMin;
  for (const p of placed) {
    if (p.start - at >= MIN_FREE) gaps.push({ start: at, end: p.start });
    at = Math.max(at, p.end);
  }
  if (toMin - at >= MIN_FREE) gaps.push({ start: at, end: toMin });

  const movable = (after: number) => [
    ...placed.flatMap((p) => (p.task && !p.fixed && !p.current && p.start >= after ? [p.task] : [])),
    ...leftover,
  ];

  const blocks: PlanBlock[] = [];
  const gapBlock = (g: Gap): PlanBlock => {
    const minutes = g.end - g.start;
    const cands = movable(g.end).filter((t) => eff(t) <= minutes);
    return { kind: "free", start: hhmm(g.start), end: hhmm(g.end), minutes, fits: cands.length === 1 ? cands[0] : null };
  };
  let gi = 0;
  for (const p of placed) {
    while (gi < gaps.length && gaps[gi].start < p.start) blocks.push(gapBlock(gaps[gi++]));
    const span = { start: hhmm(p.start), end: hhmm(p.end), minutes: p.minutes };
    blocks.push(
      p.task
        ? { kind: "task", task: p.task, ...span, fixed: p.fixed, current: p.current }
        : { kind: "event", title: p.title ?? "", ...span },
    );
  }
  while (gi < gaps.length) blocks.push(gapBlock(gaps[gi++]));

  return { label, from, to, blocks, leftover };
}
