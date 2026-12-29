"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTasks } from "@/lib/store-context";
import { useKeptTexts } from "@/lib/keptText";
import { fmt, fmtDate, PRIORITY_NAME } from "@/lib/format";
import { closeWhenSaved, useSaveGate, type SaveGate } from "@/lib/useSaveGate";
import {
  DURATIONS,
  type Priority,
  type RecurrenceFreq,
  type RecurrenceFrom,
  type Task,
} from "@/lib/types";
import SidePanel from "./ui/SidePanel";
import Caption from "./ui/Caption";
import Button from "./ui/Button";
import CommitInput from "./ui/CommitInput";
import Input from "./ui/Input";
import Segmented from "./ui/Segmented";
import Toggle from "./ui/Toggle";
import TaskTime from "./TaskTime";
import { notSavedMessage, NotSaved, useSavedText } from "./DescriptionInput";
import SubtaskList from "./SubtaskList";

/** Same surface as ui/Input's "field" variant, for the elements Input cannot wrap. */
const FIELD_SURFACE =
  "w-full rounded-row bg-sunk px-3 text-body text-ink inset-ring-1 inset-ring-line-strong placeholder:text-ink-3";
const SELECT_CLASS = `${FIELD_SURFACE} h-10`;
const TEXTAREA_CLASS = `${FIELD_SURFACE} py-2.5 resize-y`;

function Row({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Caption as="label" htmlFor={htmlFor}>
        {label}
      </Caption>
      {children}
    </div>
  );
}

/** How long typing has to stop before the text is saved. */
const PAUSE_MS = 500;

/**
 * Text that saves after a pause in typing, and at once on blur (and Enter when
 * single-line). Local text is authoritative while focused, so a slow network
 * never fights the cursor, and it stays put when a save fails: the rollback
 * changes `value`, never what was typed.
 */
function SavingText({
  id,
  field: name,
  label,
  value,
  onSave,
  gate,
  multiline = false,
  placeholder,
}: {
  id: string;
  /** Names the task and the place, so a refused text comes back here and nowhere else. */
  field: string;
  label: string;
  value: string;
  /** Resolves false when the save failed. */
  onSave: (next: string) => Promise<boolean>;
  gate: SaveGate;
  multiline?: boolean;
  placeholder?: string;
}) {
  const field = useSavedText(name, value, onSave, gate);
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(pause.current), []);

  const shared = {
    id,
    value: field.draft,
    placeholder,
    onFocus: field.focus,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const next = e.target.value;
      field.setDraft(next);
      clearTimeout(pause.current);
      if (field.unsaved(next)) pause.current = setTimeout(() => field.commit(next), PAUSE_MS);
    },
    onBlur: () => {
      clearTimeout(pause.current);
      field.blur();
    },
  };

  return (
    <Row label={label} htmlFor={id}>
      {multiline ? (
        <textarea
          {...shared}
          rows={4}
          aria-invalid={field.failed || undefined}
          className={`${TEXTAREA_CLASS} aria-[invalid=true]:inset-ring-hi`}
        />
      ) : (
        <Input
          {...shared}
          invalid={field.failed}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
      )}
      {field.failed && (
        <NotSaved
          message={notSavedMessage(null, field.overtaken)}
          onRetry={() => {
            clearTimeout(pause.current);
            field.retry(field.draft);
          }}
          onDiscard={() => {
            clearTimeout(pause.current);
            field.discard();
          }}
        />
      )}
    </Row>
  );
}

