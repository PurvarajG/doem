import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import WeekGrid from "@/components/calendar/WeekGrid";
import TaskTime from "@/components/TaskTime";
import TimerConflict from "@/components/TimerConflict";
import { weekGrid } from "@/lib/calendar";
import { useTasks } from "@/lib/store-context";
import { emptyWorkspace, makeCategory, makeTask, renderWorkspace } from "./harness";

const TODAY = "2026-03-10";
const stamp = "2026-03-01T09:00:00.000Z";

describe("switching from an activity", () => {
  test("the dialog names the activity and Switch leaves the task running", async () => {
    const task = makeTask({ title: "Write the plan" });
    const category = makeCategory({ name: "Reading" });
    const activity = {
      id: "a1111111-1111-4111-8111-111111111111",
      categoryId: category.id,
      startedAt: stamp,
      source: "timer" as const,
      createdAt: stamp,
      updatedAt: stamp,
    };
    const started = { id: "b1111111-1111-4111-8111-111111111111", taskId: task.id, categoryId: category.id, startedAt: stamp, createdAt: stamp, updatedAt: stamp };
    function Probe() {
      const { runningSegment, running } = useTasks();
      return <output>{`${running?.id ?? "-"} ${runningSegment?.id ?? "-"}`}</output>;
    }
    const workspace = emptyWorkspace({ tasks: [task], categories: [category], runningSegment: activity });
    const { mock } = renderWorkspace(
      <>
        <TaskTime task={task} />
        <TimerConflict />
        <Probe />
      </>,
      workspace,
    );

    mock.failNext("/api/time-entries", 409, "Another activity is already being timed", { runningTaskId: "" });
    await userEvent.click(await screen.findByRole("button", { name: "Start timer" }));
    const dialog = await screen.findByRole("alertdialog", { name: "A timer is already running" });
    await waitFor(() => expect(dialog).toHaveTextContent('"Reading" is running. Switch to "Write the plan"?'));

    workspace.runningSegment = { ...started, source: "timer" };
    mock.respondNext("/api/time-entries", { stopped: null, started }, "POST");
    await act(() => userEvent.click(screen.getByRole("button", { name: "Switch" })));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(`${started.id} ${started.id}`));
  });
});

describe("week calendar", () => {
  const planned = makeTask({ scheduled: TODAY, dueTime: "09:00", minutes: 60, title: "Ship the board" });
  const meeting = (id: string, from: number, to: number) => ({
    id,
    title: "Standup",
    start: new Date(2026, 2, 10, from).toISOString(),
    end: new Date(2026, 2, 10, to).toISOString(),
    allDay: false,
  });

  test("a meeting and a task at the same time sit side by side", async () => {
    renderWorkspace(
      <WeekGrid
        days={weekGrid(TODAY)}
        todayISO={TODAY}
        tasksByDate={new Map([[TODAY, [planned]]])}
        externalByDate={new Map([[TODAY, [meeting("m", 9, 10), meeting("m", 15, 16)]]])}
        onSelectDay={() => {}}
        onAnnounce={() => {}}
      />,
      emptyWorkspace({ tasks: [planned] }),
    );
    const block = await screen.findByRole("button", { name: /^Ship the board, planned .+ to / });
    const [first, later] = [...document.querySelectorAll<HTMLElement>("[data-external-event]")];
    expect(block.style.width).not.toBe(later.style.width);
    expect(first.style.width).toBe(block.style.width);
    expect(first.style.left).not.toBe(block.style.left);
    expect(first.title).toMatch(/^Standup, .+ \(Apple Calendar\)$/);
  });
});

describe("a restored task", () => {
  test("its loaded time loses the trashed mark", async () => {
    const task = makeTask();
    const entry = { id: "c1111111-1111-4111-8111-111111111111", taskId: task.id, categoryId: "c", startedAt: stamp, endedAt: "2026-03-01T10:00:00.000Z", minutes: 60, createdAt: stamp, updatedAt: stamp };
    function Driver() {
      const { trashTask, restoreTask, undo, timeEntries } = useTasks();
      return (
        <>
          <button onClick={() => void trashTask(task.id)}>trash</button>
          <button onClick={() => void undo()}>undo</button>
          <button onClick={() => void restoreTask(task.id)}>restore</button>
          <output>{timeEntries.map((e) => e.trashedTask?.title ?? "none").join()}</output>
        </>
      );
    }
    const { mock } = renderWorkspace(<Driver />, emptyWorkspace({ tasks: [task], timeEntries: [entry] }));
    const shown = (text: string) => waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(text));
    await shown("none");
    for (const back of ["undo", "restore"]) {
      await userEvent.click(screen.getByRole("button", { name: "trash" }));
      await shown(task.title);
      mock.respondNext("/restore", task, "POST");
      await userEvent.click(screen.getByRole("button", { name: back }));
      await shown("none");
    }
  });
});
