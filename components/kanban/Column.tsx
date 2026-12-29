"use client";

import { useState } from "react";
import { useTasks } from "@/lib/store-context";
import type { ProjectStage, Task } from "@/lib/types";
import Icon from "@/components/ui/Icon";
import Menu from "@/components/ui/Menu";
import Card from "./Card";
import { laneCountLabel, laneGlyph, openInStage } from "./lanes";

const DONE_VISIBLE = 2;

export default function Column({
  stage,
  stages,
  tasks,
  todayISO,
  projectId,
  dragTaskId,
  dropIndex,
  cardProps,
  columnProps,
  onMove,
  laneActions,
}: {
  /** Column management from the header menu. A missing action shows disabled. */
  laneActions?: {
    moveLeft?: () => void;
    moveRight?: () => void;
    setLimit: () => void;
    remove?: () => void;
  };
  stage: ProjectStage;
  stages: ProjectStage[];
  tasks: Task[];
  todayISO: string;
  projectId: string;
  dragTaskId: string | null;
  dropIndex: number | null;
  cardProps: (taskId: string, stageId: string, index: number) => React.HTMLAttributes<HTMLElement> & {
    draggable: boolean;
  };
  columnProps: (stageId: string, count: number) => React.HTMLAttributes<HTMLElement>;
  onMove: (taskId: string, stageId: string, index: number) => void;
}) {
  const { addTask, renameStage } = useTasks();
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(stage.name);
  const [adding, setAdding] = useState(false);

  function startRename() {
    setNameDraft(stage.name);
    setRenaming(true);
  }

  function commitRename() {
    const next = nameDraft.trim();
    setRenaming(false);
    if (next && next !== stage.name) void renameStage(stage.id, next.slice(0, 80));
  }
  const [draft, setDraft] = useState("");
  const [expanded, setExpanded] = useState(false);

  const isDone = stage.kind === "done";
  const glyph = laneGlyph(stage.kind);
  const count = laneCountLabel(tasks.length, openInStage(tasks, stage.id), stage.wipLimit);
  const collapsed = isDone && !expanded && tasks.length > DONE_VISIBLE;
  const shown = collapsed ? tasks.slice(0, DONE_VISIBLE) : tasks;
  const hidden = tasks.length - DONE_VISIBLE;
  const addLabel = `Add a task to ${stage.name}`;

  return (
    <section
      {...columnProps(stage.id, tasks.length)}
      aria-label={`${stage.name}, ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}`}
      className="flex min-w-0 flex-col rounded-card bg-sunk p-2"
    >
      <h2 className="flex min-h-12 items-center gap-2 px-2 pt-2 pb-3 text-title text-ink">
        {glyph === "live" ? (
          <span aria-hidden className="mx-1 size-1.5 rounded-full bg-ok shadow-live" />
        ) : (
          <span className="text-ink-2">
            <Icon name={glyph} />
          </span>
        )}
        {renaming ? (
          <input
            autoFocus
            value={nameDraft}
            aria-label={`Rename ${stage.name}`}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setNameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                setNameDraft(stage.name);
                setRenaming(false);
              }
            }}
            onBlur={commitRename}
            className="h-8 min-w-0 flex-1 rounded-tile bg-surface px-2 text-title text-ink ring-1 ring-line"
          />
        ) : (
          <button
            type="button"
            onClick={startRename}
            title="Click to rename"
            className="min-w-0 truncate rounded-tile text-left hover:text-ink-2"
          >
            {stage.name}
          </button>
        )}
        {!renaming && (
          <span className={`font-normal ${count.over ? "text-med" : "text-ink-3"}`}>{count.text}</span>
        )}
        <span className="ml-auto flex items-center gap-1">
          {laneActions && !renaming && (
            <Menu
              variant="icon"
              label={<Icon name="more" />}
              ariaLabel={`${stage.name} column options`}
              items={[
                { id: "rename", label: "Rename", onSelect: startRename },
                {
                  id: "left",
                  label: "Move left",
                  disabled: !laneActions.moveLeft,
                  onSelect: () => laneActions.moveLeft?.(),
                },
                {
                  id: "right",
                  label: "Move right",
                  disabled: !laneActions.moveRight,
                  onSelect: () => laneActions.moveRight?.(),
                },
                {
                  id: "limit",
                  label: stage.wipLimit ? `Limit: ${stage.wipLimit} (change)` : "Set a limit",
                  onSelect: laneActions.setLimit,
                },
                {
                  id: "remove",
                  label: laneActions.remove
                    ? "Delete column"
                    : isDone
                      ? "Delete column (every board keeps a done column)"
                      : "Delete column (a board needs one open column)",
                  danger: true,
                  disabled: !laneActions.remove,
                  onSelect: () => laneActions.remove?.(),
                },
              ]}
            />
          )}
          {!isDone && (
            <button
              type="button"
              aria-label={addLabel}
              onClick={() => setAdding(true)}
              className="grid size-7 place-items-center rounded-tile text-ink-3 hover:bg-surface"
            >
              <Icon name="plus" />
            </button>
          )}
        </span>
      </h2>

      <ul className="flex flex-col gap-2">
        {shown.map((task, index) => (
          <div key={task.id} className="contents">
            {dropIndex === index && <DropLine />}
            <Card
              task={task}
              stages={stages}
              todayISO={todayISO}
              dragging={dragTaskId === task.id}
              dragProps={cardProps(task.id, stage.id, index)}
              onMoveToStage={(id) => onMove(task.id, id, 0)}
              laneKind={stage.kind}
            />
          </div>
        ))}
        {dropIndex !== null && dropIndex >= shown.length && <DropLine />}

        {tasks.length === 0 && dropIndex === null && (
          <p className="px-2 py-3 text-meta text-ink-3">Nothing here yet.</p>
        )}
      </ul>

      {isDone && tasks.length > DONE_VISIBLE && (
        <button type="button" onClick={() => setExpanded((v) => !v)} className={`${GHOST} mt-2`}>
          {expanded ? "Show less" : `Show ${hidden} more`}
        </button>
      )}

      {adding && (
        <input
          autoFocus
          value={draft}
          aria-label={addLabel}
          placeholder="What needs doing?"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            setAdding(false);
            setDraft("");
          }}
          onKeyDown={async (e) => {
            if (e.key === "Escape") (e.target as HTMLInputElement).blur();
            if (e.key !== "Enter" || !draft.trim()) return;
            const text = draft;
            setDraft("");
            await addTask(text, { projectId, stageId: stage.id, scheduled: null }).catch(() => setDraft((now) => now || text));
          }}
          className="mt-2 h-10 w-full rounded-tab bg-surface px-3 text-body ring-1 ring-line placeholder:text-ink-3"
        />
      )}

      {stage.kind === "backlog" && !adding && (
        <button type="button" onClick={() => setAdding(true)} className={`${GHOST} mt-2`}>
          <Icon name="plus" />
          Add task
        </button>
      )}
    </section>
  );
}

const GHOST =
  "flex h-10 w-full items-center justify-center gap-2 rounded-tab text-secondary text-ink-3 inset-ring-1 inset-ring-line-2";

function DropLine() {
  return <li aria-hidden className="h-0.5 rounded-full bg-accent" />;
}
