import assert from "node:assert/strict";
import test from "node:test";
import { projectSummary } from "../lib/summary";
import type { Task, TimeEntry } from "../lib/types";

process.env.TZ = "America/Los_Angeles";

const task: Task = {
  id: "t1",
  title: "t",
  projectId: "p1",
  tags: [],
  scheduled: "2026-03-11",
  minutes: 30,
  priority: 0,
  status: "open",
  isComplex: false,
  sortOrder: 0,
  boardOrder: 0,
  createdAt: "2026-03-01T00:00:00.000Z",
  subtasks: [],
};

function entry(id: string, startedAt: string, minutes: number): TimeEntry {
  return {
    id,
    taskId: task.id,
    categoryId: "00000000-0000-0000-0000-000000000002",
    startedAt,
    endedAt: startedAt,
    minutes,
    createdAt: startedAt,
    updatedAt: startedAt,
  };
}

test("the last 7 days go by the local day an entry started", () => {
  const week = (entries: TimeEntry[]) =>
    projectSummary("p1", [task], [], entries, "2026-03-11").recordedWeekMinutes;

  // Wednesday 4 March, 18:00 in Los Angeles: a day before the week starts.
  assert.equal(week([entry("a", "2026-03-05T02:00:00.000Z", 30)]), 0);
  // Thursday 5 March, 10:00 there.
  assert.equal(week([entry("b", "2026-03-05T18:00:00.000Z", 45)]), 45);
});
