"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  acknowledgeFocusSession,
  extendFocusSession,
  startFocusSession,
  type FocusSession,
} from "../focus-session";
import type { TimeEntry } from "../types";
import { request, RequestFailed } from "./request";

/** `runningTaskId` is "" when what runs is an activity, not a task. */
export type TimerConflictState = { taskId: string; runningTaskId: string };

export type TimeApi = {
  timeEntries: TimeEntry[];
  setTimeEntries: React.Dispatch<React.SetStateAction<TimeEntry[]>>;
  running: TimeEntry | null;
  setRunning: React.Dispatch<React.SetStateAction<TimeEntry | null>>;
  /** Set when a start was refused because something else is already being timed. */
  timerConflict: TimerConflictState | null;
  dismissTimerConflict: () => void;
  recordedMinutes: (taskId: string) => number;
  entriesFor: (taskId: string) => TimeEntry[];
  startTimer: (taskId: string) => Promise<void>;
  /** Stops whatever is running and starts `taskId` in one server-side step. */
  switchTimer: (taskId: string) => Promise<void>;
  /** The stopped entry, or null when nothing was stopped. */
  stopTimer: () => Promise<TimeEntry | null>;
  /** Re-reads entries and the running timer, after the server changed them itself. */
  refreshTime: () => Promise<void>;
  /** False when it did not save. */
  addManualEntry: (input: {
    taskId: string;
    startedAt: string;
    minutes: number;
    note?: string;
  }) => Promise<boolean>;
  patchTimeEntry: (
    id: string,
    patch: { startedAt?: string; minutes?: number; note?: string },
  ) => Promise<boolean>;
  /** Applies a note confirmed by the segment endpoint. */
  confirmSegmentNote: (id: string, note: string) => void;
  /** False when the delete failed and was rolled back. */
  deleteTimeEntry: (id: string) => Promise<boolean>;
  /** The focus session on the running task, or null. */
  focus: FocusSession | null;
  startFocus: (task: {
    id: string;
    title: string;
    minutes: number | null | undefined;
  }) => Promise<void>;
  /** +15m from the Time's up card. */
  extendFocus: () => void;
  /** Keep going: the timer keeps running, the card shows one neutral over line. */
  keepGoing: () => void;
  /** Drops the countdown; the timer keeps running. */
  endFocus: () => void;
};

