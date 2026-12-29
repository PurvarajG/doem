import { fmtTime } from "./format";
import type { ExternalEvent } from "./icloud";
import { toISODate } from "./parse";
import type { Task, TimeEntry } from "./types";

export type CalendarBlock = {
  /** Stable React key, e.g. `p:${task.id}` or `t:${entry.id}:${dayISO}`. */
  key: string;
  kind: "planned" | "tracked";
  taskId: string | null;
  /** Task title; "Untitled" when the entry's task is not found. */
  title: string;
  projectId: string | null;
  /** Minutes from local midnight of the day, 0..1440. */
  startMin: number;
  /** > startMin, <= 1440. */
  endMin: number;
  /** Tracked block whose entry has no endedAt. */
  running: boolean;
  done: boolean;
};

export type PlacedBlock = CalendarBlock & { lane: number; lanes: number };

export const DEFAULT_BLOCK_MINUTES = 30;

const DAY_MIN = 1440;

function dayStartOf(dayISO: string): Date {
  const [y, m, d] = dayISO.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Planned blocks: tasks with a `dueTime`. `tasks` are already that day's tasks. */
export function plannedBlocks(dayISO: string, tasks: Task[]): CalendarBlock[] {
  const out: CalendarBlock[] = [];
  for (const task of tasks) {
    if (!task.dueTime) continue;
    const m = /^(\d{1,2}):(\d{2})$/.exec(task.dueTime);
    if (!m) continue;
    const start = Number(m[1]) * 60 + Number(m[2]);
    if (start >= DAY_MIN) continue;
    const len = task.minutes > 0 ? task.minutes : DEFAULT_BLOCK_MINUTES;
    out.push({
      key: `p:${task.id}`,
      kind: "planned",
      taskId: task.id,
      title: task.title,
      projectId: task.projectId ?? null,
      startMin: start,
      endMin: Math.min(DAY_MIN, start + len),
      running: false,
      done: task.status === "done",
    });
  }
  return out;
}

/** Tracked blocks for one local day, clipped to it. Read-only data. */
export function trackedBlocks(
  dayISO: string,
  entries: TimeEntry[],
  running: TimeEntry | null,
  tasks: Task[],
  now: Date,
): CalendarBlock[] {
  const dayStart = dayStartOf(dayISO).getTime();
  const nextDay = dayStartOf(toISODate(new Date(dayStart + 36 * 3_600_000))); // safe across DST
  const dayEnd = nextDay.getTime();
  const all = running && !entries.some((e) => e.id === running.id) ? [...entries, running] : entries;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const out: CalendarBlock[] = [];
  const seen = new Set<string>();
  for (const e of all) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    const start = new Date(e.startedAt).getTime();
    const end = e.endedAt ? new Date(e.endedAt).getTime() : now.getTime();
    if (Number.isNaN(start) || Number.isNaN(end)) continue;
    if (start >= dayEnd) continue;
    if (end <= dayStart) continue;
    const startMin = Math.min(DAY_MIN - 1, Math.max(0, Math.round((Math.max(start, dayStart) - dayStart) / 60_000)));
    let endMin = Math.min(DAY_MIN, Math.round((Math.min(end, dayEnd) - dayStart) / 60_000));
    if (endMin < startMin + 1) endMin = startMin + 1;
    const task = byId.get(e.taskId);
    const named = task ?? e.trashedTask;
    out.push({
      key: `t:${e.id}:${dayISO}`,
      kind: "tracked",
      taskId: e.taskId ?? null,
      title: named?.title ?? "Untitled",
      projectId: named?.projectId ?? null,
      startMin,
      endMin,
      running: !e.endedAt,
      done: task?.status === "done",
    });
  }
  return out;
}

/** "9:00 to 10:00" in the chosen clock, by local time. */
export function externalTime(event: ExternalEvent): string {
  const hhmm = (iso: string) => {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  const from = fmtTime(hhmm(event.start));
  return event.start === event.end ? from : `${from} to ${fmtTime(hhmm(event.end))}`;
}

/**
 * Timed meetings as blocks, placed by local clock time and clipped at midnight.
 * With `clipBefore`, one that began before that day starts at its midnight.
 */
export function meetingBlocks(
  events: ExternalEvent[],
  clipBefore?: string,
): { blocks: CalendarBlock[]; byKey: Map<string, ExternalEvent> } {
  // A UID can recur; use the complete record so reorderings retain identity.
  // Identical records are indistinguishable and need an occurrence suffix.
  const occurrences = new Map<string, number>();
  const byKey = new Map<string, ExternalEvent>();
  const localDate = (date: Date) => date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
  const blocks = events.map((event): CalendarBlock => {
    const identity = JSON.stringify([event.id, event.title, event.start, event.end, event.allDay]);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    const key = `e:${JSON.stringify([identity, occurrence])}`;
    byKey.set(key, event);
    let start = new Date(event.start);
    if (clipBefore && start < dayStartOf(clipBefore)) start = dayStartOf(clipBefore);
    const startMin = start.getHours() * 60 + start.getMinutes();
    const end = new Date(event.end);
    const endDate = localDate(end);
    const startDate = localDate(start);
    const endMin = end.getHours() * 60 + end.getMinutes();
    const length = endDate > startDate ? DAY_MIN - startMin : endDate === startDate ? endMin - startMin : 0;
    const minutes = Math.min(length > 0 ? length : DEFAULT_BLOCK_MINUTES, DAY_MIN - startMin);
    return {
      key, kind: "planned", taskId: null,
      title: event.title, projectId: null, startMin, endMin: startMin + minutes,
      running: false, done: false,
    };
  });
  return { blocks, byKey };
}

/** Overlapping blocks share a cluster; each takes the lowest free lane. */
export function layoutLanes(blocks: CalendarBlock[]): PlacedBlock[] {
  const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const placed: PlacedBlock[] = [];
  let cluster: PlacedBlock[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const p of cluster) p.lanes = laneEnds.length;
    placed.push(...cluster);
    cluster = [];
    laneEnds = [];
  };
  for (const b of sorted) {
    if (cluster.length && b.startMin >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= b.startMin);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = b.endMin;
    clusterEnd = cluster.length ? Math.max(clusterEnd, b.endMin) : b.endMin;
    cluster.push({ ...b, lane, lanes: 1 });
  }
  flush();
  return placed;
}

/** 540 -> "09:00", 1440 -> "24:00". */
export function minutesToHHMM(min: number): string {
  const m = Math.max(0, Math.round(min));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
