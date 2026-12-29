import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import Today from "@/components/Today";
import { emptyWorkspace, makeTask, renderWorkspace } from "./harness";

vi.mock("@/lib/useNow", async () => {
  const React = await import("react");
  return {
    useNow: () => React.useMemo(() => new Date(), []),
  };
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Today page", () => {
  test("a task planned, committed and picked as up next appears once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-14T12:00:00"));
    const task = makeTask({
      scheduled: "2026-08-14",
      committedOn: "2026-08-14",
      title: "Ship the report",
    });
    renderWorkspace(<Today />, emptyWorkspace({ tasks: [task] }));

    await vi.waitFor(() => expect(screen.getAllByText("Ship the report").length).toBeGreaterThan(0));
    const main = screen.getByTestId("today-primary-pane");
    expect(main.textContent!.split("Ship the report").length - 1).toBe(1);
  });

  test("Planned is one number on the page, and tracked time comes off what is left", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-14T12:00:00"));
    const open = makeTask({ scheduled: "2026-08-14", minutes: 60 });
    const done = makeTask({
      id: "aaaaaaaa-1111-4111-8111-111111111111", scheduled: "2026-08-14", minutes: 45, status: "done",
      completedAt: new Date("2026-08-14T09:00:00").toISOString(),
    });
    const startedAt = new Date("2026-08-14T10:00:00").toISOString();
    const entry = {
      id: "e1", taskId: open.id, categoryId: "c", startedAt, endedAt: new Date("2026-08-14T10:20:00").toISOString(),
      minutes: 20, createdAt: startedAt, updatedAt: startedAt,
    };
    renderWorkspace(<Today />, emptyWorkspace({ tasks: [open, done], timeEntries: [entry] }));

    const left = (await screen.findByText("Left to do")).closest('[data-part="kpi"]') as HTMLElement;
    expect(left).toHaveTextContent("Left to do40mPlanned1h 45m");
    const week = screen.getByRole("heading", { name: "Tracked this week" }).closest("section, div[aria-labelledby]") as HTMLElement;
    expect(week).toHaveTextContent("Planned1h 45m");
  });

  test("the headline and the tile give one carried-over count, even when Up next is one of them", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-14T12:00:00"));
    const old = ["a", "b"].map((c) =>
      makeTask({ id: `${c}aaaaaaa-1111-4111-8111-111111111111`, title: `Old ${c}`, scheduled: "2026-08-10" }),
    );
    renderWorkspace(<Today />, emptyWorkspace({ tasks: old }));
    expect(await screen.findByText("Nothing left for today. 2 carried over.")).toBeInTheDocument();
    expect(screen.getByText("Carried over", { selector: "dt" }).closest('[data-part="kpi"]')).toHaveTextContent("2tasks");
    // Up next shows the other one.
    expect(screen.getByRole("button", { name: "1 more carried over" })).toBeInTheDocument();
  });

  test("free time leaves out what the calendar already holds", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-14T12:00:00"));
    const task = makeTask({ scheduled: "2026-08-14", minutes: 60 });
    const offsite = {
      id: "ev", title: "Offsite", allDay: false,
      start: new Date("2026-08-14T15:00:00").toISOString(), end: new Date("2026-08-14T18:00:00").toISOString(),
    };
    renderWorkspace(<Today />, emptyWorkspace({ tasks: [task], calendarEvents: [offsite] }));
    expect(await screen.findByText("One task left, and 4h still free in your 8h day.")).toBeInTheDocument();
    const free = screen.getByText("Free today").closest('[data-part="kpi"]');
    expect(free).toHaveTextContent("Free today4hDaily limit8h");
    const schedule = screen.getByText("This afternoon").closest('[data-part="card"]');
    expect(schedule).toHaveTextContent("12:00Write the plan1h13:00Open2h15:00Offsite3h18:00Open5h");
  });

  test("the Day tab shows the timeline and no Timeline range control", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-14T12:00:00"));
    renderWorkspace(<Today />);

    await userEvent.click(await screen.findByRole("radio", { name: "Day" }));

    expect(screen.getByTestId("today-timeline")).toBeInTheDocument();
    expect(screen.queryByLabelText("Timeline range")).not.toBeInTheDocument();
  });

  test("no Quick list; undated tasks show an Inbox link with the count", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-14T12:00:00"));
    const tasks = [
      makeTask({ id: "aaaaaaaa-1111-4111-8111-111111111111", scheduled: null, title: "Someday one" }),
      makeTask({ id: "aaaaaaaa-2222-4222-8222-222222222222", scheduled: null, title: "Someday two" }),
    ];
    renderWorkspace(<Today />, emptyWorkspace({ tasks }));

    expect(await screen.findByRole("link", { name: /Inbox, 2/ })).toBeInTheDocument();
    expect(screen.queryByText("Quick list")).not.toBeInTheDocument();
  });

  test("the composer carries the Cmd+N target id", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-14T12:00:00"));
    const { container } = renderWorkspace(<Today />);
    await screen.findByTestId("today-primary-pane");
    expect(container.querySelector("#doem-quick-add")).toBeInTheDocument();
  });

  test("the composer is not focused on load", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-14T12:00:00"));
    const { container } = renderWorkspace(<Today />);
    await screen.findByTestId("today-primary-pane");
    const composer = container.querySelector("#doem-quick-add") as HTMLElement;
    const input = composer.matches("input") ? composer : (composer.querySelector("input") as HTMLElement);
    expect(input).not.toBe(document.activeElement);
  });

  test("the headline says the day's done after the waking end hour", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-14T23:30:00"));
    renderWorkspace(<Today />);
    expect(await screen.findByText("Day's done.")).toBeInTheDocument();
  });

  test("Overdue never appears", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-14T12:00:00"));
    const task = makeTask({ scheduled: "2026-08-10", title: "Old thing" });
    const { container } = renderWorkspace(<Today />, emptyWorkspace({ tasks: [task] }));
    await screen.findByTestId("today-primary-pane");
    expect(container.textContent).not.toMatch(/overdue/i);
  });

  test("the head has no Today actions menu; the segmented control is List, Board, Day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-14T12:00:00"));
    renderWorkspace(<Today />);

    await screen.findByTestId("today-primary-pane");
    expect(screen.queryByRole("button", { name: "Today actions" })).not.toBeInTheDocument();
    const group = screen.getByRole("radiogroup", { name: "Today view" });
    expect(within(group).getAllByRole("radio").map((r) => r.textContent)).toEqual(["List", "Board", "Day"]);
  });
});
