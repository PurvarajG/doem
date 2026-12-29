"use client";

import { Fragment, useMemo, useRef, useState } from "react";
import DescriptionInput from "@/components/DescriptionInput";
import Button from "@/components/ui/Button";
import Card, { CardHeader } from "@/components/ui/Card";
import Icon from "@/components/ui/Icon";
import Menu from "@/components/ui/Menu";
import { fmt, fmtClock, fmtDate } from "@/lib/format";
import { useKeptTexts } from "@/lib/keptText";
import { addDays, toISODate } from "@/lib/parse";
import { useTasks } from "@/lib/store-context";
import type { Segment } from "@/lib/types";
import { closeWhenSaved, useSaveGate } from "@/lib/useSaveGate";
import CategoryDot from "../CategoryDot";
import CategoryPicker from "../CategoryPicker";
import { segmentSubject } from "../segment-label";
import TaskPicker from "../TaskPicker";

const TH = "bg-sunk px-3 py-2.5 text-left font-mono text-caption font-normal uppercase tracking-caption text-ink-3";
const TD = "border-b border-line px-3 py-3 group-last:border-b-0";

function startedLabel(iso: string, todayISO: string): string {
  const d = new Date(iso);
  const day = toISODate(d);
  const time = fmtClock(d);
  if (day === todayISO) return `Today ${time}`;
  if (day === addDays(todayISO, -1)) return `Yesterday ${time}`;
  return `${fmtDate(day, todayISO)} ${time}`;
}

function source(segment: Segment): { label: string; dot: string } {
  if (!segment.endedAt) return { label: "Running", dot: "bg-ok" };
  if (segment.source === "manual") return { label: "Manual", dot: "bg-accent" };
  if (segment.source === "backfill") return { label: "Gap fill", dot: "bg-ink-3" };
  return { label: "Timer", dot: "bg-ink-3" };
}

