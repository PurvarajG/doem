import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import MonthGrid from "@/components/calendar/MonthGrid";
import WeekGrid from "@/components/calendar/WeekGrid";
import GapFillForm from "@/components/tracking/GapFillForm";
import UnaccountedModule from "@/components/tracking/modules/UnaccountedModule";
import WeekAhead from "@/components/wrap/WeekAhead";
import { monthGrid, weekGrid } from "@/lib/calendar";
import { useTasks } from "@/lib/store-context";
import type { TaskInput } from "@/lib/types";
import { emptyWorkspace, makeCategory, makeTask, renderWorkspace } from "./harness";
import { fmtDate } from "@/lib/format";
import { toISODate } from "@/lib/parse";

/** A date as the app writes it today; it adds the year when that differs. */
const label = (iso: string) => fmtDate(iso, toISODate(new Date()));

const TODAY = "2026-03-10"; // Tuesday
const span = makeTask({ title: "Ship the board", scheduled: "2026-03-09", isComplex: true, finishDate: "2026-03-11" });
const byDay = new Map(["2026-03-09", "2026-03-10", "2026-03-11"].map((d) => [d, [span]]));

function fire(node: Element, type: "dragStart" | "dragOver" | "drop") {
  fireEvent[type](node, { dataTransfer: { setData: () => {}, effectAllowed: "" } });
}

const cell = (day: string) => screen.getByRole("button", { name: new RegExp(`^${day}, `) }).parentElement!;

describe("dragging a later day of a multi-day task", () => {
  test.each([
    ["Wed 11 Mar", "2026-03-10", "2026-03-12", `Ship the board moved to ${label("2026-03-10")}, ends ${label("2026-03-12")}.`],
    ["Mon 9 Mar", "2026-03-08", "2026-03-10", `Ship the board moved to ${label("2026-03-08")}, ends ${label("2026-03-10")}.`],
  ])("month grid, Tuesday's marker to %s", async (target, scheduled, finishDate, said) => {
    const heard: string[] = [];
    const { mock } = renderWorkspace(
      <MonthGrid days={monthGrid(2026, 2)} todayISO={TODAY} tasksByDate={byDay} onSelectDay={() => {}} onAnnounce={(m) => heard.push(m)} />,
      emptyWorkspace({ tasks: [span] }),
    );
    await screen.findAllByRole("button", { name: "Ship the board" });
    await waitFor(() => expect(cell("Tue 10 Mar")).toBeTruthy());
    fire(cell("Tue 10 Mar").querySelector("[draggable]")!, "dragStart");
    fire(cell(target), "dragOver");
    fire(cell(target), "drop");
    await waitFor(() => expect(mock.calls[0]?.body).toEqual({ scheduled, finishDate }));
    expect(heard).toEqual([said]);
  });

  test("week grid moves by the grabbed day too", async () => {
    const { mock } = renderWorkspace(
      <WeekGrid days={weekGrid(TODAY)} todayISO={TODAY} tasksByDate={byDay} onSelectDay={() => {}} onAnnounce={() => {}} />,
      emptyWorkspace({ tasks: [span] }),
    );
    const chips = await screen.findAllByRole("button", { name: "Ship the board" });
    fire(chips[1], "dragStart");
    fire(screen.getByRole("button", { name: /^Wed 11 Mar, / }), "dragOver");
    fire(screen.getByRole("button", { name: /^Wed 11 Mar, / }), "drop");
    await waitFor(() => expect(mock.calls[0]?.body).toEqual({ scheduled: "2026-03-10", finishDate: "2026-03-12" }));
  });
});

function Probe({ patch }: { patch: Partial<TaskInput> }) {
  const { tasks, patchTask, undo, undoOffer } = useTasks();
  return (
    <>
      {tasks.length > 0 && <button onClick={() => void patchTask(tasks[0].id, patch)}>change</button>}
      <output>{undoOffer?.label}</output>
      <button onClick={() => void undo()}>undo</button>
    </>
  );
}

describe("undo after a change to the span of a task", () => {
  test.each<[string, Parameters<typeof makeTask>[0], Partial<TaskInput>, unknown]>([
    [
      "stretching a timed task",
      { scheduled: TODAY, dueTime: "09:00" },
      { isComplex: true, finishDate: "2026-03-12" },
      { isComplex: false, dueTime: "09:00" },
    ],
    [
      "turning multi-day off",
      { scheduled: TODAY, isComplex: true, finishDate: "2026-03-12" },
      { isComplex: false, finishDate: undefined },
      { isComplex: true, finishDate: "2026-03-12" },
    ],
  ])("%s is put back", async (_name, task, patch, back) => {
    const { mock } = renderWorkspace(<Probe patch={patch} />, emptyWorkspace({ tasks: [makeTask(task)] }));
    await userEvent.click(await screen.findByRole("button", { name: "change" }));
    await waitFor(() => expect(screen.getByRole("status")).not.toBeEmptyDOMElement());
    await userEvent.click(screen.getByRole("button", { name: "undo" }));
    await waitFor(() => expect(mock.calls).toHaveLength(2));
    expect(mock.calls[1].body).toEqual(back);
  });
});

