import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import TrackingPage from "@/app/tracking/page";
import WrapPage from "@/app/wrap/page";
import Today from "@/components/Today";
import { useTasks } from "@/lib/store-context";
import type { Segment, TimeEntry } from "@/lib/types";
import { emptyWorkspace, makeTask, renderWorkspace } from "./harness";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("reset=1"),
}));

const at = (day: number, h: number, m = 0) => new Date(2026, 7, day, h, m).toISOString();
const task = makeTask({ scheduled: "2026-08-14", minutes: 60 });

function span(id: string, startedAt: string, endedAt?: string) {
  const minutes = endedAt ? (Date.parse(endedAt) - Date.parse(startedAt)) / 60_000 : undefined;
  return { id, categoryId: "c", startedAt, endedAt, minutes, source: "timer", createdAt: startedAt, updatedAt: startedAt };
}

/** Friday 14 August, noon: 30m past midnight, 1h on an activity and 20m on a running timer. */
function workspace() {
  const running = { ...span("run", at(14, 11, 40)), taskId: task.id } as TimeEntry;
  return emptyWorkspace({
    tasks: [task],
    timeEntries: [{ ...span("night", at(13, 23, 30), at(14, 0, 30)), taskId: task.id } as TimeEntry, running],
    running,
    segments: [
      span("activity", at(14, 9), at(14, 10)) as Segment,
      // Its task was deleted for good; the time was still spent.
      span("orphan", at(12, 8), at(12, 8, 45)) as Segment,
    ],
  });
}

const tile = (label: string) => screen.getByText(label).closest('[data-part="kpi"]');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 7, 14, 12, 0));
});
afterEach(() => vi.useRealTimers());

describe("tracked time is one number: 1h 50m today, 3h 5m this week", () => {
  test("on Today", async () => {
    renderWorkspace(<Today />, workspace());
    await screen.findByText("Left to do");
    await waitFor(() => expect(tile("Week so far")).toHaveTextContent("Tracked1h 50mWeek so far3h 5m"));
    expect(screen.getByText("Tracked this week").closest('[data-part="card"]')).toHaveTextContent(/3h 5m.*Tracked1h 50m/);
    expect(screen.getByText("1h 50m tracked today.")).toBeInTheDocument();
    expect(screen.queryByText("Nothing tracked yet today.")).toBeNull();
  });

  test("on Tracking", async () => {
    renderWorkspace(<TrackingPage />, workspace());
    expect(await screen.findByRole("img", { name: /^Fri 14 Aug, 1h 50m tracked/ })).toBeInTheDocument();
    expect(screen.getByText("3h 5m", { selector: '[data-part="kpi"] *' })).toBeInTheDocument();
  });

  test("on Wrap up", async () => {
    const { mock } = renderWorkspace(<WrapPage />, workspace());
    mock.respondWith("/api/tasks/expire", []);
    expect(await screen.findByText("1h 50m tracked, nothing marked done.")).toBeInTheDocument();
    expect(screen.getByText("1h 50m tracked")).toBeInTheDocument();
    expect(tile("Tracked")).toHaveTextContent("Tracked3h 5m");
  });
});

test("filling a gap with a task updates that task's time as well", async () => {
  const store = { current: null as ReturnType<typeof useTasks> | null };
  function Probe() {
    const s = useTasks();
    store.current = s;
    return <output>{s.ready ? `${s.timeEntries.length} entries, ${s.recentSegments.length} recent` : "loading"}</output>;
  }
  const ws = workspace();
  const { mock } = renderWorkspace(<Probe />, ws);
  await screen.findByText("2 entries, 4 recent");
  const filled = { ...span("fill", at(14, 7), at(14, 8)), taskId: task.id };
  mock.respondNext("/api/segments/fill", filled);
  ws.timeEntries.push(filled as TimeEntry);
  mock.respondWith("/api/time-entries", { entries: ws.timeEntries, running: ws.running });
  await act(async () => void (await store.current!.fillGap({ ...filled, endedAt: at(14, 8) })));
  await screen.findByText("3 entries, 5 recent");
});