export function useTime(onError: (message: string) => void): TimeApi {
  const [timeEntries, setTimeEntriesState] = useState<TimeEntry[]>([]);
  const entriesRevision = useRef(0);
  const entriesRef = useRef<TimeEntry[]>([]);
  const setTimeEntries = useCallback<TimeApi["setTimeEntries"]>((action) => {
    entriesRevision.current++;
    const next = typeof action === "function" ? action(entriesRef.current) : action;
    entriesRef.current = next;
    setTimeEntriesState(next);
  }, []);
  const pendingNotes = useRef(new Map<string, { base: string | undefined; attempts: { value: string; state: "pending" | "saved" | "failed"; superseded?: boolean }[] }>());
  const [running, setRunningState] = useState<TimeEntry | null>(null);
  const [timerConflict, setTimerConflict] = useState<TimerConflictState | null>(null);
  const [session, setSession] = useState<FocusSession | null>(null);
  const firedRef = useRef<Set<string>>(new Set());
  const runningRef = useRef<TimeEntry | null>(null);

  /** Every change to `running` goes through here, so a session that no longer matches it is dropped in the same event. */
  const setRunning = useCallback<TimeApi["setRunning"]>((action) => {
    const next = typeof action === "function" ? action(runningRef.current) : action;
    runningRef.current = next;
    setRunningState(next);
    setSession((s) => (s && next?.taskId === s.taskId ? s : null));
  }, []);
  const focus = session && running?.taskId === session.taskId ? session : null;

  // One native nudge per run-out. The timer card works out its own phase from the clock.
  const focusTaskId = focus?.taskId;
  const focusEndsAt = focus?.endsAt;
  const focusTitle = focus?.title;
  const focusAcknowledged = focus?.acknowledged;
  useEffect(() => {
    if (!focusTaskId || !focusEndsAt || focusAcknowledged) return;
    const key = `${focusTaskId}|${focusEndsAt}`;
    if (firedRef.current.has(key)) return;
    const wait = Math.max(0, new Date(focusEndsAt).getTime() - Date.now());
    const id = setTimeout(() => {
      if (firedRef.current.has(key)) return;
      firedRef.current.add(key);
      window.doem?.attention?.({ title: "Time's up", body: focusTitle });
    }, wait);
    return () => clearTimeout(id);
  }, [focusTaskId, focusEndsAt, focusTitle, focusAcknowledged]);

  /** Stopped and manual entries only — a live timer is shown, not totalled. */
  const totals = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of timeEntries) {
      if (!entry.endedAt || !entry.minutes) continue;
      map.set(entry.taskId, (map.get(entry.taskId) ?? 0) + entry.minutes);
    }
    return map;
  }, [timeEntries]);

  const recordedMinutes = useCallback((taskId: string) => totals.get(taskId) ?? 0, [totals]);

  const entriesFor = useCallback(
    (taskId: string) =>
      timeEntries
        .filter((e) => e.taskId === taskId)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    [timeEntries],
  );

  const startTimer = useCallback(
    async (taskId: string) => {
      try {
        const entry = await request<TimeEntry>("/api/time-entries", {
          method: "POST",
          body: JSON.stringify({ taskId }),
        });
        setRunning(entry);
        setTimeEntries((prev) => [entry, ...prev]);
      } catch (error) {
        // 409 isn't a failure to report and forget — it's a decision to offer.
        if (error instanceof RequestFailed && error.status === 409 && error.runningTaskId !== undefined) {
          setTimerConflict({ taskId, runningTaskId: error.runningTaskId });
          return;
        }
        // The start failed, so a session begun for it has nothing to attach to.
        setSession((s) => (s && s.taskId === taskId ? null : s));
        onError((error as Error).message);
      }
    },
    [onError, setRunning, setTimeEntries],
  );

  const switchTimer = useCallback(
    async (taskId: string) => {
      try {
        const { stopped, started } = await request<{ stopped: TimeEntry | null; started: TimeEntry }>(
          "/api/time-entries",
          { method: "POST", body: JSON.stringify({ taskId, replaceRunning: true }) },
        );
        setRunning(started);
        setTimeEntries((prev) => [
          started,
          ...prev.map((e) => (stopped && e.id === stopped.id ? stopped : e)),
        ]);
        setTimerConflict(null);
      } catch (error) {
        onError((error as Error).message);
      }
    },
    [onError, setRunning, setTimeEntries],
  );

  const stopTimer = useCallback(async () => {
    try {
      const stopped = await request<TimeEntry | { stopped: null }>("/api/time-entries/stop", { method: "POST" });
      setRunning(null);
      if (!("id" in stopped)) return null;
      setTimeEntries((prev) => prev.map((e) => (e.id === stopped.id ? stopped : e)));
      return stopped;
    } catch (error) {
      onError((error as Error).message);
      return null;
    }
  }, [onError, setRunning, setTimeEntries]);

  const refreshTime = useCallback(async () => {
    try {
      const revision = entriesRevision.current;
      const fresh = await request<{ entries: TimeEntry[]; running: TimeEntry | null }>("/api/time-entries");
      if (revision !== entriesRevision.current) return;
      setTimeEntries(fresh.entries.map((entry) => {
        const group = pendingNotes.current.get(entry.id);
        const latest = group?.attempts.filter((attempt) => attempt.state !== "failed" && !attempt.superseded).at(-1);
        return latest ? { ...entry, note: latest.value } : entry;
      }));
      setRunning(fresh.running);
    } catch {
      // Keep what we have; the next load catches up.
    }
  }, [setRunning, setTimeEntries]);

  const addManualEntry = useCallback<TimeApi["addManualEntry"]>(
    async (input) => {
      try {
        const entry = await request<TimeEntry>("/api/time-entries", {
          method: "POST",
          body: JSON.stringify(input),
        });
        setTimeEntries((prev) => [entry, ...prev]);
        return true;
      } catch (error) {
        onError((error as Error).message);
        return false;
      }
    },
    [onError, setTimeEntries],
  );

  const patchTimeEntry = useCallback<TimeApi["patchTimeEntry"]>(
    async (id, patch) => {
      let before: TimeEntry | undefined;
      const attempt: { value: string; state: "pending" | "saved" | "failed"; superseded?: boolean } | undefined = patch.note === undefined ? undefined : { value: patch.note, state: "pending" };
      setTimeEntries((prev) => prev.map((e) => {
        if (e.id !== id) return e;
        before = e;
        if (attempt) {
          let group = pendingNotes.current.get(id);
          if (!group) {
            group = { base: e.note, attempts: [] };
            pendingNotes.current.set(id, group);
          }
          group.attempts.push(attempt);
        }
        return { ...e, ...patch };
      }));
      try {
        const saved = await request<TimeEntry>(`/api/time-entries/${id}`, {
          method: "PATCH",
          body: JSON.stringify(patch),
        });
        if (attempt) attempt.state = "saved";
        setTimeEntries((prev) => prev.map((e) => {
          if (e.id !== id) return e;
          const next = { ...e };
          if (patch.note !== undefined && e.note === patch.note) next.note = saved.note;
          const startCurrent = patch.startedAt !== undefined ? e.startedAt === patch.startedAt : e.startedAt === before?.startedAt;
          const minutesCurrent = patch.minutes !== undefined ? e.minutes === patch.minutes : e.minutes === before?.minutes;
          if (patch.startedAt !== undefined && startCurrent) next.startedAt = saved.startedAt;
          if (patch.minutes !== undefined && minutesCurrent) next.minutes = saved.minutes;
          if ((patch.startedAt !== undefined || patch.minutes !== undefined) && startCurrent && minutesCurrent) {
            next.endedAt = saved.endedAt;
          }
          return next;
        }));
        const group = pendingNotes.current.get(id);
        if (group && group.attempts.every((a) => a.state !== "pending")) pendingNotes.current.delete(id);
        return true;
      } catch (error) {
        if (attempt) attempt.state = "failed";
        const group = pendingNotes.current.get(id);
        const fallback = group?.attempts.filter((a) => a.state !== "failed" && !a.superseded).at(-1)?.value ?? group?.base;
        setTimeEntries((prev) => prev.map((e) => {
          if (e.id !== id || !before) return e;
          const next = { ...e };
          if (patch.note !== undefined && e.note === patch.note) next.note = group ? fallback : before.note;
          if (patch.startedAt !== undefined && e.startedAt === patch.startedAt) next.startedAt = before.startedAt;
          if (patch.minutes !== undefined && e.minutes === patch.minutes) next.minutes = before.minutes;
          return next;
        }));
        if (group && group.attempts.every((a) => a.state !== "pending")) pendingNotes.current.delete(id);
        onError((error as Error).message);
        return false;
      }
    },
    [onError, setTimeEntries],
  );

  const confirmSegmentNote = useCallback((id: string, note: string) => {
    const group = pendingNotes.current.get(id);
    if (group) {
      group.base = note || undefined;
      for (const attempt of group.attempts) attempt.superseded = true;
    }
    setTimeEntries((prev) => prev.map((e) => e.id === id ? { ...e, note: note || undefined } : e));
  }, [setTimeEntries]);

  const deleteTimeEntry = useCallback(
    async (id: string) => {
      let before: TimeEntry[] = [];
      setTimeEntries((prev) => {
        before = prev;
        return prev.filter((e) => e.id !== id);
      });
      try {
        await request(`/api/time-entries/${id}`, { method: "DELETE" });
        // A new list, so totals read before the row was gone are read again.
        setTimeEntries((prev) => prev.filter((e) => e.id !== id));
        return true;
      } catch (error) {
        setTimeEntries(before);
        onError((error as Error).message);
        return false;
      }
    },
    [onError, setTimeEntries],
  );

  const startFocus = useCallback<TimeApi["startFocus"]>(
    async (task) => {
      setSession(
        startFocusSession(
          task,
          recordedMinutes(task.id),
          new Date(),
        ),
      );
      if (running?.taskId === task.id) return;
      await startTimer(task.id);
    },
    [running, recordedMinutes, startTimer],
  );

  const extendFocus = useCallback(() => {
    setSession((s) => (s ? extendFocusSession(s, new Date()) : s));
  }, []);
  const keepGoing = useCallback(() => {
    setSession((s) => (s ? acknowledgeFocusSession(s) : s));
  }, []);
  const endFocus = useCallback(() => setSession(null), []);

  const dismissTimerConflict = useCallback(() => {
    setSession((s) => (s && s.taskId === timerConflict?.taskId ? null : s));
    setTimerConflict(null);
  }, [timerConflict]);

  return {
    focus,
    startFocus,
    extendFocus,
    keepGoing,
    endFocus,
    timeEntries,
    setTimeEntries,
    running,
    setRunning,
    timerConflict,
    dismissTimerConflict,
    recordedMinutes,
    entriesFor,
    startTimer,
    switchTimer,
    stopTimer,
    refreshTime,
    addManualEntry,
    patchTimeEntry,
    confirmSegmentNote,
    deleteTimeEntry,
  };
}
