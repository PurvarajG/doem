import { describe, expect, test } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DayPanelBody } from "@/components/calendar/DayPanel";
import { emptyWorkspace, makeTask, renderWorkspace } from "./harness";

const DAY = "2026-03-10";

describe("DayPanelBody v2 form", () => {
  test("the add field sits in a composer frame with a plus icon", () => {
    renderWorkspace(<DayPanelBody iso={DAY} tasks={[]} />, emptyWorkspace());
    const input = screen.getByLabelText("Add a task on this day");
    const frame = input.closest(".composer-frame") as HTMLElement;
    expect(frame).not.toBeNull();
    expect(frame.querySelector("svg")).not.toBeNull();
    expect(input).toHaveAttribute("data-day-add-input");
  });

  test("a task's estimate renders as an icon item, not bare text", () => {
    const t = makeTask({ scheduled: DAY, title: "Standup", minutes: 30 });
    renderWorkspace(<DayPanelBody iso={DAY} tasks={[t]} />, emptyWorkspace({ tasks: [t] }));
    const item = screen.getByText("30m").closest("span") as HTMLElement;
    expect(item.querySelector("svg")).not.toBeNull();
  });

  test("Move date then a new date keeps dueTime by sending only the date", async () => {
    const t = makeTask({ scheduled: DAY, title: "Standup", dueTime: "09:30" });
    const { mock } = renderWorkspace(<DayPanelBody iso={DAY} tasks={[t]} />, emptyWorkspace({ tasks: [t] }));
    await userEvent.click(screen.getByRole("button", { name: "Move date for Standup" }));
    const field = screen.getByLabelText("New date for Standup");
    await userEvent.clear(field);
    await userEvent.type(field, "2026-03-18");
    await userEvent.click(screen.getByRole("button", { name: "Move Standup" }));
    await waitFor(() =>
      expect(mock.calls).toContainEqual({
        url: `/api/tasks/${t.id}`,
        method: "PATCH",
        body: { scheduled: "2026-03-18" },
      }),
    );
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  test("typing a date moves nothing until Move is pressed", async () => {
    const t = makeTask({ scheduled: DAY, title: "Standup" });
    const { mock } = renderWorkspace(<DayPanelBody iso={DAY} tasks={[t]} />, emptyWorkspace({ tasks: [t] }));
    await userEvent.click(screen.getByRole("button", { name: "Move date for Standup" }));
    const field = screen.getByLabelText("New date for Standup");
    expect(field).toHaveValue(DAY);
    for (const value of ["2026-03-01", "0002-03-18", "2026-03-18"]) fireEvent.change(field, { target: { value } });
    expect(mock.calls).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Move Standup" }));
    await waitFor(() =>
      expect(mock.calls).toEqual([
        { url: `/api/tasks/${t.id}`, method: "PATCH", body: { scheduled: "2026-03-18" } },
      ]),
    );
    expect(screen.queryByLabelText("New date for Standup")).toBeNull();
  });

  test("Enter moves it, Cancel does not", async () => {
    const t = makeTask({ scheduled: DAY, title: "Standup" });
    const first = renderWorkspace(<DayPanelBody iso={DAY} tasks={[t]} />, emptyWorkspace({ tasks: [t] }));
    await userEvent.click(screen.getByRole("button", { name: "Move date for Standup" }));
    fireEvent.change(screen.getByLabelText("New date for Standup"), { target: { value: "2026-03-18" } });
    expect(first.mock.calls).toEqual([]);
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(first.mock.calls).toEqual([
        { url: `/api/tasks/${t.id}`, method: "PATCH", body: { scheduled: "2026-03-18" } },
      ]),
    );
    expect(screen.queryByLabelText("New date for Standup")).toBeNull();
    first.unmount();

    const second = renderWorkspace(<DayPanelBody iso={DAY} tasks={[t]} />, emptyWorkspace({ tasks: [t] }));
    await userEvent.click(screen.getByRole("button", { name: "Move date for Standup" }));
    fireEvent.change(screen.getByLabelText("New date for Standup"), { target: { value: "2026-03-18" } });
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("New date for Standup")).toBeNull();
    expect(second.mock.calls).toEqual([]);
  });

  test("Move is off for an unfinished or unchanged date", async () => {
    const t = makeTask({ scheduled: DAY, title: "Standup" });
    const { mock } = renderWorkspace(<DayPanelBody iso={DAY} tasks={[t]} />, emptyWorkspace({ tasks: [t] }));
    await userEvent.click(screen.getByRole("button", { name: "Move date for Standup" }));
    const field = screen.getByLabelText("New date for Standup");
    const move = screen.getByRole("button", { name: "Move Standup" });
    expect(move).toHaveTextContent(/^Move$/);
    expect(move).toBeDisabled();
    for (const value of ["", "0002-03-18"]) {
      fireEvent.change(field, { target: { value } });
      expect(move).toBeDisabled();
      fireEvent.keyDown(field, { key: "Enter" });
    }
    fireEvent.change(field, { target: { value: DAY } });
    expect(move).toBeDisabled();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(field).toBeInTheDocument();
    expect(mock.calls).toEqual([]);
    fireEvent.change(field, { target: { value: "2026-03-18" } });
    expect(move).toBeEnabled();
  });

  test("Move date on another task starts from that task's own date", async () => {
    const a = makeTask({ scheduled: DAY, title: "Standup" });
    const b = makeTask({ id: "44444444-4444-4444-8444-444444444444", scheduled: "2026-03-09", title: "Review" });
    renderWorkspace(<DayPanelBody iso={DAY} tasks={[a, b]} />, emptyWorkspace({ tasks: [a, b] }));
    await userEvent.click(screen.getByRole("button", { name: "Move date for Standup" }));
    fireEvent.change(screen.getByLabelText("New date for Standup"), { target: { value: "2026-03-18" } });
    await userEvent.click(screen.getByRole("button", { name: "Move date for Review" }));
    expect(screen.getByLabelText("New date for Review")).toHaveValue("2026-03-09");
  });

  test("Cancel closes the date picker", async () => {
    const t = makeTask({ scheduled: DAY, title: "Standup" });
    renderWorkspace(<DayPanelBody iso={DAY} tasks={[t]} />, emptyWorkspace({ tasks: [t] }));
    await userEvent.click(screen.getByRole("button", { name: "Move date for Standup" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("New date for Standup")).toBeNull();
  });

  test("the Apple Calendar section is absent when empty and present with events", () => {
    const { unmount } = renderWorkspace(<DayPanelBody iso={DAY} tasks={[]} />, emptyWorkspace());
    expect(screen.queryByText("From Apple Calendar")).toBeNull();
    unmount();
    renderWorkspace(
      <DayPanelBody
        iso={DAY}
        tasks={[]}
        externalEvents={[{ id: "e1", title: "Dentist", start: "2026-03-10T14:00:00.000Z", end: "2026-03-10T15:00:00.000Z", allDay: false }]}
      />,
      emptyWorkspace(),
    );
    const section = screen.getByText("From Apple Calendar").closest("section") as HTMLElement;
    expect(within(section).queryByRole("button")).toBeNull();
  });
});
