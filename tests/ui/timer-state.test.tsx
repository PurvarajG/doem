import { useEffect } from "react";
import { act, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TimerStrip from "@/components/TimerStrip";
import { useTasks } from "@/lib/store-context";
import type { Segment, TimeEntry } from "@/lib/types";
import { emptyWorkspace, makeProject, makeStages, makeTask, renderWorkspace, type Workspace } from "./harness";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const base = {
  id: "99999999-9999-4999-8999-999999999999",
  taskId: T,
  categoryId: "00000000-0000-0000-0000-000000000002",
  startedAt: "2026-03-01T09:00:00.000Z",
  createdAt: "2026-03-01T09:00:00.000Z",
  updatedAt: "2026-03-01T09:00:00.000Z",
};
const entry: TimeEntry = base;
const segment: Segment = { ...base, source: "timer" };
const stopped: TimeEntry = { ...entry, endedAt: "2026-03-01T09:20:00.000Z", minutes: 20 };

let api: ReturnType<typeof useTasks>;
function Probe() {
  const value = useTasks();
  useEffect(() => {
    api = value;
  });
  return <span data-testid="minutes">{value.recordedMinutes(T)}</span>;
}

/** The same running row, loaded both as a time entry and as Tracking's segment. */
async function setup(overrides: Partial<Workspace> = {}) {
  const view = renderWorkspace(
    <>
      <TimerStrip />
      <Probe />
    </>,
    emptyWorkspace({
      tasks: [makeTask({ id: T })],
      timeEntries: [entry],
      running: entry,
      runningSegment: segment,
      ...overrides,
    }),
  );
  await screen.findByText("Tracking now");
  await waitFor(() => expect(api.runningSegment?.id).toBe(segment.id));
  return view;
}

const cardGone = () => waitFor(() => expect(screen.queryByText("Tracking now")).not.toBeInTheDocument());

describe("the sidebar timer never outlives the timer", () => {
  it("clears when a task timer is stopped after Tracking has loaded", async () => {
    const { mock } = await setup();
    mock.respondNext("/api/time-entries/stop", stopped, "POST");
    await act(async () => api.stopTimer());
    await cardGone();
  });

  it("clears when the task is stopped from Tracking", async () => {
    const { mock } = await setup();
    mock.respondNext("/api/segments/stop", { ...segment, endedAt: stopped.endedAt }, "POST");
    mock.respondNext("/api/time-entries", { entries: [stopped], running: null }, "GET");
    await act(async () => api.stopSegment());
    await cardGone();
    expect(screen.getByTestId("minutes")).toHaveTextContent("20");
  });

  it("clears when the task is finished, and the time shows at once", async () => {
    const { mock } = await setup();
    mock.respondNext("/complete", { task: makeTask({ id: T, status: "done" }), next: null }, "POST");
    mock.respondNext("/api/time-entries", { entries: [stopped], running: null }, "GET");
    await act(async () => api.completeTask(T));
    await cardGone();
    expect(screen.getByTestId("minutes")).toHaveTextContent("20");
    expect(mock.calls.map((c) => c.url)).toEqual([`/api/tasks/${T}/complete`]);
  });

  it("clears when the task is trashed", async () => {
    const { mock } = await setup();
    mock.respondNext("/api/time-entries", { entries: [stopped], running: null }, "GET");
    await act(async () => api.trashTask(T));
    await cardGone();
  });

  it("clears when the task expires", async () => {
    const { mock } = await setup();
    mock.respondNext("/api/tasks/expire", [makeTask({ id: T })], "POST");
    mock.respondNext("/api/time-entries", { entries: [stopped], running: null }, "GET");
    await act(async () => void (await api.expireDueTasks("2026-03-02")));
    await cardGone();
  });

  it("clears when its column is removed into Done", async () => {
    const project = makeProject();
    const stages = makeStages(project.id);
    const timed = makeTask({ id: T, projectId: project.id, stageId: stages[1].id });
    const { mock } = await setup({ tasks: [timed], projects: [project], stages });
    mock.respondNext("/api/tasks", [{ ...timed, status: "done", stageId: stages[3].id }], "GET");
    mock.respondNext("/api/time-entries", { entries: [stopped], running: null }, "GET");
    await act(async () => api.removeStage(stages[1].id, stages[3].id));
    await cardGone();
  });
});
