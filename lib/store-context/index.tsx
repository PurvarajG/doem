"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  TrashedTask,
  Activity,
  Category,
  Folder,
  GeneralNote,
  Project,
  ProjectStage,
  QuickTodo,
  Segment,
  Task,
  TaskInput,
  TimeEntry,
  TrackingSettings,
} from "../types";
import { useAnnounce, type AnnounceApi } from "./use-announce";
import { useCalendarEvents, type CalendarEventsApi } from "./use-calendar-events";
import { useHold, type HoldApi } from "./use-hold";
import { useNote, type NoteApi } from "./use-note";
import { useDayReviews, type DayReviewsApi } from "./use-day-reviews";
import { useFolders, type FoldersApi } from "./use-folders";
import { useBoardTemplates, type BoardTemplatesApi } from "./use-board-templates";
import { useQuickTodos, type QuickTodosApi } from "./use-quick-todos";
import { useSegmentRange } from "./use-segment-range";
import { useSegments, type SegmentsApi } from "./use-segments";
import { useStages, type StagesApi } from "./use-stages";
import { useTasksState, type TasksApi } from "./use-tasks";
import { useTime, type TimeApi } from "./use-time";
import { useTrackingConfig, type TrackingConfigApi } from "./use-tracking-config";
import { useUndo, type UndoAction, type UndoApi, type UndoGroup } from "./use-undo";
import { request } from "./request";
import { fmt, fmtDate, fmtHours, fmtWeekday } from "@/lib/format";
import { addDays, toISODate } from "@/lib/parse";
import { useNow } from "@/lib/useNow";
import { undatedPlace } from "@/lib/undated-place";
import { weekRows } from "@/lib/week-capacity";
import type { BoardTemplate } from "@/lib/board-templates";

export { RequestFailed } from "./request";
export type { SaveState } from "./use-note";
export type { UndoAction, UndoOffer } from "./use-undo";

type WorkspaceValue = Omit<
  TasksApi,
  "completeTask" | "trashTask" | "patchTask" | "moveTask" | "reopenTask" | "addTasks" | "rescheduleTasks"
> &
  StagesApi &
  NoteApi &
  QuickTodosApi &
  TimeApi &
  SegmentsApi &
  TrackingConfigApi &
  DayReviewsApi &
  FoldersApi &
  BoardTemplatesApi &
  CalendarEventsApi &
  UndoApi &
  AnnounceApi &
  HoldApi & {
    /** All time tracked in the last two weeks, with a task or not, running timer included. */
    recentSegments: Segment[];
    restoreTask: (id: string) => Promise<void>;
    /** Offers Undo for the entries a gap fill just made. */
    offerFillUndo: (made: Segment[]) => void;
    completeTask: (id: string) => Promise<void>;
    trashTask: (id: string) => Promise<void>;
    /** False when the save failed and was rolled back. */
    patchTask: (id: string, patch: Partial<TaskInput>) => Promise<boolean>;
    moveTask: (id: string, stageId: string, index: number) => Promise<void>;
    reopenTask: (id: string) => Promise<void>;
    addTasks: (
      texts: string[],
      opts?: { defaultScheduled?: string | null; projectId?: string },
    ) => Promise<Task[]>;
    rescheduleTasks: (ids: string[], day: string | null) => Promise<Task[]>;
    /** Swaps a board's columns for a template's; false when it didn't save. */
    applyBoardTemplate: (projectId: string, template: string) => Promise<boolean>;
    ready: boolean;
    error: string | null;
    dismissError: () => void;
    /** The task open in the shared detail panel, if any. */
    openTaskId: string | null;
    openTask: (id: string) => void;
    closeTask: () => void;
  };

