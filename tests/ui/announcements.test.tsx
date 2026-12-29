import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import KeyboardShortcuts from "@/components/KeyboardShortcuts";
import QuickAdd from "@/components/QuickAdd";
import TaskTime from "@/components/TaskTime";
import { LaneAddInput } from "@/components/board/LaneAdd";
import { DayPanelBody } from "@/components/calendar/DayPanel";
import GapFillForm from "@/components/tracking/GapFillForm";
import UnaccountedModule from "@/components/tracking/modules/UnaccountedModule";
import { addDays, toISODate } from "@/lib/parse";
import { useTasks } from "@/lib/store-context";
import type { TimeEntry } from "@/lib/types";
import { emptyWorkspace, makeCategory, makeTask, renderWorkspace } from "./harness";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));

const today = toISODate(new Date());
const task = makeTask({ title: "Write the plan", scheduled: today });
const at = (h: number, m = 0) => new Date(2026, 2, 1, h, m).toISOString();
const running: TimeEntry = { id: "entry-1", taskId: task.id, startedAt: at(9, 35), createdAt: at(9) } as TimeEntry;

let api: ReturnType<typeof useTasks>;
function Grab() {
  const value = useTasks();
  // The test drives the store directly, the way the sidebar and menu bar do.
  // eslint-disable-next-line react-hooks/globals
  api = value;
  return null;
}

/** Everything the announcer region has said, in order, and nothing twice. */
let said: string[];
let watch: MutationObserver;
function listen() {
  const region = document.querySelector("[data-announcer]")!;
  said = [];
  watch = new MutationObserver(() => {
    const text = region.textContent!.trim();
    if (text) said.push(text);
  });
  watch.observe(region, { childList: true, characterData: true, subtree: true });
}

async function mount(ui: React.ReactNode, workspace = {}) {
  const view = renderWorkspace(
    <>
      <Grab />
      {ui}
      <KeyboardShortcuts />
    </>,
    emptyWorkspace({ tasks: [task], ...workspace }),
  );
  await waitFor(() => expect(api.ready).toBe(true));
  listen();
  return view;
}

describe("announcements", () => {
  beforeEach(() => {
    watch?.disconnect();
    // The pickers only draw their options once they have a place on screen.
    Element.prototype.getBoundingClientRect = () =>
      ({ top: 100, bottom: 136, left: 20, right: 100, width: 80, height: 36, x: 20, y: 100, toJSON: () => {} }) as DOMRect;
  });

  test("the clock in an open task is not a live region", async () => {
    await mount(<TaskTime task={task} />, { running, timeEntries: [running] });
    expect(await screen.findByText(/^\d+:\d\d$/)).toHaveAttribute("aria-live", "off");
  });

  test("stopping a timer says so once, with the time and the task", async () => {
    const { mock } = await mount(null, { running, timeEntries: [running] });
    mock.respondNext("/api/time-entries/stop", { ...running, endedAt: at(10), minutes: 25 }, "POST");
    await act(async () => void (await api.stopTimer()));
    await waitFor(() => expect(said).toEqual(["Timer stopped, 25m on “Write the plan”."]));
  });

  test("stopping an activity says so once, and a failed stop says nothing", async () => {
    const segment = { id: "seg-1", categoryId: makeCategory().id, startedAt: at(9) };
    const { mock } = await mount(null, { runningSegment: segment });
    mock.failNext("/api/segments/stop");
    await act(async () => void (await api.stopSegment()));
    expect(said).toEqual([]);
    mock.respondNext("/api/segments/stop", { ...segment, endedAt: at(9, 40), minutes: 40 }, "POST");
    await act(async () => void (await api.stopSegment()));
    await waitFor(() => expect(said).toEqual(["Timer stopped, 40m."]));
  });

  test("the same words twice in a row are still a change to read out", async () => {
    await mount(null);
    await act(async () => api.announce("Gap filled."));
    await act(async () => api.announce("Gap filled."));
    await waitFor(() => expect(said).toEqual(["Gap filled.", "Gap filled."]));
  });

  test("one tap on a gap says it is filled", async () => {
    const activity = { id: "act-1", categoryId: makeCategory().id, name: "Reading", isPreset: true, pinned: true, sortOrder: 0, archived: false, createdAt: at(9) };
    const { mock } = await mount(<UnaccountedModule dayISO="2026-03-01" />, { activities: [activity] });
    mock.respondWith("/api/segments/gaps", [{ startedAt: at(7), endedAt: at(8), minutes: 60 }]);
    await act(async () => void (await api.loadGaps("2026-03-01")));
    await userEvent.click(await screen.findByRole("button", { name: /Reading/ }));
    await waitFor(() => expect(said).toEqual(["Gap filled, 07:00 to 08:00."]));
  });

  test("the gap form speaks once for all its parts", async () => {
    const gap = { startedAt: at(7), endedAt: at(8), minutes: 60 };
    await mount(<GapFillForm gap={gap} dayISO="2026-03-01" onFilled={() => {}} />);
    await userEvent.type(screen.getByLabelText("Cut at"), "07:30");
    await userEvent.click(screen.getByRole("button", { name: "Add a cut" }));
    for (const range of ["07:00 to 07:30", "07:30 to 08:00"]) {
      await userEvent.click(screen.getByRole("combobox", { name: `Category, ${range}` }));
      await userEvent.click(await screen.findByRole("option", { name: "Focus Work" }));
    }
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(said).toEqual(["Gap filled, 07:00 to 08:00."]));
  });

  test.each([
    ["the composer", <QuickAdd key="q" />, "New task"],
    ["a board column", <LaneAddInput key="l" lane="To do" scheduled={today} onClose={() => {}} />, "New task for To do"],
    ["the calendar", <DayPanelBody key="d" iso={today} tasks={[]} />, "Add a task on this day"],
  ])("a task added for today from %s is announced once", async (_from, ui, label) => {
    const { mock } = await mount(ui);
    mock.respondNext("/api/tasks", makeTask({ id: "new", title: "Call the printer", scheduled: today }), "POST");
    await userEvent.type(screen.getByLabelText(label), "Call the printer{Enter}");
    await waitFor(() => expect(said).toEqual(["Added “Call the printer” to today."]));
  });

  test("a task added for another day leaves the word to the undo bar", async () => {
    const { mock } = await mount(<QuickAdd />);
    mock.respondNext("/api/tasks", makeTask({ id: "new", title: "Call", scheduled: addDays(today, 1) }), "POST");
    await userEvent.type(screen.getByLabelText("New task"), "Call tomorrow{Enter}");
    await waitFor(() => expect(api.undoOffer).not.toBeNull());
    expect(said).toEqual([]);
  });
});
