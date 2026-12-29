import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import Reminders from "@/components/Reminders";
import TaskPanel from "@/components/TaskPanel";
import { toISODate, addDays } from "@/lib/parse";
import { useTasks } from "@/lib/store-context";
import { emptyWorkspace, makeTask, renderWorkspace } from "./harness";

afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as { doem?: unknown }).doem;
});

test("the desktop shell gets the new day's reminders without any task changing", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 2, 1, 23, 58));
  const setReminders = vi.fn();
  (window as unknown as { doem: unknown }).doem = { setReminders };
  const tomorrow = makeTask({ scheduled: addDays(toISODate(new Date()), 1), dueTime: "09:00" });
  renderWorkspace(<Reminders />, emptyWorkspace({ tasks: [tomorrow] }));
  await waitFor(() => expect(setReminders).toHaveBeenCalled());
  expect(setReminders.mock.lastCall![0]).toEqual([]);

  await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
  expect(setReminders.mock.lastCall![0]).toMatchObject([{ taskId: tomorrow.id }]);
});

function Opener({ id }: { id: string }) {
  const { openTask, ready } = useTasks();
  return ready ? <button onClick={() => openTask(id)}>open</button> : null;
}

async function panel(minutes = 20) {
  const task = makeTask({ minutes });
  const { mock } = renderWorkspace(
    <>
      <Opener id={task.id} />
      <TaskPanel />
    </>,
    emptyWorkspace({ tasks: [task] }),
  );
  await userEvent.click(await screen.findByRole("button", { name: "open" }));
  const dialog = await screen.findByRole("dialog", { name: "Task" });
  const field = within(dialog).getByLabelText("Estimate");
  const saves = () => mock.calls.filter((c) => c.method === "PATCH").map((c) => c.body);
  return { field, saves, dialog };
}

describe("Estimate", () => {
  test("clearing 20 and typing 45 saves 45 once, on Enter", async () => {
    const { field, saves } = await panel();
    await userEvent.type(field, "{Backspace}{Backspace}45");
    expect(field).toHaveValue(45);
    expect(saves()).toEqual([]);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(saves()).toEqual([{ minutes: 45 }]));
  });

  test("leaving it empty or invalid brings the stored number back", async () => {
    const { field, saves } = await panel();
    for (const value of ["", "0"]) {
      fireEvent.change(field, { target: { value } });
      fireEvent.blur(field);
      expect(field).toHaveValue(20);
    }
    expect(saves()).toEqual([]);
  });

  test("Esc keeps a typed number", async () => {
    const { field, saves } = await panel();
    await userEvent.clear(field);
    await userEvent.type(field, "50{Escape}");
    await waitFor(() => expect(saves()).toEqual([{ minutes: 50 }]));
  });

  test("a chip still sets the estimate", async () => {
    const { saves, dialog } = await panel();
    await userEvent.click(within(dialog).getByRole("button", { name: "1h" }));
    await waitFor(() => expect(saves()).toEqual([{ minutes: 60 }]));
  });
});

describe("store", () => {
  function Driver({ id }: { id: string }) {
    const { trashTask, patchTask, segments, loadSegments, runUndo } = useTasks() as ReturnType<typeof useTasks> & {
      runUndo?: () => void;
    };
    void runUndo;
    return (
      <>
        <button onClick={() => void loadSegments("2026-03-01T00:00:00.000Z", "2026-03-02T00:00:00.000Z")}>load</button>
        <button onClick={() => void trashTask(id)}>trash</button>
        <button onClick={() => void patchTask(id, { scheduled: "2026-03-10" })}>move</button>
        <output>{segments.map((s) => s.trashedTask?.title ?? "none").join()}</output>
      </>
    );
  }

  test("trashing a task names its loaded entries at once", async () => {
    const task = makeTask();
    const entry = {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      taskId: task.id,
      categoryId: "00000000-0000-0000-0000-000000000002",
      startedAt: "2026-03-01T09:00:00.000Z",
      endedAt: "2026-03-01T10:00:00.000Z",
      minutes: 60,
      createdAt: "2026-03-01T09:00:00.000Z",
      updatedAt: "2026-03-01T10:00:00.000Z",
    };
    renderWorkspace(<Driver id={task.id} />, emptyWorkspace({ tasks: [task], timeEntries: [entry] }));
    await userEvent.click(screen.getByRole("button", { name: "load" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("none"));
    await userEvent.click(screen.getByRole("button", { name: "trash" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(task.title));
  });
});
