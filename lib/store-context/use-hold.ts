"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Task } from "@/lib/types";

/** How long a ticked row keeps its place, so the list does not jump under the pointer. */
const HOLD_MS = 1000;

type Hold = { task: Task; wasRunning: boolean };

export type HoldApi = {
  /** Tasks ticked a moment ago. Their rows draw as done. */
  held: ReadonlySet<string>;
  /**
   * What a list lays its rows out from: the real tasks and timer, except that a
   * held task is still as it was before the tick. Totals use the real tasks.
   */
  placed: { tasks: Task[]; runningTaskId: string | null };
};

export function useHold(
  tasks: Task[],
  runningTaskId: string | null,
): HoldApi & { hold: (task: Task, wasRunning: boolean) => void } {
  const [holds, setHolds] = useState<ReadonlyMap<string, Hold>>(new Map());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const hold = useCallback((task: Task, wasRunning: boolean) => {
    const entry: Hold = { task, wasRunning };
    setHolds((prev) => new Map(prev).set(task.id, entry));
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setHolds((prev) => {
        // Reopened and ticked again: the newer hold has its own timer.
        if (prev.get(task.id) !== entry) return prev;
        const next = new Map(prev);
        next.delete(task.id);
        return next;
      });
    }, HOLD_MS);
    timers.current.add(timer);
  }, []);

  const { held, placed } = useMemo<HoldApi>(() => {
    // Only a task that is still done is held: an undo or a failed save ends it.
    const active = new Map<string, Hold>();
    if (holds.size > 0) {
      for (const t of tasks) {
        const entry = holds.get(t.id);
        if (entry && t.status === "done") active.set(t.id, entry);
      }
    }
    if (active.size === 0) return { held: new Set(), placed: { tasks, runningTaskId } };
    const ran = [...active.values()].find((h) => h.wasRunning)?.task.id ?? null;
    return {
      held: new Set(active.keys()),
      placed: { tasks: tasks.map((t) => active.get(t.id)?.task ?? t), runningTaskId: runningTaskId ?? ran },
    };
  }, [holds, tasks, runningTaskId]);

  return { held, placed, hold };
}
