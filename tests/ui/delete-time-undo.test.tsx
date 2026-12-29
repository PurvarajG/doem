import { useEffect } from "react";
import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DesktopBridge from "@/components/DesktopBridge";
import TimerStrip from "@/components/TimerStrip";
import type { DoemCommand } from "@/lib/desktop-bridge";
import { useTasks } from "@/lib/store-context";
import type { Segment, TimeEntry } from "@/lib/types";
import { emptyWorkspace, makeTask, renderWorkspace, type Workspace } from "./harness";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn() }) }));

afterEach(() => {
  vi.unstubAllGlobals();
});

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ID = "99999999-9999-4999-8999-999999999999";
const CATEGORY = "00000000-0000-0000-0000-000000000002";
const ACTIVITY = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const at = (h: number, m: number) => new Date(Date.UTC(2026, 2, 1, h, m)).toISOString();
const DAY = [at(0, 0), at(23, 59)] as const;
const OTHER_DAY = ["2026-03-05T00:00:00.000Z", "2026-03-05T23:59:00.000Z"] as const;

const taskEntry: TimeEntry = {
  id: ID,
  taskId: T,
  categoryId: CATEGORY,
  startedAt: at(9, 0),
  endedAt: at(9, 25),
  minutes: 25,
  note: "Slides",
  createdAt: at(9, 0),
  updatedAt: at(9, 25),
};
const activityEntry: Segment = {
  id: ID,
  categoryId: CATEGORY,
  activityId: ACTIVITY,
  startedAt: at(9, 0),
  endedAt: at(9, 40),
  source: "manual",
  createdAt: at(9, 0),
  updatedAt: at(9, 40),
};
const runningActivity: Segment = { ...activityEntry, endedAt: undefined, source: "timer" };

let api: ReturnType<typeof useTasks>;
function Probe() {
  const value = useTasks();
  useEffect(() => {
    api = value;
  });
  return null;
}

async function setup(overrides: Partial<Workspace> = {}, extra: React.ReactNode = null) {
  const view = renderWorkspace(
    <>
      <TimerStrip />
      <Probe />
      {extra}
    </>,
    emptyWorkspace({ tasks: [makeTask({ id: T })], ...overrides }),
  );
  await waitFor(() => expect(api.ready).toBe(true));
  return view;
}

const load = (range: readonly [string, string]) => act(async () => api.loadSegments(...range));
const remove = async (which: "deleteSegment" | "deleteTimeEntry", id = ID) => {
  let deleting!: Promise<unknown>;
  // As in the app, the row leaves the screen before the server answers.
  act(() => {
    deleting = api[which](id);
  });
  let worked: unknown;
  await act(async () => {
    worked = await deleting;
  });
  return worked;
};
const undo = () => act(async () => api.undo());
const puts = (mock: Awaited<ReturnType<typeof setup>>["mock"]) => mock.calls.filter((c) => c.method === "PUT");

