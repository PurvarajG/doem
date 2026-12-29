import { screen } from "@testing-library/react";
import { expect, test } from "vitest";
import TaskTime from "@/components/TaskTime";
import { emptyWorkspace, makeTask, renderWorkspace } from "./harness";
import type { TimeEntry } from "@/lib/types";

process.env.TZ = "America/Los_Angeles";

const task = makeTask();

const evening: TimeEntry = {
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  taskId: task.id,
  categoryId: "00000000-0000-0000-0000-000000000002",
  // Thursday 24 December, 18:00 to 18:30 in Los Angeles. Already Friday in UTC.
  startedAt: "2026-12-25T02:00:00.000Z",
  endedAt: "2026-12-25T02:30:00.000Z",
  minutes: 30,
  createdAt: "2026-12-25T02:00:00.000Z",
  updatedAt: "2026-12-25T02:30:00.000Z",
};

test("a session shows the local day it started", async () => {
  renderWorkspace(<TaskTime task={task} />, emptyWorkspace({ tasks: [task], timeEntries: [evening] }));

  expect(await screen.findByLabelText("Minutes recorded on Thu 24 Dec")).toHaveValue(30);
  expect(screen.getByLabelText("Note for the session on Thu 24 Dec")).toBeInTheDocument();
});