test.each<[string, Parameters<typeof makeTask>[0], Partial<TaskInput>, string]>([
  ["multi-day off", { scheduled: "2099-01-02", isComplex: true, finishDate: "2099-01-05" }, { isComplex: false, finishDate: undefined }, "Now on Fri 2 Jan 2099"],
  ["multi-day on", { scheduled: "2099-01-02" }, { isComplex: true, finishDate: "2099-01-02" }, "Runs until Fri 2 Jan 2099"],
  ["a move to no date", { scheduled: "2099-01-02" }, { scheduled: null }, "Moved to Inbox"],
])("the message for %s says what happened", async (_name, task, patch, label) => {
  renderWorkspace(<Probe patch={patch} />, emptyWorkspace({ tasks: [makeTask(task)] }));
  await userEvent.click(await screen.findByRole("button", { name: "change" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(label));
});

test("the week ahead counts what is carried over", async () => {
  const left = Array.from({ length: 20 }, (_, i) =>
    makeTask({ id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, "0")}`, scheduled: "2026-11-10" }),
  );
  renderWorkspace(<WeekAhead now={new Date(2026, 10, 15, 18, 0)} />, emptyWorkspace({ tasks: left }));
  expect(await screen.findByText("20 carried over.")).toBeInTheDocument();
});

const at = (h: number, m = 0) => new Date(2026, 10, 17, h, m).toISOString();
const GAP = { startedAt: at(9), endedAt: at(11), minutes: 120 };
const sleep = makeCategory({ id: "cat-sleep", name: "Sleep" });
const made = (id: string, startedAt: string, endedAt: string) => ({ id, startedAt, endedAt, categoryId: sleep.id, source: "backfill" });

function UndoProbe() {
  const { undo, undoOffer, loadGaps } = useTasks();
  return (
    <>
      <button onClick={() => void loadGaps("2026-11-17")}>load</button>
      {undoOffer && <button onClick={() => void undo()}>{`Undo: ${undoOffer.label}`}</button>}
    </>
  );
}

const deletes = (calls: { url: string; method: string }[]) => calls.filter((c) => c.method === "DELETE").map((c) => c.url);

test("one tap on a gap offers Undo, which removes that entry", async () => {
  const { mock } = renderWorkspace(
    <>
      <UnaccountedModule dayISO="2026-11-17" />
      <UndoProbe />
    </>,
    emptyWorkspace({
      categories: [sleep],
      activities: [{ id: "act-1", name: "Nap", categoryId: sleep.id, isPreset: true, pinned: true, sortOrder: 0, archived: false } as never],
    }),
  );
  mock.respondWith("/api/segments/gaps", [GAP]);
  mock.respondNext("/api/segments/fill", made("seg-1", GAP.startedAt, GAP.endedAt), "POST");
  await userEvent.click(screen.getByRole("button", { name: "load" }));
  await userEvent.click(await screen.findByRole("button", { name: /Nap/ }));
  await userEvent.click(await screen.findByRole("button", { name: /^Undo: / }));
  await waitFor(() => expect(deletes(mock.calls)).toEqual(["/api/segments/seg-1"]));
});

test("a gap filled in parts is undone in one go", async () => {
  Element.prototype.getBoundingClientRect = () => ({ top: 100, bottom: 136, left: 20, right: 100, width: 80, height: 36 }) as DOMRect;
  const { mock } = renderWorkspace(
    <>
      <GapFillForm gap={GAP} dayISO="2026-11-17" onFilled={() => {}} />
      <UndoProbe />
    </>,
    emptyWorkspace({ categories: [sleep] }),
  );
  mock.respondNext("/api/segments/fill", made("seg-1", at(9), at(10)), "POST");
  mock.respondNext("/api/segments/fill", made("seg-2", at(10), at(11)), "POST");
  fireEvent.change(await screen.findByLabelText("Cut at"), { target: { value: "10:00" } });
  fireEvent.click(screen.getByRole("button", { name: "Add a cut" }));
  for (const label of ["Category, 09:00 to 10:00", "Category, 10:00 to 11:00"]) {
    fireEvent.click(await screen.findByRole("combobox", { name: label }));
    fireEvent.click(await screen.findByRole("option", { name: "Sleep" }));
  }
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await userEvent.click(await screen.findByRole("button", { name: /^Undo: / }));
  await waitFor(() => expect(deletes(mock.calls).sort()).toEqual(["/api/segments/seg-1", "/api/segments/seg-2"]));
});