function BlockedBy({ task }: { task: Task }) {
  const { tasks, linkBlocker, unlinkBlocker } = useTasks();
  const [query, setQuery] = useState("");

  const current = task.blockedBy ?? [];
  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!q) return [];
    return tasks
      .filter(
        (t) =>
          t.status === "open" &&
          !t.deletedAt &&
          t.id !== task.id &&
          !current.includes(t.id) &&
          t.title.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [tasks, task.id, current, q]);

  return (
    <div className="space-y-2">
      <Row label="Blocked by" htmlFor="task-blocked-by">
        <Input
          id="task-blocked-by"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search tasks"
        />
      </Row>
      {results.length > 0 && (
        <ul className="space-y-1" aria-label="Matching tasks">
          {results.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => {
                  linkBlocker(task.id, t.id);
                  setQuery("");
                }}
                className="w-full rounded-tab px-3 py-2 text-left text-secondary text-ink hover:bg-sunk"
              >
                {t.title}
              </button>
            </li>
          ))}
        </ul>
      )}
      {current.length > 0 && (
        <ul className="space-y-1" aria-label="Current blockers">
          {current.map((id) => {
            const blocker = tasks.find((t) => t.id === id);
            const name = blocker?.title ?? "Unknown task";
            return (
              <li
                key={id}
                className="flex items-center justify-between gap-2 rounded-tab bg-sunk px-3 py-1.5 text-secondary text-ink"
              >
                <span className="min-w-0 truncate">{name}</span>
                <button
                  type="button"
                  aria-label={`Remove blocker ${name}`}
                  onClick={() => unlinkBlocker(task.id, id)}
                  className="grid size-6 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-surface hover:text-ink"
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function PanelBody({
  task,
  gate,
  ref,
}: {
  task: Task;
  gate: SaveGate;
  ref: React.Ref<HTMLDivElement>;
}) {
  const { projects, stagesFor, patchTask } = useTasks();
  const stages = task.projectId ? stagesFor(task.projectId) : [];

  const moreSet = Boolean(
    task.recurrence ||
      task.tags.length > 0 ||
      task.isComplex ||
      task.startOn ||
      task.expiresOn ||
      (task.blockedBy?.length ?? 0) > 0,
  );
  // Refused tags are shown too, though the task has none.
  const tagsKept = useKeptTexts().has(`task:${task.id}:tags`);
  const [moreOpen, setMoreOpen] = useState(moreSet || tagsKept);
  const more = useRef<HTMLDivElement>(null);

  // Folding removes the fields, so it waits for them to save.
  function toggleMore() {
    if (!moreOpen) return setMoreOpen(true);
    closeWhenSaved(gate, more.current, () => setMoreOpen(false));
  }

  return (
    <div ref={ref} className="space-y-5">
      <SavingText
        gate={gate}
        id="task-title"
        field={`task:${task.id}:title`}
        label="Title"
        value={task.title}
        onSave={async (title) => !title.trim() || patchTask(task.id, { title: title.trim() })}
      />

      <TaskTime task={task} gate={gate} />

      <div className="grid grid-cols-2 gap-4">
        <Row label="Date" htmlFor="task-date">
          <CommitInput
            id="task-date"
            type="date"
            value={task.scheduled ?? ""}
            onCommit={(next) => patchTask(task.id, { scheduled: next || null })}
          />
        </Row>

        {task.isComplex ? (
          <Row label="Finish" htmlFor="task-finish">
            <CommitInput
              id="task-finish"
              type="date"
              min={task.scheduled ?? undefined}
              value={task.finishDate ?? task.scheduled ?? ""}
              onCommit={(next) => next && patchTask(task.id, { finishDate: next })}
            />
          </Row>
        ) : (
          <Row label="Time" htmlFor="task-time">
            <CommitInput
              id="task-time"
              type="time"
              value={task.dueTime ?? ""}
              onCommit={(next) => patchTask(task.id, { dueTime: next })}
            />
          </Row>
        )}
      </div>

      <Row label="Estimate" htmlFor="task-estimate">
        <div className="flex items-center gap-3">
          <CommitInput
            // Another task must not inherit a number still being typed.
            key={task.id}
            id="task-estimate"
            type="number"
            min={1}
            step={5}
            value={String(task.minutes)}
            onCommit={(next) => patchTask(task.id, { minutes: Number(next) })}
            wrapperClassName="w-28"
          />
          <span className="font-mono text-meta text-ink-3">
            {task.noEstimate ? `Not set. Planned as ${fmt(task.minutes)}.` : fmt(task.minutes)}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {DURATIONS.map((d) => {
            const current = !task.noEstimate && task.minutes === d;
            return (
              <Button
                key={d}
                variant="chip"
                size="sm"
                aria-pressed={current}
                onClick={() => patchTask(task.id, { minutes: d })}
              >
                {fmt(d)}
              </Button>
            );
          })}
        </div>
      </Row>

      <Row label="Priority">
        <Segmented
          ariaLabel="Priority"
          size="sm"
          value={String(task.priority)}
          onChange={(v) => patchTask(task.id, { priority: Number(v) as Priority })}
          options={PRIORITY_NAME.map((name, i) => ({ value: String(i), label: name }))}
        />
      </Row>

      <div className="grid grid-cols-2 gap-4">
        <Row label="Project" htmlFor="task-project">
          <select
            id="task-project"
            value={task.projectId ?? ""}
            onChange={(e) => patchTask(task.id, { projectId: e.target.value })}
            className={SELECT_CLASS}
          >
            <option value="">No project</option>
            {projects
              .filter((p) => !p.archived || p.id === task.projectId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </Row>

        {task.projectId && (
          <Row label="Column" htmlFor="task-stage">
            <select
              id="task-stage"
              value={task.stageId ?? ""}
              onChange={(e) => patchTask(task.id, { stageId: e.target.value })}
              className={SELECT_CLASS}
            >
              {stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Row>
        )}
      </div>

      <SavingText
        gate={gate}
        id="task-notes"
        field={`task:${task.id}:notes`}
        label="Notes"
        value={task.notes ?? ""}
        multiline
        placeholder="Anything worth remembering"
        onSave={(notes) => patchTask(task.id, { notes })}
      />

      <SubtaskList task={task} />

      <section className="border-t border-line pt-4">
        <button
          type="button"
          aria-expanded={moreOpen}
          aria-controls="task-more"
          onClick={toggleMore}
          className="flex w-full items-center justify-between rounded-tab py-1 text-secondary font-medium text-ink-2 hover:text-ink"
        >
          More
          <span aria-hidden className="text-ink-3">
            {moreOpen ? "−" : "+"}
          </span>
        </button>

        {moreOpen && (
          <div ref={more} id="task-more" className="mt-4 space-y-5">
            <Row label="Repeat" htmlFor="task-recurrence">
              <select
                id="task-recurrence"
                value={task.recurrence?.freq ?? ""}
                onChange={(e) =>
                  patchTask(task.id, {
                    recurrence: e.target.value
                      ? {
                          freq: e.target.value as RecurrenceFreq,
                          interval: task.recurrence?.interval ?? 1,
                          ...(task.recurrence?.from ? { from: task.recurrence.from } : {}),
                        }
                      : null,
                  })
                }
                className={SELECT_CLASS}
              >
                <option value="">Never</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </Row>

            {task.recurrence && (
              <Row label="Repeat from">
                <Segmented<RecurrenceFrom>
                  ariaLabel="Repeat from"
                  size="sm"
                  value={task.recurrence.from ?? "schedule"}
                  onChange={(from) =>
                    patchTask(task.id, { recurrence: { ...task.recurrence!, from } })
                  }
                  options={[
                    { value: "schedule", label: "the schedule" },
                    { value: "done", label: "when I finish it" },
                  ]}
                />
              </Row>
            )}

            <SavingText
              gate={gate}
              id="task-tags"
              field={`task:${task.id}:tags`}
              label="Tags"
              value={task.tags.join(", ")}
              placeholder="errands, deep-work"
              onSave={(raw) =>
                patchTask(task.id, {
                  tags: raw
                    .split(",")
                    .map((t) => t.trim().replace(/^@/, ""))
                    .filter(Boolean),
                })
              }
            />

            <div className="flex items-center justify-between gap-3">
              <span className="text-secondary text-ink-2">Spans multiple days</span>
              <Toggle
                label="Spans multiple days"
                on={task.isComplex}
                onChange={() => {
                  const isComplex = !task.isComplex;
                  patchTask(task.id, {
                    isComplex,
                    finishDate: isComplex ? (task.finishDate ?? task.scheduled ?? undefined) : undefined,
                  });
                }}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <Row label="Hide until" htmlFor="task-start-on">
                <CommitInput
                  id="task-start-on"
                  type="date"
                  value={task.startOn ?? ""}
                  onCommit={(next) => patchTask(task.id, { startOn: next || null })}
                />
              </Row>
              <Row label="Expires" htmlFor="task-expires-on">
                <CommitInput
                  id="task-expires-on"
                  type="date"
                  value={task.expiresOn ?? ""}
                  onCommit={(next) => patchTask(task.id, { expiresOn: next || null })}
                />
              </Row>
            </div>
            {(task.startOn || task.expiresOn) && (
              <p className="text-meta text-ink-3">
                {task.startOn ? `Hidden until ${fmtDate(task.startOn)}. ` : ""}
                {task.expiresOn ? `Expires ${fmtDate(task.expiresOn)}.` : ""}
              </p>
            )}

            <BlockedBy task={task} />
          </div>
        )}
      </section>
    </div>
  );
}

/**
 * The one editing surface. Today, Kanban, Calendar, search, and the smart
 * lists all open this same panel, so a field only has to be right once.
 */
export default function TaskPanel() {
  const { tasks, openTaskId, closeTask, completeTask, reopenTask, trashTask } = useTasks();

  const task = useMemo(() => tasks.find((t) => t.id === openTaskId) ?? null, [tasks, openTaskId]);

  // The panel does not close over text that was not saved.
  const gate = useSaveGate();
  const body = useRef<HTMLDivElement>(null);
  const openNow = useRef(openTaskId);
  useEffect(() => {
    openNow.current = openTaskId;
  }, [openTaskId]);

  const [refusals, setRefusals] = useState(0);
  useEffect(() => {
    if (refusals) body.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [refusals]);

  // SidePanel moves the focus each time this changes, so it keeps its identity.
  const close = useCallback(() => {
    const asked = openNow.current;
    closeWhenSaved(
      gate,
      body.current,
      () => {
        if (openNow.current === asked) closeTask();
      },
      () => setRefusals((n) => n + 1),
    );
  }, [gate, closeTask]);

  if (!task) return null;
  const done = task.status === "done";

  return (
    <SidePanel
      open
      onClose={close}
      title="Task"
      footer={
        <div className="flex items-center justify-between">
          <Button
            variant="primary"
            onClick={() => (done ? reopenTask(task.id) : completeTask(task.id))}
          >
            {done ? "Reopen" : "Mark done"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              trashTask(task.id);
              closeTask();
            }}
          >
            Move to trash
          </Button>
        </div>
      }
    >
      <PanelBody key={task.id} task={task} gate={gate} ref={body} />
    </SidePanel>
  );
}