function ymd(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** "today", "tomorrow", otherwise "Thu 12 Nov"; null when the date is unreadable. */
function moveTarget(date: string): string | null {
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (date === ymd(today)) return "today";
  if (date === ymd(tomorrow)) return "tomorrow";
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return null;
  if (y !== today.getFullYear()) return `${fmtWeekday(date, "short")} ${fmtDate(date, ymd(today))}`;
  return fmtDate(date, ymd(today));
}

/** "Moved to tomorrow", "Moved to today", otherwise "Moved to Thu 12 Nov". */
function moveLabel(date: string): string {
  const target = moveTarget(date);
  return target ? `Moved to ${target}` : "Moved";
}

const DONE_GROUP: UndoGroup = { key: "done", label: (n) => `Marked ${n} tasks done` };

/** The task's name in quotes, so the message says which task was hit. */
function named(task: Pick<Task, "title"> | undefined): string {
  return task ? `“${task.title}”` : "task";
}

/** "Timer stopped, 25m on “Write the plan”." An activity has no task to name. */
function stoppedLine(entry: { startedAt: string; endedAt?: string; taskId?: string }, tasks: Task[]): string {
  const ms = entry.endedAt ? Date.parse(entry.endedAt) - Date.parse(entry.startedAt) : 0;
  const task = tasks.find((t) => t.id === entry.taskId);
  return `Timer stopped, ${fmt(Math.max(0, Math.round(ms / 60_000)))}${task ? ` on ${named(task)}` : ""}.`;
}

const WorkspaceContext = createContext<WorkspaceValue | null>(null);

export function TasksProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);

  const onError = useCallback((message: string) => setError(message), []);

  const stages = useStages(onError);
  const { setStages } = stages;
  const onStagesCreated = useCallback(
    (created: ProjectStage[]) => setStages((prev) => [...prev, ...created]),
    [setStages],
  );

  const tasks = useTasksState(onError, onStagesCreated);
  const note = useNote();
  const time = useTime(onError);
  const segments = useSegments(onError);
  const trackingConfig = useTrackingConfig(onError);
  const dayReviews = useDayReviews(onError);
  const folders = useFolders(onError, tasks.setProjects);
  const boardTemplates = useBoardTemplates(onError);
  const { calendarEvents } = useCalendarEvents();

  const { setTasks, getTasks } = tasks;
  const projectsRef = useRef(tasks.projects);
  // A layout effect: this is read straight from a click, which can come before passive effects run.
  useLayoutEffect(() => {
    projectsRef.current = tasks.projects;
  }, [tasks.projects]);
  const undoApi = useUndo();
  const announceApi = useAnnounce();
  const { announce } = announceApi;
  const { held, placed, hold } = useHold(tasks.tasks, time.running?.taskId ?? null);
  const { offerUndo } = undoApi;
  const {
    startTimer,
    stopTimer: rawStopTimer,
    switchTimer: rawSwitchTimer,
    refreshTime,
    setRunning,
  } = time;
  const { stopSegment: rawStopSegment, switchSegment: rawSwitchSegment, setRunningSegment, syncRunning } = segments;

  const stagesRef = useRef(stages.stages);
  useEffect(() => {
    stagesRef.current = stages.stages;
  }, [stages.stages]);

  // Today, the week and Wrap up need at most twelve days back.
  const now = useNow();
  const today = ready && now ? toISODate(now) : null;
  const { segments: recentSegments } = useSegmentRange(today && addDays(today, -13), today, {
    segments: segments.segments,
    runningSegment: segments.runningSegment,
    timeEntries: time.timeEntries,
  });

  const runningRef = useRef(time.running);
  useEffect(() => {
    runningRef.current = time.running;
  }, [time.running]);

  const runningSegmentRef = useRef(segments.runningSegment);
  useEffect(() => {
    runningSegmentRef.current = segments.runningSegment;
  }, [segments.runningSegment]);

  // Deleting an entry reads it first. The away prompt deletes one it made a
  // moment ago, through a workspace object it took before that.
  const rowsRef = useRef({ timeEntries: time.timeEntries, segments: segments.segments, recentSegments });
  useEffect(() => {
    rowsRef.current = { timeEntries: time.timeEntries, segments: segments.segments, recentSegments };
  }, [time.timeEntries, segments.segments, recentSegments]);

  // A running task timer is one database row held in two places: `running`
  // (task surfaces) and `runningSegment` (Tracking). Whichever one is stopped or
  // switched, the other has to let go too, or the sidebar counts on.
  const dropTaskSegment = useCallback(
    () => setRunningSegment((prev) => (prev?.taskId ? null : prev)),
    [setRunningSegment],
  );
  const { setSegments } = segments;
  /** Ends loaded rows that the server has just stopped, so Tracking does not count on. */
  const closeRows = useCallback(
    (which: (s: Segment) => boolean, endedAt: string) =>
      setSegments((prev) =>
        prev.some((s) => !s.endedAt && which(s))
          ? prev.map((s) => (!s.endedAt && which(s) ? { ...s, endedAt } : s))
          : prev,
      ),
    [setSegments],
  );
  const stopTimer = useCallback(async () => {
    const stopped = await rawStopTimer();
    dropTaskSegment();
    if (stopped) {
      closeRows((s) => s.id === stopped.id, stopped.endedAt!);
      announce(stoppedLine(stopped, getTasks()));
    }
    return stopped;
  }, [rawStopTimer, dropTaskSegment, closeRows, announce, getTasks]);
  // Any way a task's timer starts or switches changes what Tracking shows.
  const timedId = time.running?.id;
  const lastTimed = useRef(timedId);
  useEffect(() => {
    if (lastTimed.current === timedId) return;
    lastTimed.current = timedId;
    if (timedId) void syncRunning();
  }, [timedId, syncRunning]);
  // The dialog names the activity in the way, which may have started elsewhere.
  const activityInTheWay = time.timerConflict?.runningTaskId === "";
  useEffect(() => {
    if (activityInTheWay) void syncRunning();
  }, [activityInTheWay, syncRunning]);
  const switchTimer = useCallback(
    async (taskId: string) => {
      await rawSwitchTimer(taskId);
      dropTaskSegment();
    },
    [rawSwitchTimer, dropTaskSegment],
  );
  const stopSegment = useCallback(async () => {
    const wasTask = runningRef.current !== null;
    const stopped = await rawStopSegment();
    if (wasTask) await refreshTime();
    if (stopped) announce(stoppedLine(stopped, getTasks()));
    return stopped;
  }, [rawStopSegment, refreshTime, announce, getTasks]);
  const switchSegment = useCallback<SegmentsApi["switchSegment"]>(
    async (input) => {
      const wasTask = runningRef.current !== null;
      await rawSwitchSegment(input);
      if (wasTask || input.taskId) await refreshTime();
    },
    [rawSwitchSegment, refreshTime],
  );
  const { confirmSegmentNote } = time;
  // Order confirmations across both views of the same session.
  const noteOrder = useRef({ next: 0, confirmed: new Map<string, number>() });
  const beginNote = useCallback(() => ++noteOrder.current.next, []);
  const confirmNote = useCallback((id: string, turn: number) => {
    if ((noteOrder.current.confirmed.get(id) ?? 0) > turn) return false;
    noteOrder.current.confirmed.set(id, turn);
    return true;
  }, []);
  // The same rows are the tasks' time entries, so read those again after an edit.
  const { startSegment, addManualSegment, fillGap, patchSegment, splitSegmentAt } = segments;
  const segmentEdits = useMemo(() => {
    const thenRefresh =
      <A extends unknown[], R>(edit: (...args: A) => Promise<R>) =>
      async (...args: A) => {
        const result = await edit(...args);
        await refreshTime();
        return result;
      };
    return {
      startSegment: thenRefresh(startSegment),
      addManualSegment: thenRefresh(addManualSegment),
      fillGap: thenRefresh(fillGap),
      patchSegment: async (...args: Parameters<SegmentsApi["patchSegment"]>) => {
        const [id, patch] = args;
        const turn = beginNote();
        const ok = await patchSegment(...args);
        if (ok && patch.note !== undefined && confirmNote(id, turn)) {
          confirmSegmentNote(id, patch.note);
        }
        await refreshTime();
        return ok;
      },
      splitSegmentAt: thenRefresh(splitSegmentAt),
    };
  }, [startSegment, addManualSegment, fillGap, patchSegment, splitSegmentAt, refreshTime, confirmSegmentNote, beginNote, confirmNote]);

  // And the other way: a note saved on a time entry is that segment's note.
  const { patchTimeEntry: rawPatchTimeEntry } = time;
  const { confirmTimeNote } = segments;
  const patchTimeEntry = useCallback<TimeApi["patchTimeEntry"]>(
    async (id, patch) => {
      const turn = beginNote();
      const ok = await rawPatchTimeEntry(id, patch);
      const { note } = patch;
      if (ok && note !== undefined && confirmNote(id, turn)) {
        confirmTimeNote(id, note);
      }
      return ok;
    },
    [rawPatchTimeEntry, confirmTimeNote, beginNote, confirmNote],
  );

  const { deleteSegment: rawDeleteSegment, restoreSegment } = segments;
  const { deleteTimeEntry: rawDeleteTimeEntry } = time;
  /** Both deletes remove the same row, so both stop its clock and offer to bring it back. */
  const deleteWithUndo = useCallback(
    async (id: string, remove: (id: string) => Promise<boolean>) => {
      // `timeEntries` is read again after every change. `segments` is loaded by
      // Tracking only, so a task's row there can be old: only its source is used.
      const { timeEntries, segments: listed, recentSegments: recent } = rowsRef.current;
      const entry = timeEntries.find((e) => e.id === id);
      const old = listed.find((s) => s.id === id);
      // A time entry has no activity and no source of its own.
      const row = entry
        ? { ...entry, activityId: undefined, source: (old ?? recent.find((s) => s.id === id))?.source }
        : old;
      const deletedAt = new Date().toISOString();

      if (!(await remove(id))) return false;
      setRunningSegment((prev) => (prev?.id === id ? null : prev));
      setRunning((prev) => (prev?.id === id ? null : prev));
      await refreshTime();
      if (!row) return true;

      // One that was still running comes back finished, as of the delete.
      const deleted = { ...row, endedAt: row.endedAt ?? deletedAt };
      const ms = Date.parse(deleted.endedAt) - Date.parse(deleted.startedAt);
      const length = fmt(Math.max(1, Math.round(ms / 60_000)));
      offerUndo(
        deleted.taskId
          ? `Deleted ${length} on ${named(getTasks().find((t) => t.id === deleted.taskId) ?? entry?.trashedTask ?? old?.trashedTask)}`
          : `Deleted ${length} of tracked time`,
        async () => {
          await restoreSegment(deleted);
          await refreshTime();
        },
      );
      return true;
    },
    [setRunningSegment, setRunning, refreshTime, offerUndo, getTasks, restoreSegment],
  );
  /** One offer for everything a gap fill made, so filling in parts is undone in one go. */
  const offerFillUndo = useCallback(
    (made: Segment[]) => {
      if (made.length === 0) return;
      const ms = made.reduce((sum, s) => sum + Date.parse(s.endedAt!) - Date.parse(s.startedAt), 0);
      offerUndo(`Filled ${fmt(Math.max(1, Math.round(ms / 60_000)))}`, async () => {
        for (const s of made) await rawDeleteSegment(s.id);
        await refreshTime();
      });
    },
    [offerUndo, rawDeleteSegment, refreshTime],
  );
  const deleteSegment = useCallback(
    (id: string) => deleteWithUndo(id, rawDeleteSegment),
    [deleteWithUndo, rawDeleteSegment],
  );
  const deleteTimeEntry = useCallback(
    (id: string) => deleteWithUndo(id, rawDeleteTimeEntry),
    [deleteWithUndo, rawDeleteTimeEntry],
  );
  /** The server stops a finished or trashed task's timer. Catch up if it was this one. */
  const releaseTimer = useCallback(
    async (taskId: string) => {
      const timed =
        runningRef.current?.taskId === taskId || runningSegmentRef.current?.taskId === taskId;
      if (!timed) return;
      setRunning(null);
      dropTaskSegment();
      closeRows((s) => s.taskId === taskId, new Date().toISOString());
      await refreshTime();
    },
    [setRunning, dropTaskSegment, closeRows, refreshTime],
  );

  const {
    completeTask: rawComplete,
    reopenTask,
    trashTask: rawTrash,
    patchTask: rawPatch,
    moveTask: rawMove,
    addTasks: rawAddTasks,
    rescheduleTasks: rawReschedule,
    expireDueTasks: rawExpire,
  } = tasks;

  const { setTimeEntries: setEntryRows } = time;
  const setSegmentRows = setSegments;
  /** A trashed task leaves the task list, so its loaded time takes its name with it, as the server sends it. */
  const nameTrashed = useCallback(
    (task: Task) => {
      const trashedTask = { title: task.title, projectId: task.projectId };
      const mark = <T extends { taskId?: string }>(rows: T[]) =>
        rows.some((row) => row.taskId === task.id)
          ? rows.map((row) => (row.taskId === task.id ? { ...row, trashedTask } : row))
          : rows;
      setEntryRows(mark);
      setSegmentRows(mark);
    },
    [setEntryRows, setSegmentRows],
  );

  /** A restored task is back in the list, so its loaded time drops the trashed name. */
  const unnameTrashed = useCallback(
    (taskId: string) => {
      const clear = <T extends { taskId?: string; trashedTask?: TrashedTask }>(rows: T[]) =>
        rows.some((row) => row.taskId === taskId && row.trashedTask)
          ? rows.map((row) => (row.taskId === taskId ? { ...row, trashedTask: undefined } : row))
          : rows;
      setEntryRows(clear);
      setSegmentRows(clear);
    },
    [setEntryRows, setSegmentRows],
  );

  const trashAndRelease = useCallback(
    async (id: string) => {
      const prior = getTasks().find((t) => t.id === id);
      const ok = await rawTrash(id);
      if (!ok) return ok;
      await releaseTimer(id);
      if (prior) nameTrashed(prior);
      return ok;
    },
    [rawTrash, releaseTimer, getTasks, nameTrashed],
  );

  const expireDueTasks = useCallback(
    async (day: string) => {
      const expired = await rawExpire(day);
      for (const task of expired) {
        await releaseTimer(task.id);
        nameTrashed(task);
      }
      return expired;
    },
    [rawExpire, releaseTimer, nameTrashed],
  );

  const reopenPublic = useCallback(async (id: string) => void (await reopenTask(id)), [reopenTask]);

  const upsertTask = useCallback(
    (task: Task) =>
      setTasks((prev) =>
        prev.some((t) => t.id === task.id)
          ? prev.map((t) => (t.id === task.id ? task : t))
          : [...prev, task],
      ),
    [setTasks],
  );

  const completeTask = useCallback(
    async (id: string) => {
      const prior = getTasks().find((t) => t.id === id);
      if (prior?.status === "open") hold(prior, runningRef.current?.taskId === id);
      const { ok } = await rawComplete(id);
      if (!ok) return;
      await releaseTimer(id);
      offerUndo(`Marked ${named(prior)} done`, async () => {
        // The server removes the next occurrence if nobody has started it, and
        // reopenTask refetches the list, so the copy drops out of local state.
        await reopenTask(id);
        if (prior?.stageId) {
          const current = getTasks().find((t) => t.id === id);
          if (current && (current.stageId !== prior.stageId || current.boardOrder !== prior.boardOrder)) {
            await rawMove(id, prior.stageId, prior.boardOrder ?? 0);
          }
        }
      }, undefined, DONE_GROUP);
    },
    [rawComplete, releaseTimer, reopenTask, rawMove, offerUndo, getTasks, hold],
  );

  const trashTask = useCallback(
    async (id: string) => {
      const prior = getTasks().find((t) => t.id === id);
      const ok = await trashAndRelease(id);
      if (!ok) return;
      offerUndo(`Moved ${named(prior)} to trash`, async () => {
        try {
          const restored = await request<Task>(`/api/tasks/${id}/restore`, { method: "POST" });
          upsertTask(restored);
          unnameTrashed(id);
        } catch (error) {
          onError((error as Error).message);
        }
      });
    },
    [trashAndRelease, offerUndo, upsertTask, unnameTrashed, onError, getTasks],
  );

  const restoreTask = useCallback(
    async (id: string) => {
      try {
        const restored = await request<Task>(`/api/tasks/${id}/restore`, { method: "POST" });
        upsertTask(restored);
        unnameTrashed(id);
        offerUndo("Restored", async () => {
          await trashAndRelease(id);
        });
      } catch (error) {
        onError((error as Error).message);
      }
    },
    [upsertTask, unnameTrashed, offerUndo, trashAndRelease, onError],
  );

  const { removeStage: rawRemoveStage } = stages;
  const removeStage = useCallback(
    async (id: string, moveTo: string) => {
      // A failed removal throws out of here before anything is refetched.
      await rawRemoveStage(id, moveTo);
      // The server moved the lane's tasks (completing them in a Done lane, which
      // can spawn a recurring task's next occurrence), so take its list
      // wholesale. The removal itself succeeded, so a failed read keeps local
      // state rather than throwing.
      try {
        setTasks(await request<Task[]>("/api/tasks"));
        const timed = runningRef.current?.taskId;
        if (timed && getTasks().find((t) => t.id === timed)?.status === "done") await releaseTimer(timed);
      } catch {
        // Keep what we have; the next load catches up.
      }
    },
    [rawRemoveStage, setTasks, getTasks, releaseTimer],
  );

  const { settings } = trackingConfig;
  const { timeEntries } = time;
  /** Ends a move's message when it left that later day over. Today's page says so itself. */
  const overNote = useCallback(
    (day: string) => {
      const now = new Date();
      if (day <= ymd(now)) return "";
      const [row] = weekRows(getTasks(), ymd(now), now, settings, { entries: timeEntries, events: calendarEvents }, day);
      return row.over ? `, now over by ${fmtHours(row.overByMinutes)}` : "";
    },
    [getTasks, settings, timeEntries, calendarEvents],
  );

  const patchTask = useCallback(
    async (id: string, patch: Partial<TaskInput>) => {
      const prior = getTasks().find((t) => t.id === id);
      const ok = await rawPatch(id, patch);
      if (!ok || !prior) return ok;
      if (getTasks().find((t) => t.id === id)?.status === "done") await releaseTimer(id);
      const keys: ("scheduled" | "finishDate" | "startOn")[] = [];
      if ("scheduled" in patch && patch.scheduled !== undefined && patch.scheduled !== prior.scheduled)
        keys.push("scheduled");
      if ("finishDate" in patch && patch.finishDate !== prior.finishDate) keys.push("finishDate");
      if (patch.startOn && patch.startOn !== prior.startOn) keys.push("startOn");
      if (keys.length === 0) return true;
      // The server moves the finish along when a start passes it, so Undo sends both back.
      const finish = getTasks().find((t) => t.id === id)?.finishDate;
      if (prior.isComplex && finish !== prior.finishDate && !keys.includes("finishDate")) keys.push("finishDate");
      const target = patch.scheduled ?? patch.finishDate;
      let label = target
        ? moveLabel(target) + (patch.scheduled ? overNote(patch.scheduled) : "")
        : keys[0] === "startOn"
          ? `Hidden until ${fmtDate(patch.startOn!, ymd(new Date()))}`
          : `Moved to ${undatedPlace([prior], projectsRef.current)}`;
      // Switching multi-day on or off keeps the day, so it isn't a move.
      if (patch.isComplex !== undefined && patch.isComplex !== prior.isComplex && !keys.includes("scheduled")) {
        const day = patch.isComplex ? finish : getTasks().find((t) => t.id === id)?.scheduled;
        const when = day ? moveTarget(day) : null;
        if (when) label = patch.isComplex ? `Runs until ${when}` : `Now on ${when}`;
      }
      const back: Partial<TaskInput> = {};
      for (const k of keys) (back as Record<string, unknown>)[k] = prior[k] ?? null;
      // The new date may have ended the commitment, so the old one goes back with the old date.
      if (keys.includes("scheduled") && prior.committedOn) back.committedOn = prior.committedOn;
      if (patch.isComplex !== undefined && patch.isComplex !== prior.isComplex) {
        back.isComplex = prior.isComplex;
        // Becoming multi-day cleared the due time.
        if (patch.isComplex && prior.dueTime) back.dueTime = prior.dueTime;
      }
      // A single-day task has no finish date to send back: turning multi-day off drops it.
      if (!prior.isComplex) delete back.finishDate;
      offerUndo(label, async () => {
        await rawPatch(id, back);
      });
      return true;
    },
    [rawPatch, releaseTimer, offerUndo, getTasks, overNote],
  );

  const moveTask = useCallback(
    async (id: string, stageId: string, index: number) => {
      const prior = getTasks().find((t) => t.id === id);
      const ok = await rawMove(id, stageId, index);
      if (!ok || !prior || prior.stageId === stageId) return;
      const target = stagesRef.current.find((s) => s.id === stageId);
      const runningHere = runningRef.current?.taskId === id;
      // Feature 4.6: done/blocked lanes end the clock; active lanes offer to start it.
      if (target?.kind === "done") await releaseTimer(id);
      else if (runningHere && target?.kind === "blocked") await stopTimer();
      const action: UndoAction | undefined =
        target?.kind === "active" && !runningHere && prior.status === "open"
          ? { label: "Start timer?", run: () => startTimer(id) }
          : undefined;
      offerUndo(
        target?.name ? `Moved to ${target.name}` : "Moved",
        async () => {
          if (prior.stageId) await rawMove(id, prior.stageId, prior.boardOrder ?? 0);
        },
        action,
      );
    },
    [rawMove, offerUndo, getTasks, startTimer, stopTimer, releaseTimer],
  );

  const rescheduleTasks = useCallback(
    async (ids: string[], day: string | null) => {
      const snapshot = getTasks();
      const priorById = new Map(snapshot.map((t) => [t.id, t.scheduled ?? null]));
      const committedById = new Map(snapshot.map((t) => [t.id, t.committedOn]));
      const saved = await rawReschedule(ids, day);
      if (saved.length === 0) return saved;
      const groups = new Map<string | null, string[]>();
      for (const t of saved) {
        if (!priorById.has(t.id)) continue;
        const prior = priorById.get(t.id) ?? null;
        groups.set(prior, [...(groups.get(prior) ?? []), t.id]);
      }
      const n = saved.length;
      const noun = n === 1 ? "task" : "tasks";
      const place = day
        ? (moveTarget(day) ?? "a new day") + overNote(day)
        : undatedPlace(saved, projectsRef.current);
      offerUndo(`Moved ${n} ${noun} to ${place}`, async () => {
        for (const [prior, groupIds] of groups) {
          // The days first: moving back ends a commitment too, so it is set again after.
          for (const t of await rawReschedule(groupIds, prior)) {
            const committedOn = committedById.get(t.id);
            if (committedOn && t.committedOn !== committedOn) await rawPatch(t.id, { committedOn });
          }
        }
      });
      return saved;
    },
    [rawReschedule, rawPatch, offerUndo, getTasks, overNote],
  );

  const addTasks = useCallback(
    async (texts: string[], opts?: { defaultScheduled?: string | null; projectId?: string }) => {
      const created = await rawAddTasks(texts, opts);
      if (created.length === 0) return created;
      offerUndo(`Added ${created.length} ${created.length === 1 ? "task" : "tasks"}`, async () => {
        for (const t of created) await trashAndRelease(t.id);
      });
      return created;
    },
    [rawAddTasks, trashAndRelease, offerUndo],
  );

  const { updateProject: rawUpdateProject } = tasks;
  const { folders: folderList, deleteFolder: rawDeleteFolder, restoreFolder } = folders;
  const updateProject = useCallback<TasksApi["updateProject"]>(
    async (id, patch) => {
      const prior = projectsRef.current.find((p) => p.id === id);
      const ok = await rawUpdateProject(id, patch);
      if (!ok || !prior || patch.folderId === undefined) return ok;
      const from = prior.folderId ?? "";
      if (patch.folderId === from) return true;
      const nameOf = (folderId: string) => folderList.find((f) => f.id === folderId)?.name ?? "its folder";
      offerUndo(
        `Moved “${prior.name}” ${patch.folderId ? `to ${nameOf(patch.folderId)}` : `out of ${nameOf(from)}`}`,
        async () => {
          await rawUpdateProject(id, { folderId: from });
        },
      );
      return true;
    },
    [rawUpdateProject, folderList, offerUndo],
  );

  const deleteFolder = useCallback(
    async (id: string) => {
      const folder = folderList.find((f) => f.id === id);
      const held = projectsRef.current.filter((p) => p.folderId === id).map((p) => p.id);
      const ok = await rawDeleteFolder(id);
      if (ok && folder) offerUndo(`Deleted folder “${folder.name}”`, () => restoreFolder(folder, held));
      return ok;
    },
    [rawDeleteFolder, restoreFolder, folderList, offerUndo],
  );

  const onTaskCreated = useCallback(
    (task: Task) => {
      setTasks((prev) => [...prev, task]);
      setOpenTaskId(task.id);
    },
    [setTasks],
  );
  const quickTodos = useQuickTodos(onError, onTaskCreated);

  const { setProjects } = tasks;
  const { loadNote } = note;
  const { setQuickTodos } = quickTodos;
  const { setTimeEntries } = time;
  const { setCategories, setActivities } = segments;
  const { setSettings } = trackingConfig;
  const { setFolders } = folders;
  const { setCustomTemplates } = boardTemplates;

  useEffect(() => {
    Promise.all([
      fetch("/api/tasks").then((r) => r.json()),
      fetch("/api/projects").then((r) => r.json()),
      fetch("/api/stages").then((r) => r.json()),
      fetch("/api/note").then((r) => r.json()),
      fetch("/api/quick-todos").then((r) => r.json()),
      fetch("/api/time-entries").then((r) => r.json()),
      fetch("/api/categories").then((r) => r.json()),
      fetch("/api/activities").then((r) => r.json()),
      fetch("/api/tracking-settings").then(async (r) => {
        if (!r.ok) return null;
        const settings = await r.json();
        if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
          return null;
        }
        return settings;
      }).catch(() => null),
    ])
      .then(
        ([t, p, s, n, q, time, cats, acts, settings]: [
          Task[],
          Project[],
          ProjectStage[],
          GeneralNote,
          QuickTodo[],
          { entries: TimeEntry[]; running: TimeEntry | null },
          Category[],
          Activity[],
          TrackingSettings | null,
        ]) => {
          setTasks(t);
          setProjects(p);
          setStages(s);
          loadNote(n);
          setQuickTodos(q);
          setTimeEntries(time.entries);
          setRunning(time.running);
          setCategories(cats);
          setActivities(acts);
          setSettings(settings);
        },
      )
      .catch(() => setError("Couldn't load your workspace"))
      .finally(() => setReady(true));

    // Folders only group the sidebar, so a failure here never blocks the app.
    fetch("/api/folders")
      .then((r) => (r.ok ? r.json() : []))
      .then((f: Folder[]) => setFolders(Array.isArray(f) ? f : []))
      .catch(() => {
        // Projects still show, just ungrouped.
      });
    // Saved board templates: the built-ins still work if this fails.
    fetch("/api/board-templates")
      .then((r) => (r.ok ? r.json() : []))
      .then((t: BoardTemplate[]) => setCustomTemplates(Array.isArray(t) ? t : []))
      .catch(() => {});

    // A segment started from Tracking's Now module keeps running across pages
    // and restarts, so the sidebar card needs it from the start, not only once
    // the Tracking page has loaded. Separate from the workspace load so a
    // failure here never blocks the app.
    const now = new Date().toISOString();
    fetch(`/api/segments?from=${encodeURIComponent(now)}&to=${encodeURIComponent(now)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { running?: Segment | null } | null) => {
        if (d && typeof d === "object" && "running" in d) setRunningSegment(d.running ?? null);
      })
      .catch(() => {
        // The Tracking page or the next start/stop catches up.
      });
  }, [
    setTasks,
    setProjects,
    setStages,
    loadNote,
    setQuickTodos,
    setTimeEntries,
    setRunning,
    setCategories,
    setActivities,
    setSettings,
    setRunningSegment,
    setFolders,
    setCustomTemplates,
  ]);

  const { setStages: setAllStages } = stages;
  const applyBoardTemplate = useCallback(
    async (projectId: string, template: string) => {
      try {
        const result = await request<{ stages: ProjectStage[]; tasks: Task[] }>(
          `/api/projects/${projectId}/template`,
          { method: "POST", body: JSON.stringify({ template }) },
        );
        setAllStages((prev) => [...prev.filter((s) => s.projectId !== projectId), ...result.stages]);
        const moved = new Map(result.tasks.map((t) => [t.id, t]));
        setTasks((prev) => prev.map((t) => moved.get(t.id) ?? t));
        return true;
      } catch (error) {
        onError((error as Error).message);
        return false;
      }
    },
    [setAllStages, setTasks, onError],
  );

  const dismissError = useCallback(() => setError(null), []);
  const openTask = useCallback((id: string) => setOpenTaskId(id), []);
  const closeTask = useCallback(() => setOpenTaskId(null), []);

  const value = useMemo(
    () => ({
      ...tasks,
      reopenTask: reopenPublic,
      completeTask,
      trashTask,
      patchTask,
      moveTask,
      restoreTask,
      addTasks,
      rescheduleTasks,
      expireDueTasks,
      ...undoApi,
      ...announceApi,
      held,
      placed,
      ...stages,
      removeStage,
      ...note,
      ...quickTodos,
      ...time,
      ...segments,
      stopTimer,
      switchTimer,
      stopSegment,
      switchSegment,
      ...segmentEdits,
      patchTimeEntry,
      deleteSegment,
      deleteTimeEntry,
      offerFillUndo,
      recentSegments,
      ...trackingConfig,
      ...dayReviews,
      ...folders,
      updateProject,
      deleteFolder,
      ...boardTemplates,
      applyBoardTemplate,
      calendarEvents,
      ready,
      error,
      dismissError,
      openTaskId,
      openTask,
      closeTask,
    }),
    [
      tasks,
      reopenPublic,
      completeTask,
      trashTask,
      patchTask,
      moveTask,
      restoreTask,
      addTasks,
      rescheduleTasks,
      expireDueTasks,
      undoApi,
      announceApi,
      held,
      placed,
      stages,
      removeStage,
      note,
      quickTodos,
      time,
      segments,
      stopTimer,
      switchTimer,
      stopSegment,
      switchSegment,
      segmentEdits,
      patchTimeEntry,
      deleteSegment,
      deleteTimeEntry,
      offerFillUndo,
      recentSegments,
      trackingConfig,
      dayReviews,
      folders,
      updateProject,
      deleteFolder,
      boardTemplates,
      applyBoardTemplate,
      calendarEvents,
      ready,
      error,
      dismissError,
      openTaskId,
      openTask,
      closeTask,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

/** Named for history: every surface reads the whole workspace from here. */
export function useTasks(): WorkspaceValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useTasks must be used within TasksProvider");
  return ctx;
}

export const useWorkspace = useTasks;
