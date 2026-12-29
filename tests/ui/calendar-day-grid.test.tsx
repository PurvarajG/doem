import { describe, expect, test, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DayGrid from "@/components/calendar/DayGrid";
import { TasksProvider, useTasks } from "@/lib/store-context";
import { emptyWorkspace, makeTask, renderWorkspace } from "./harness";

const DATE = "2026-03-10";
const day = { iso: DATE, dayOfMonth: 10, inMonth: true, isWeekend: false };

vi.mock("@/lib/useNow", () => ({
  useNow: () => new Date(2026, 2, 10, 12, 0, 0),
}));

function Selection() {
  const { openTaskId } = useTasks();
  return <output data-testid="selection">{openTaskId}</output>;
}

function grid(tasks: ReturnType<typeof makeTask>[], extra: Record<string, unknown> = {}, onSelectDay = vi.fn()) {
  const byDate = new Map([[DATE, tasks]]);
  return {
    onSelectDay,
    ...renderWorkspace(
      <><DayGrid day={day} todayISO={DATE} tasksByDate={byDate} onSelectDay={onSelectDay} {...extra} /><Selection /></>,
      emptyWorkspace({ tasks, ...((extra.ws as object) ?? {}) }),
    ),
  };
}

/** A timed Apple event; hours are local on DATE, and 26 means 02:00 the next day. */
function meeting(title: string, from: [number, number], to: [number, number]) {
  const at = ([h, m]: [number, number]) => new Date(2026, 2, 10, h, m).toISOString();
  return { id: title, title, start: at(from), end: at(to), allDay: false };
}

function withEvents(...events: ReturnType<typeof meeting>[]) {
  return { externalByDate: new Map([[DATE, events]]) };
}

const eventBox = (title: string) => screen.getByText(title).closest("[data-external-event]") as HTMLElement;

describe("DayGrid", () => {
  test("spring clock jump follows local grid time", async () => {
    const previousTZ = process.env.TZ;
    process.env.TZ = "Europe/London";
    try {
      const start = "2027-03-28T00:30:00.000Z";
      const end = "2027-03-28T02:30:00.000Z";
      expect(new Date(start).toString()).toContain("Mar 28 2027 00:30");
      expect(new Date(end).toString()).toContain("Mar 28 2027 03:30");
      const event = { id: "spring", title: "Spring meeting", start, end, allDay: false };
      const task = makeTask({ scheduled: "2027-03-28", title: "Clock overlap", dueTime: "03:00", minutes: 30 });
      grid([task], { day: { ...day, iso: "2027-03-28" }, tasksByDate: new Map([["2027-03-28", [task]]]), externalByDate: new Map([["2027-03-28", [event]]]) });
      await screen.findByText("Spring meeting");
      const block = eventBox("Spring meeting");
      expect(block.querySelector(".cal-ev-time")).toHaveTextContent("00:30 to 03:30");
      expect(block).toHaveStyle({ top: "30px", height: "164px" });
      const taskBlock = screen.getByRole("button", { name: /Clock overlap, planned/ });
      expect(block.style.width).toBe("calc(50% - 8px)");
      expect(taskBlock.style.width).toBe("calc(50% - 8px)");
      expect(block.style.left).not.toBe(taskBlock.style.left);
    } finally {
      if (previousTZ === undefined) delete process.env.TZ;
      else process.env.TZ = previousTZ;
    }
  });

  test.each([
    ["autumn repeat", "Europe/London", "2027-10-31", "2027-10-30T23:30:00.000Z", "2027-10-31T03:30:00.000Z", "Oct 31 2027 00:30", "Oct 31 2027 03:30", "30px", 164, "00:30 to 03:30"],
    ["later date", "Europe/London", "2027-10-31", "2027-10-31T23:00:00.000Z", "2027-11-01T02:00:00.000Z", "Oct 31 2027 23:00", "Nov 01 2027 02:00", "1290px", 52, "23:00 to 02:00"],
    ["repeated hour before", "Europe/London", "2027-10-31", "2027-10-31T00:45:00.000Z", "2027-10-31T01:05:00.000Z", "Oct 31 2027 01:45", "Oct 31 2027 01:05", "100px", 24, "01:45 to 01:05"],
    ["repeated hour equal", "Europe/London", "2027-10-31", "2027-10-31T00:45:00.000Z", "2027-10-31T01:45:00.000Z", "Oct 31 2027 01:45", "Oct 31 2027 01:45", "100px", 24, "01:45 to 01:45"],
    ["midnight before", "America/Santiago", "2027-04-03", "2027-04-04T02:35:00.000Z", "2027-04-04T03:30:00.000Z", "Apr 03 2027 23:35", "Apr 03 2027 23:30", "1322.6666666666667px", 19.333333333333336, "23:35 to 23:30"],
    ["midnight equal", "America/Santiago", "2027-04-03", "2027-04-04T02:35:00.000Z", "2027-04-04T03:35:00.000Z", "Apr 03 2027 23:35", "Apr 03 2027 23:35", "1322.6666666666667px", 19.333333333333336, "23:35 to 23:35"],
  ])("clock interval: %s", async (name, zone, date, start, end, localStart, localEnd, top, height, time) => {
    const previousTZ = process.env.TZ;
    process.env.TZ = zone;
    try {
      expect(new Date(start).toString()).toContain(localStart);
      expect(new Date(end).toString()).toContain(localEnd);
      const event = { id: name, title: name, start, end, allDay: false };
      grid([], { day: { ...day, iso: date }, externalByDate: new Map([[date, [event]]]) });
      await screen.findByText(name);
      const block = eventBox(name);
      expect(parseFloat(block.style.top)).toBeCloseTo(parseFloat(top));
      expect(parseFloat(block.style.height)).toBeCloseTo(height);
      expect(block).toHaveAttribute("title", `${name}, ${time} (Apple Calendar)`);
      if (height >= 35) expect(block.querySelector(".cal-ev-time")).toHaveTextContent(time);
      else expect(block.querySelector(".cal-ev-time")).toBeNull();
    } finally {
      if (previousTZ === undefined) delete process.env.TZ;
      else process.env.TZ = previousTZ;
    }
  });

  test("a timed task is a solid block button and is not draggable", async () => {
    grid([
      makeTask({ scheduled: DATE, title: "Ship it", dueTime: "09:00", minutes: 60 }),
      makeTask({
        id: "44444444-4444-4444-8444-444444444444",
        scheduled: DATE,
        title: "Sent it",
        dueTime: "11:00",
        minutes: 60,
        status: "done",
      }),
    ]);
    const block = await screen.findByRole("button", { name: "Ship it, planned 09:00 to 10:00" });
    expect(block).toHaveClass("cal-ev");
    expect(block).not.toHaveClass("is-tracked");
    expect(block).not.toHaveAttribute("draggable");
    expect(block).toHaveTextContent("09:00 to 10:00");
    expect(screen.getByRole("button", { name: "Sent it, planned 11:00 to 12:00, done" })).toHaveClass("is-done");
  });

  test("an event is as tall as it is long", async () => {
    grid([], withEvents(
      meeting("Offsite", [14, 0], [17, 0]),
      meeting("Standup", [9, 0], [9, 30]),
      meeting("Reminder", [11, 0], [11, 0]),
    ));
    await screen.findByText("Offsite");

    const long = eventBox("Offsite");
    expect(long).toHaveStyle({ top: "786px", height: "164px" });
    expect(long).not.toHaveClass("is-short");
    expect(long.querySelector(".cal-ev-time")).toHaveTextContent("14:00 to 17:00");

    const half = eventBox("Standup");
    expect(half).toHaveStyle({ height: "24px" });
    expect(half).toHaveClass("is-short");
    expect(half).not.toHaveTextContent("09:00");

    // No length counts as 30 minutes.
    expect(eventBox("Reminder")).toHaveStyle({ height: "24px" });
  });

  test("meeting duration boundaries and fallback near midnight", async () => {
    const missing = { ...meeting("Missing end", [20, 0], [20, 30]), end: "" };
    grid([], withEvents(
      meeting("Boundary", [8, 0], [8, 42]),
      meeting("Brief", [10, 0], [10, 1]),
      missing,
      meeting("Late fallback", [23, 50], [23, 50]),
    ));
    await screen.findByText("Boundary");
    expect(eventBox("Boundary")).not.toHaveClass("is-short");
    expect(eventBox("Boundary").querySelector(".cal-ev-time")).toHaveTextContent("08:00 to 08:42");
    expect(eventBox("Brief")).toHaveStyle({ height: "18px" });
    expect(eventBox("Missing end")).toHaveStyle({ height: "24px" });
    expect(eventBox("Late fallback")).toHaveStyle({ height: "18px" });
  });

  test("an event past midnight stops at the end of the day", async () => {
    grid([], withEvents(meeting("Night shift", [23, 0], [26, 0])));
    await screen.findByText("Night shift");
    expect(eventBox("Night shift")).toHaveStyle({ height: "52px" });
  });

  test.each([
    ["meeting inside planned", "09:00", 120, [9, 30], [10, 0], false],
    ["equal times", "09:00", 60, [9, 0], [10, 0], false],
    ["longer meeting", "14:00", 30, [14, 0], [15, 30], false],
    ["partial overlap", "09:00", 60, [9, 30], [10, 30], false],
    ["finished task", "16:00", 60, [16, 15], [16, 45], true],
  ] as const)("overlapping items use separate lanes: %s", async (_case, start, minutes, from, to, done) => {
    const task = makeTask({ scheduled: DATE, title: "Ship it", dueTime: start, minutes, status: done ? "done" : "open" });
    grid([task], withEvents(meeting("Offsite", [...from], [...to])));
    const block = await screen.findByRole("button", { name: /Ship it, planned/ });
    const event = eventBox("Offsite");
    expect(event).toHaveTextContent("Offsite");
    expect(block).toHaveTextContent("Ship it");
    expect(event.style.width).toBe("calc(50% - 8px)");
    expect(block.style.width).toBe("calc(50% - 8px)");
    expect(event.style.left).not.toBe(block.style.left);
    await userEvent.click(block);
    expect(screen.getByTestId("selection")).toHaveTextContent(task.id);
  });

  test("tracked blocks and meetings share lanes and open the tracked task", async () => {
    const task = makeTask({ scheduled: DATE, title: "Deep work" });
    const entry = { id: "entry", taskId: task.id, startedAt: new Date(2026, 2, 10, 9).toISOString(), endedAt: new Date(2026, 2, 10, 11).toISOString() };
    grid([task], { ...withEvents(meeting("Review", [9, 30], [10, 0])), ws: { timeEntries: [entry] } });
    const block = await screen.findByRole("button", { name: "Deep work, tracked 09:00 to 11:00" });
    const event = eventBox("Review");
    expect(block).toHaveTextContent("Deep work");
    expect(event).toHaveTextContent("Review");
    expect(block.style.width).toBe("calc(50% - 8px)");
    expect(event.style.width).toBe("calc(50% - 8px)");
    expect(block.style.left).not.toBe(event.style.left);
    await userEvent.click(block);
    expect(screen.getByTestId("selection")).toHaveTextContent(task.id);
  });

  test("meetings share lanes, while isolated and adjacent items use full width", async () => {
    const task = makeTask({ scheduled: DATE, title: "Adjacent task", dueTime: "10:00", minutes: 60 });
    grid([task], withEvents(meeting("Adjacent meeting", [11, 0], [12, 0]), meeting("Meeting A", [12, 0], [13, 0]), meeting("Meeting B", [12, 0], [12, 30])));
    const block = await screen.findByRole("button", { name: /Adjacent task, planned/ });
    expect(block.style.width).toBe("calc(100% - 8px)");
    expect(eventBox("Adjacent meeting").style.width).toBe("calc(100% - 8px)");
    expect(eventBox("Meeting A").style.width).toBe("calc(50% - 8px)");
    expect(eventBox("Meeting B").style.width).toBe("calc(50% - 8px)");
    expect(eventBox("Meeting A").style.left).not.toBe(eventBox("Meeting B").style.left);
    await userEvent.click(block);
    expect(screen.getByTestId("selection")).toHaveTextContent(task.id);
  });

  test("meetings with the same UID retain their own lane display", async () => {
    const first = { ...meeting("First copied meeting", [11, 0], [12, 0]), id: "repeated-uid" };
    const second = { ...meeting("Second copied meeting", [11, 0], [11, 30]), id: "repeated-uid" };
    const { container } = grid([], withEvents(first, second));
    await screen.findAllByText(/copied meeting/);
    const lanes = container.querySelectorAll<HTMLElement>(".cal-col [data-external-event]");
    expect(lanes).toHaveLength(2);
    const [long, short] = lanes;
    expect(long).toHaveTextContent("First copied meeting");
    expect(long).toHaveAttribute("title", "First copied meeting, 11:00 to 12:00 (Apple Calendar)");
    expect(long).toHaveStyle({ height: "52px" });
    expect(long.querySelector(".cal-ev-time")).toHaveTextContent("11:00 to 12:00");
    expect(short).toHaveTextContent("Second copied meeting");
    expect(short).toHaveAttribute("title", "Second copied meeting, 11:00 to 11:30 (Apple Calendar)");
    expect(short).toHaveStyle({ height: "24px" });
    expect(short).toHaveClass("is-short");
    expect(short.querySelector(".cal-ev-time")).toBeNull();
    expect(long.style.width).toBe("calc(50% - 8px)");
    expect(short.style.width).toBe("calc(50% - 8px)");
    expect(long.style.left).not.toBe(short.style.left);
  });

  test("same UID meetings keep their DOM nodes after input reorder", async () => {
    const first = { ...meeting("First copied meeting", [11, 0], [12, 0]), id: "repeated-uid" };
    const second = { ...meeting("Second copied meeting", [11, 0], [11, 30]), id: "repeated-uid" };
    const tasksByDate = new Map([[DATE, []]]);
    const onSelectDay = vi.fn();
    const view = (events: typeof first[]) => <><DayGrid day={day} todayISO={DATE} tasksByDate={tasksByDate} externalByDate={new Map([[DATE, events]])} onSelectDay={onSelectDay} /><Selection /></>;
    const { rerender } = renderWorkspace(view([first, second]), emptyWorkspace());
    await screen.findByText(first.title);
    const long = eventBox(first.title);
    const short = eventBox(second.title);
    const checkDisplay = () => {
      const currentLong = eventBox(first.title);
      const currentShort = eventBox(second.title);
      expect(currentLong).toHaveAttribute("title", "First copied meeting, 11:00 to 12:00 (Apple Calendar)");
      expect(currentLong).toHaveStyle({ height: "52px" });
      expect(currentLong.querySelector(".cal-ev-time")).toHaveTextContent("11:00 to 12:00");
      expect(currentLong).not.toHaveClass("is-short");
      expect(currentShort).toHaveAttribute("title", "Second copied meeting, 11:00 to 11:30 (Apple Calendar)");
      expect(currentShort).toHaveStyle({ height: "24px" });
      expect(currentShort).toHaveClass("is-short");
      expect(currentShort.querySelector(".cal-ev-time")).toBeNull();
      expect(currentLong.style.width).toBe("calc(50% - 8px)");
      expect(currentShort.style.width).toBe("calc(50% - 8px)");
      expect(currentLong.style.left).not.toBe(currentShort.style.left);
    };
    checkDisplay();
    rerender(<TasksProvider>{view([second, first])}</TasksProvider>);
    checkDisplay();
    expect(eventBox(first.title)).toBe(long);
    expect(eventBox(second.title)).toBe(short);
  });

  test("an isolated planned task uses full width and opens its task", async () => {
    const task = makeTask({ scheduled: DATE, title: "Solo plan", dueTime: "09:00", minutes: 60 });
    grid([task]);
    const block = await screen.findByRole("button", { name: "Solo plan, planned 09:00 to 10:00" });
    expect(block.style.width).toBe("calc(100% - 8px)");
    expect(block.style.left).toBe("calc(0% + 4px)");
    await userEvent.click(block);
    expect(screen.getByTestId("selection")).toHaveTextContent(task.id);
  });

  test("an isolated timed meeting uses full width", async () => {
    grid([], withEvents(meeting("Solo meeting", [11, 0], [12, 0])));
    await screen.findByText("Solo meeting");
    const block = eventBox("Solo meeting");
    expect(block.style.width).toBe("calc(100% - 8px)");
    expect(block.style.left).toBe("calc(0% + 4px)");
  });

  test("a time entry renders a tracked block", async () => {
    const task = makeTask({ scheduled: DATE, title: "Deep work" });
    const entry = {
      id: "e1",
      taskId: task.id,
      startedAt: new Date(2026, 2, 10, 14, 0).toISOString(),
      endedAt: new Date(2026, 2, 10, 15, 0).toISOString(),
    };
    renderWorkspace(
      <DayGrid day={day} todayISO={DATE} tasksByDate={new Map([[DATE, [task]]])} onSelectDay={vi.fn()} />,
      emptyWorkspace({ tasks: [task], timeEntries: [entry as never] }),
    );
    const block = await screen.findByRole("button", { name: /Deep work, tracked/ });
    expect(block).toHaveClass("is-tracked");
    expect(block.style.width).toBe("calc(100% - 8px)");
  });

  test("add control calls onSelectDay without an input, focuses one when present", async () => {
    const { onSelectDay } = grid([]);
    const add = await screen.findByRole("button", { name: "Add a task on this day" });
    await userEvent.click(add);
    expect(onSelectDay).toHaveBeenCalledWith(DATE);

    const input = document.createElement("input");
    input.setAttribute("data-day-add-input", "");
    document.body.appendChild(input);
    await userEvent.click(add);
    expect(input).toHaveFocus();
    input.remove();
  });

  test("untimed tasks and all-day Apple events show in the strip", async () => {
    const external = new Map([
      [DATE, [{ id: "x1", title: "Bank holiday", start: DATE, end: "2026-03-11", allDay: true }]],
    ]);
    grid([makeTask({ scheduled: DATE, title: "No time task" })], { externalByDate: external });
    const chip = await screen.findByRole("button", { name: "No time task" });
    expect(chip).toHaveClass("is-flow");
    const allDay = screen.getByText("Bank holiday").closest("[data-external-event]");
    expect(allDay).toHaveClass("is-external");
    expect(allDay).toHaveAttribute("title", "Bank holiday, all day (Apple Calendar)");
    expect(chip.closest(".cal-col")).toBeNull();
    expect(allDay?.closest(".cal-col")).toBeNull();
    await userEvent.click(chip);
    expect(screen.getByTestId("selection")).toHaveTextContent("11111111-1111-4111-8111-111111111111");
  });

  test("scrolls to wakingStartHour once settings exist", async () => {
    const { container } = grid([]);
    const body = container.querySelector(".overflow-y-auto") as HTMLElement;
    // Quarter-hour lead so the first hour label is not cut by the top edge.
    await waitFor(() => expect(body.scrollTop).toBe((7 - 0.25) * 56));
  });
});