/** The Recent entries card (soft.html 697-708): the day's segments, every one editable. */
export default function RecordsModule({ now, dayISO, todayISO }: { now: Date; dayISO: string; todayISO: string }) {
  const { segments, categories, activities, tasks, projects, patchSegment, deleteSegment, openTask } = useTasks();
  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [newestFirst, setNewestFirst] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const gate = useSaveGate();
  const editor = useRef<HTMLDivElement>(null);
  /** For further editors with a refused description: Done on the one opened does not wait for them. */
  const others = useSaveGate();
  const kept = useKeptTexts();

  // A refused description brings its editor with it, which then counts as the one opened.
  const waiting = segments.find((s) => kept.has(`record:${s.id}`));
  if (waiting && !segments.some((s) => s.id === editingId)) setEditingId(waiting.id);

  /** Closes or moves the editor, unless its description did not save. */
  function edit(id: string | null) {
    closeWhenSaved(gate, editor.current, () => setEditingId(id));
  }

  const rows = useMemo(() => {
    // A row with an editor stays, or its text would go with it.
    const filtered =
      filterCategory === "all"
        ? segments
        : segments.filter(
            (s) => s.categoryId === filterCategory || s.id === editingId || kept.has(`record:${s.id}`),
          );
    return [...filtered].sort((a, b) =>
      newestFirst ? b.startedAt.localeCompare(a.startedAt) : a.startedAt.localeCompare(b.startedAt),
    );
  }, [segments, filterCategory, newestFirst, editingId, kept]);

  const dayLabel = dayISO === todayISO ? "Today" : fmtDate(dayISO, todayISO);

  const right = (
    <span className="flex items-center gap-2">
      {segments.length > 0 && (
        <>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            aria-label="Filter by category"
            className="h-7.5 rounded-full bg-transparent px-3 text-meta text-ink inset-ring-1 inset-ring-line-2"
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <Button size="sm" onClick={() => setNewestFirst((v) => !v)}>
            {newestFirst ? "Newest first" : "Oldest first"}
          </Button>
        </>
      )}
      <span>{dayLabel}</span>
    </span>
  );

  return (
    <Card>
      <CardHeader title="Recent entries" icon={<Icon name="clock" size={16} />} right={right} />
      <div className="px-3 pb-3">
        {segments.length === 0 ? (
          <p className="px-4 py-3 text-body text-ink-3">Nothing tracked on this day.</p>
        ) : rows.length === 0 ? (
          <p className="px-4 py-3 text-body text-ink-3">No entries in this category.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-secondary">
              <thead>
                <tr>
                  <th className={`${TH} rounded-l-tab`}>Entry</th>
                  <th className={TH}>Project</th>
                  <th className={TH}>Started</th>
                  <th className={TH}>Source</th>
                  <th className={`${TH} text-right`}>Duration</th>
                  <th className={`${TH} w-12 rounded-r-tab`}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((segment) => {
                  const subject = segmentSubject(segment, categories, activities, tasks, projects);
                  const category = categories.find((c) => c.id === segment.categoryId);
                  const src = source(segment);
                  const minutes = Math.max(
                    0,
                    Math.round(
                      (new Date(segment.endedAt ?? now.toISOString()).getTime() - new Date(segment.startedAt).getTime()) /
                        60_000,
                    ),
                  );
                  const opened = editingId === segment.id;
                  const editing = opened || kept.has(`record:${segment.id}`);
                  return (
                    <Fragment key={segment.id}>
                      <tr className="group">
                        <td className={`${TD} w-1/2 max-w-0 text-ink`}>
                          <div className="flex min-w-0 items-center gap-2">
                            {category && <CategoryDot color={category.color} label={category.name} />}
                            {subject.task ? (
                              <button
                                type="button"
                                onClick={() => openTask(subject.task!.id)}
                                title={subject.label}
                                className="min-w-0 truncate text-left hover:underline"
                              >
                                {subject.label}
                              </button>
                            ) : (
                              <span title={subject.label} className="min-w-0 truncate">
                                {subject.label}
                              </span>
                            )}
                          </div>
                          {subject.secondary && (
                            <div title={subject.secondary} className="mt-0.5 truncate pl-4 text-meta text-ink-3">
                              {subject.secondary}
                            </div>
                          )}
                        </td>
                        <td className={`${TD} text-ink`}>
                          {subject.project ? subject.project.name : null}
                        </td>
                        <td className={`${TD} whitespace-nowrap font-mono text-ink-2`}>
                          {startedLabel(segment.startedAt, todayISO)}
                        </td>
                        <td className={TD}>
                          <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-meta text-ink-2 inset-ring-1 inset-ring-line-2">
                            <i aria-hidden className={`size-1.5 rounded-full ${src.dot}`} />
                            {src.label}
                          </span>
                        </td>
                        <td className={`${TD} whitespace-nowrap text-right font-mono text-ink-2`}>{fmt(minutes)}</td>
                        <td className={`${TD} text-right`}>
                          <Menu
                            variant="icon"
                            ariaLabel="Edit entry"
                            label={<Icon name="more" size={16} />}
                            minWidth={140}
                            items={[
                              { id: "edit", label: "Edit", onSelect: () => edit(opened ? null : segment.id) },
                              {
                                id: "delete",
                                label: "Delete",
                                danger: true,
                                onSelect: () => {
                                  if (opened) setEditingId(null);
                                  deleteSegment(segment.id);
                                },
                              },
                            ]}
                          />
                        </td>
                      </tr>
                      {editing && (
                        <tr>
                          <td colSpan={6} className="border-b border-line px-3 py-3">
                            <div ref={opened ? editor : undefined} className="flex flex-wrap items-center gap-2">
                              <DescriptionInput
                                field={`record:${segment.id}`}
                                wrapperClassName="min-w-48 flex-1 basis-full"
                                value={segment.note ?? ""}
                                onSave={(note) => patchSegment(segment.id, { note })}
                                gate={opened ? gate : others}
                                placeholder="What did you do?"
                                aria-label={`What did you do, ${startedLabel(segment.startedAt, todayISO)}`}
                              />
                              <CategoryPicker
                                categories={categories}
                                value={segment.categoryId}
                                onChange={(categoryId) => patchSegment(segment.id, { categoryId })}
                              />
                              <TaskPicker
                                tasks={tasks}
                                projects={projects}
                                value={segment.taskId}
                                clearable
                                placeholder="Link a task"
                                onChange={(taskId) =>
                                  patchSegment(segment.id, { taskId, activityId: taskId ? "" : undefined })
                                }
                              />
                              {/* Elsewhere, leaving the field saves and a good save closes it. */}
                              <Button variant="chip" onClick={() => opened && edit(null)}>
                                Done
                              </Button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Card>
  );
}
