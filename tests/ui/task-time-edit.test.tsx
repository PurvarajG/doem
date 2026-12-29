import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import ErrorToast from "@/components/ErrorToast";
import TaskTime from "@/components/TaskTime";
import type { TimeEntry } from "@/lib/types";
import { emptyWorkspace, makeTask, renderWorkspace } from "./harness";

afterEach(() => vi.unstubAllGlobals());

const task = makeTask();
const entry = (n: number): TimeEntry => ({
  id: `cccccccc-cccc-4ccc-8ccc-cccccccccc0${n}`,
  taskId: task.id,
  categoryId: "00000000-0000-0000-0000-000000000002",
  startedAt: `2026-03-0${n}T12:00:00.000Z`,
  endedAt: `2026-03-0${n}T12:30:00.000Z`,
  minutes: 30,
  createdAt: `2026-03-0${n}T12:00:00.000Z`,
  updatedAt: `2026-03-0${n}T12:30:00.000Z`,
});

async function setup() {
  const view = renderWorkspace(
    <>
      <TaskTime task={task} />
      <ErrorToast />
    </>,
    emptyWorkspace({ tasks: [task], timeEntries: [entry(1), entry(2), entry(3)] }),
  );
  await screen.findAllByRole("button", { name: "Delete time entry" });
  return view;
}
const deletes = (mock: Awaited<ReturnType<typeof setup>>["mock"]) => mock.calls.filter((c) => c.method === "DELETE");

test("refused minutes say why and show the stored minutes again", async () => {
  const { mock } = await setup();
  mock.failNext(`/api/time-entries/${entry(3).id}`, 400, "Something is already tracked then.");
  const [field] = screen.getAllByRole("spinbutton");
  await userEvent.clear(field);
  await userEvent.type(field, "600");
  await userEvent.tab();
  expect(await screen.findByText("Something is already tracked then.")).toBeInTheDocument();
  await waitFor(() => expect(field).toHaveValue(30));
});

test("the second click of a double-click deletes nothing", async () => {
  const { mock } = await setup();
  await act(async () => {
    fireEvent.click(screen.getAllByRole("button", { name: "Delete time entry" })[0], { detail: 1 });
  });
  await act(async () => {
    fireEvent.click(screen.getAllByRole("button", { name: "Delete time entry" })[0], { detail: 2 });
  });
  expect(deletes(mock)).toHaveLength(1);
});

test("Delete still works from the keyboard", async () => {
  const { mock } = await setup();
  screen.getAllByRole("button", { name: "Delete time entry" })[0].focus();
  await userEvent.keyboard("{Enter}");
  await waitFor(() => expect(deletes(mock)).toHaveLength(1));
});
