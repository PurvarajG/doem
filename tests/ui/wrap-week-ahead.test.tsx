import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import WeekAhead from "@/components/wrap/WeekAhead";
import { emptyWorkspace, makeTask, renderWorkspace } from "./harness";

const NOW = new Date(2026, 10, 15, 18, 0); // Sunday 15 November

describe("WeekAhead", () => {
  it("shows seven days from tomorrow, each with its load, and names the one that is over", async () => {
    renderWorkspace(
      <WeekAhead now={NOW} />,
      emptyWorkspace({
        tasks: [
          makeTask({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", scheduled: "2026-11-15", minutes: 45 }),
          makeTask({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", scheduled: "2026-11-16", minutes: 1200 }),
          makeTask({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", scheduled: "2026-11-22", minutes: 30 }),
        ],
      }),
    );
    expect(await screen.findByText("2 tasks, 20h 30m planned. Monday is over capacity.")).toBeInTheDocument();
    const days = within(screen.getByRole("region", { name: "The week ahead" })).getAllByRole("listitem");
    expect(days.map((d) => d.querySelector("[data-part=day]")?.textContent)).toEqual([
      "Mon 16", "Tue 17", "Wed 18", "Thu 19", "Fri 20", "Sat 21", "Sun 22",
    ]);
    expect(within(days[0]).getByText(/^Over by/)).toBeInTheDocument();
    expect(within(days[1]).getByText(/free$/)).toBeInTheDocument();
    expect(within(days[6]).getByText("30m")).toBeInTheDocument();
  });

  it("takes calendar events off a day's room", async () => {
    renderWorkspace(
      <WeekAhead now={NOW} />,
      emptyWorkspace({
        tasks: [makeTask({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", scheduled: "2026-11-16", minutes: 420 })],
        calendarEvents: [
          {
            id: "e1",
            title: "Workshop",
            start: new Date(2026, 10, 16, 10).toISOString(),
            end: new Date(2026, 10, 16, 13).toISOString(),
            allDay: false,
          },
        ],
      }),
    );
    // 7h planned fits an 8h day, but not beside a 3h event.
    expect(await screen.findByText("1 task, 7h planned. Monday is over capacity.")).toBeInTheDocument();
  });
});