describe("deleting a time entry can be undone", () => {
  it("an entry deleted in a task can be brought back", async () => {
    const { mock } = await setup({ timeEntries: [taskEntry] });
    mock.respondNext("/api/time-entries", { entries: [], running: null }, "GET");
    expect(await remove("deleteTimeEntry")).toBe(true);
    expect(api.undoOffer?.label).toBe("Deleted 25m on “Write the plan”");

    mock.respondNext(`/api/segments/${ID}`, { ...taskEntry, source: "timer" }, "PUT");
    mock.respondNext("/api/time-entries", { entries: [taskEntry], running: null }, "GET");
    await undo();
    expect(puts(mock)).toEqual([
      {
        url: `/api/segments/${ID}`,
        method: "PUT",
        body: {
          startedAt: taskEntry.startedAt,
          endedAt: taskEntry.endedAt,
          categoryId: CATEGORY,
          taskId: T,
          note: "Slides",
        },
      },
    ]);
    // The totals are read again after the entry is back.
    expect(api.recordedMinutes(T)).toBe(25);
  });

  it("an entry deleted on Tracking comes back into the day's list", async () => {
    const { mock } = await setup({ segments: [activityEntry] });
    await load(DAY);
    expect(await remove("deleteSegment")).toBe(true);
    expect(api.undoOffer?.label).toBe("Deleted 40m of tracked time");
    expect(api.segments).toEqual([]);

    mock.respondNext(`/api/segments/${ID}`, activityEntry, "PUT");
    await undo();
    expect(puts(mock)[0].body).toEqual({
      startedAt: activityEntry.startedAt,
      endedAt: activityEntry.endedAt,
      categoryId: CATEGORY,
      activityId: ACTIVITY,
      source: "manual",
    });
    expect(api.segments).toEqual([activityEntry]);
  });

  it("an entry does not come back under another day", async () => {
    const { mock } = await setup({ segments: [activityEntry] });
    await load(DAY);
    await remove("deleteSegment");
    await load(OTHER_DAY);
    mock.respondNext(`/api/segments/${ID}`, activityEntry, "PUT");
    await undo();
    expect(puts(mock)).toHaveLength(1);
    expect(api.segments).toEqual([]);
  });

  it("deleting the running entry clears the sidebar timer", async () => {
    const { mock } = await setup({ segments: [runningActivity], runningSegment: runningActivity });
    await load(DAY);
    await screen.findByText("Tracking now");
    const before = Date.now();
    await remove("deleteSegment");
    const after = Date.now();
    await waitFor(() => expect(screen.queryByText("Tracking now")).not.toBeInTheDocument());

    mock.respondNext(`/api/segments/${ID}`, { ...runningActivity, endedAt: new Date(after).toISOString() }, "PUT");
    await undo();
    const sent = Date.parse((puts(mock)[0].body as { endedAt: string }).endedAt);
    expect(sent).toBeGreaterThanOrEqual(before);
    expect(sent).toBeLessThanOrEqual(after);
    // It comes back finished, so the clock stays stopped.
    expect(screen.queryByText("Tracking now")).not.toBeInTheDocument();
  });

  it("deleting a running task entry clears the clock even when the re-read fails", async () => {
    const running: TimeEntry = { ...taskEntry, endedAt: undefined, minutes: undefined };
    const { mock } = await setup({ timeEntries: [running], running });
    await screen.findByText("Tracking now");
    mock.respondNext(`/api/time-entries/${ID}`, { ok: true }, "DELETE");
    mock.failNext("/api/time-entries");
    await remove("deleteTimeEntry");
    await waitFor(() => expect(screen.queryByText("Tracking now")).not.toBeInTheDocument());
  });

  it("a delete that fails offers nothing", async () => {
    const { mock } = await setup({ timeEntries: [taskEntry], segments: [{ ...activityEntry, id: "other" }] });
    await load(DAY);
    mock.failNext(`/api/time-entries/${ID}`);
    expect(await remove("deleteTimeEntry")).toBe(false);
    mock.failNext("/api/segments/other");
    expect(await remove("deleteSegment", "other")).toBe(false);
    expect(api.undoOffer).toBeNull();
    expect(api.timeEntries).toHaveLength(1);
    expect(api.segments.map((s) => s.id)).toContain("other");
  });

  it("an entry stopped after Tracking was open comes back with its own end", async () => {
    const { mock } = await setup({ timeEntries: [taskEntry] });
    const stale = { ...taskEntry, endedAt: undefined, minutes: undefined, source: "manual" };
    mock.respondNext("/api/segments?", { segments: [stale], running: null }, "GET");
    await load(DAY);
    expect(api.segments[0].endedAt).toBeUndefined();

    mock.respondNext("/api/time-entries", { entries: [], running: null }, "GET");
    await remove("deleteTimeEntry");
    expect(api.undoOffer?.label).toBe("Deleted 25m on “Write the plan”");

    mock.respondNext(`/api/segments/${ID}`, { ...taskEntry, source: "manual" }, "PUT");
    await undo();
    // The end comes from the time entry, only the source from the old row.
    expect(puts(mock)[0].body).toMatchObject({ endedAt: taskEntry.endedAt, source: "manual" });
    expect(api.segments).toEqual([{ ...taskEntry, source: "manual" }]);
  });

  it("an entry that can't be put back says why and stays gone", async () => {
    const { mock } = await setup({ segments: [activityEntry] });
    await load(DAY);
    await remove("deleteSegment");
    mock.failNext(`/api/segments/${ID}`, 500, "That activity is gone");
    await undo();
    expect(api.error).toBe("That activity is gone");
    expect(api.segments).toEqual([]);
  });

  it("discarding away time offers Undo too", async () => {
    let send: (command: DoemCommand) => void = () => {};
    vi.stubGlobal("doem", {
      onCommand: (cb: (c: DoemCommand) => void) => {
        send = cb;
        return () => {};
      },
      setBadge: vi.fn(),
      setTimerStatus: vi.fn(),
      setCanToggleTimer: vi.fn(),
      setDesktopSettings: vi.fn(),
    });
    const now = Date.now();
    const awayFrom = new Date(now - 30 * 60_000).toISOString();
    const running: Segment = { ...runningActivity, startedAt: new Date(now - 60 * 60_000).toISOString() };
    const before: Segment = { ...running, endedAt: awayFrom };
    const away: Segment = { ...running, id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", startedAt: awayFrom };
    const { mock } = await setup({ runningSegment: running }, <DesktopBridge />);
    await screen.findByText("Tracking now");
    // A real server answers after React has rendered. The stub would answer before it.
    const instant = fetch;
    let waiting = 0;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      waiting += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      waiting -= 1;
      return instant(url, init);
    });
    mock.respondNext(`/api/segments/${ID}/split`, { before, after: away }, "POST");
    mock.respondNext("/api/segments/stop", { ...away, endedAt: new Date(now).toISOString() }, "POST");
    act(() => send({ type: "away", choice: "discard", awayFrom, awayTo: new Date(now).toISOString() }));
    await waitFor(() => expect(api.undoOffer?.label).toBe("Deleted 30m of tracked time"));

    mock.respondNext(`/api/segments/${away.id}`, away, "PUT");
    await undo();
    expect(puts(mock)[0]).toMatchObject({ url: `/api/segments/${away.id}`, body: { startedAt: awayFrom } });
    // Nothing may still be on its way when the test environment closes.
    await waitFor(() => expect(waiting).toBe(0));
  });
});
