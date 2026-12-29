"use client";

import { useRef } from "react";
import Dialog from "@/components/ui/Dialog";
import Button from "@/components/ui/Button";
import { useTasks } from "@/lib/store-context";
import { segmentLabel } from "./tracking/segment-label";

/**
 * A second timer isn't an error to apologise for, it's a choice. This names
 * what is already running and offers one hand-off or keeping things as they are.
 */
export default function TimerConflict() {
  const { timerConflict, dismissTimerConflict, switchTimer, tasks, runningSegment, categories, activities } =
    useTasks();
  const switchRef = useRef<HTMLButtonElement>(null);

  const runningTask = timerConflict
    ? tasks.find((t) => t.id === timerConflict.runningTaskId)
    : undefined;
  const target = timerConflict ? tasks.find((t) => t.id === timerConflict.taskId) : undefined;

  // No task id means an activity is being timed: name it, or its category.
  const activity =
    timerConflict?.runningTaskId === "" && runningSegment && !runningSegment.taskId
      ? segmentLabel(runningSegment, categories, activities, tasks)
      : undefined;
  const other = timerConflict?.runningTaskId === "" ? "Another activity" : "another task";
  const name = runningTask?.title ?? activity;
  const running = name ? `"${name}"` : other;
  const next = target ? `"${target.title}"` : "this one";

  return (
    <Dialog
      open={Boolean(timerConflict)}
      onClose={dismissTimerConflict}
      role="alertdialog"
      title="A timer is already running"
      description={`${running} is running. Switch to ${next}?`}
      initialFocusRef={switchRef}
      actions={
        <>
          <Button variant="ghost" onClick={dismissTimerConflict}>
            Keep current
          </Button>
          <Button
            ref={switchRef}
            variant="primary"
            onClick={() => timerConflict && switchTimer(timerConflict.taskId)}
          >
            Switch
          </Button>
        </>
      }
    />
  );
}
