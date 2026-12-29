"use client";

import { useState } from "react";
import { useTasks } from "@/lib/store-context";
import { addDays } from "@/lib/parse";
import type { Task } from "@/lib/types";
import { BACKLOG_SHOWN, QUIET_AFTER_DAYS } from "@/lib/wrap";
import Button from "../ui/Button";
import Card, { CardHeader } from "../ui/Card";
import Icon from "../ui/Icon";
import IconButton from "../ui/IconButton";
import PostponeButton from "../ui/PostponeButton";
import TaskRow from "../TaskRow";

/**
 * Weekly reset: open tasks untouched for 14 days. Keep, Push back a week, Pick
 * a day or Move to trash. Each one counts as touching the task, so it leaves the list.
 *
 * Project tasks with no day show in no daily list, so this is where they come
 * back into view: the oldest few, picked once per visit so the list ends.
 */
export default function GoneQuiet({ tasks, todayISO }: { tasks: Task[]; todayISO: string }) {
  const { projects, patchTask, rescheduleTasks, trashTask } = useTasks();
  const inBacklog = (t: Task) => t.scheduled === null && !!t.projectId;
  const archived = new Set(projects.filter((p) => p.archived).map((p) => p.id));
  const others = tasks.filter((t) => !inBacklog(t));
  const backlog = tasks.filter((t) => inBacklog(t) && !archived.has(t.projectId!));
  const [picked] = useState(() => new Set(backlog.slice(0, BACKLOG_SHOWN).map((t) => t.id)));
  const shown = backlog.filter((t) => picked.has(t.id));
  const count = others.length + shown.length;

  // A dated task has to move to the new day: hiding it on its old one would
  // only bring it back as carried over.
  function pushBack(task: Task) {
    const day = addDays(todayISO, 7);
    if (task.scheduled === null) void patchTask(task.id, { startOn: day });
    else void rescheduleTasks([task.id], day);
  }

  function row(task: Task) {
    return (
      <TaskRow
        key={task.id}
        task={task}
        todayISO={todayISO}
        showActions
        decisionLayout
        actions={
          <>
            <Button variant="ghost" size="sm" onClick={() => void patchTask(task.id, {})}>
              Keep
            </Button>
            <Button variant="ghost" size="sm" onClick={() => pushBack(task)}>
              Push back a week
            </Button>
            <PostponeButton task={task} todayISO={todayISO} variant="pick" size="sm" />
            <IconButton
              icon="trash"
              shape="tile"
              size={14}
              label="Move to trash"
              onClick={() => void trashTask(task.id)}
            />
          </>
        }
      />
    );
  }

  return (
    <Card aria-labelledby="gone-quiet-title">
      <CardHeader
        titleId="gone-quiet-title"
        icon={<Icon name="clock" size={14} />}
        title="Gone quiet"
        count={count}
        right={`Untouched for ${QUIET_AFTER_DAYS} days`}
      />
      {count === 0 ? (
        <p className="px-4 pb-4 text-body text-ink-3">Nothing has gone quiet.</p>
      ) : (
        <div className="px-2 pb-2">
          {others.length > 0 && <ul className="task-list">{others.map(row)}</ul>}
          {shown.length > 0 && (
            <>
              <div className="flex justify-between px-3 pb-1 pt-4 text-meta text-ink-3">
                <span>In a project, with no day</span>
                <span>{`${shown.length} of ${backlog.length}`}</span>
              </div>
              <ul className="task-list">{shown.map(row)}</ul>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
