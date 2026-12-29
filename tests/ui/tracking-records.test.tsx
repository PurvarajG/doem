import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import TaskPanel from "@/components/TaskPanel";
import RecordsModule from "@/components/tracking/modules/RecordsModule";
import RibbonModule from "@/components/tracking/modules/RibbonModule";
import { useTasks } from "@/lib/store-context";
import type { Segment } from "@/lib/types";
import { emptyWorkspace, makeCategory, makeProject, makeTask, renderWorkspace, type MockFetch } from "./harness";

const TODAY = "2026-03-01";
const NOW = new Date(2026, 2, 1, 14, 0);
const at = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo - 1, d, h, mi).toISOString();

const rect = (r: Partial<DOMRect>): DOMRect =>
  ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => {}, ...r }) as DOMRect;

const categories = [
  makeCategory({ id: "cat-1", name: "Focus Work" }),
  makeCategory({ id: "cat-2", name: "Admin" }),
];
const project = makeProject({ id: "proj-1", name: "Website", color: "#0052ff" });
const task = makeTask({ id: "task-1", title: "Write the plan", projectId: "proj-1" });

function seg(id: string, over: Partial<Segment> = {}): Segment {
  return {
    id,
    categoryId: "cat-1",
    startedAt: at(2026, 3, 1, 9, 0),
    endedAt: at(2026, 3, 1, 10, 30),
    source: "timer",
    createdAt: at(2026, 3, 1, 9, 0),
    updatedAt: at(2026, 3, 1, 9, 0),
    ...over,
  };
}

const SEGMENTS: Segment[] = [
  seg("s-run", { startedAt: at(2026, 3, 1, 13, 18), endedAt: undefined, taskId: "task-1" }),
  seg("s-timer", { startedAt: at(2026, 3, 1, 9, 40), endedAt: at(2026, 3, 1, 10, 10), categoryId: "cat-2" }),
  seg("s-manual", { startedAt: at(2026, 2, 28, 16, 10), endedAt: at(2026, 2, 28, 17, 20), source: "manual" }),
  seg("s-gap", { startedAt: at(2026, 2, 20, 8, 0), endedAt: at(2026, 2, 20, 8, 45), source: "backfill" }),
];

/** The store, for a change made somewhere else while the card is on screen. */
let store: ReturnType<typeof useTasks>;

function Loader() {
  const workspace = useTasks();
  const { loadSegments, openTaskId } = workspace;
  useEffect(() => {
    store = workspace;
  });
  useEffect(() => {
    // Deferred so the canned response (set right after render) is in place.
    const t = setTimeout(() => void loadSegments("a", "b"), 0);
    return () => clearTimeout(t);
  }, [loadSegments]);
  return <output data-testid="open-task">{openTaskId ?? ""}</output>;
}

const bodyRows = () => screen.getAllByRole("row").slice(1);

beforeEach(() => {
  Element.prototype.getBoundingClientRect = vi.fn(function (this: Element) {
    if (this.hasAttribute("data-picker-menu")) return rect({ height: 120, width: 180 });
    if (this.getAttribute("aria-haspopup") === "menu" || this.getAttribute("role") === "combobox")
      return rect({ top: 100, bottom: 136, left: 20, right: 100, width: 80, height: 36 });
    return rect({});
  }) as unknown as typeof Element.prototype.getBoundingClientRect;
});

// Renders the module with the segment list canned before the first fetch.
async function mountWith(segments: Segment[], dayISO = TODAY): Promise<{ mock: MockFetch }> {
  const { mock } = await (async () => {
    const holder: { mock?: MockFetch } = {};
    // renderWorkspace stubs fetch synchronously, so canning right after render beats the async GET.
    const view = renderWorkspace(
      <>
        <Loader />
        <RecordsModule now={NOW} dayISO={dayISO} todayISO={TODAY} />
      </>,
      emptyWorkspace({ categories, tasks: [task], projects: [project] }),
    );
    view.mock.respondWith("/api/segments?", { segments, running: null });
    holder.mock = view.mock;
    return holder as { mock: MockFetch };
  })();
  return { mock };
}

describe("RecordsModule (Recent entries)", () => {
  test("renders the card, columns, started labels and mono durations", async () => {
    await mountWith(SEGMENTS);
    expect(await screen.findByText("Recent entries")).toBeTruthy();
    await screen.findByText("Today 13:18");
    for (const col of ["Entry", "Project", "Started", "Source", "Duration"]) {
      expect(screen.getByRole("columnheader", { name: col })).toBeTruthy();
    }
    await screen.findByText("Today 13:18");
    expect(screen.getByText("Today 09:40")).toBeTruthy();
    expect(screen.getByText("Yesterday 16:10")).toBeTruthy();
    expect(screen.getByText("Fri 20 Feb 08:00")).toBeTruthy();
    expect(screen.getByText("Website")).toBeTruthy();
    // 13:18 to now 14:00 = 42m; 09:40 to 10:10 = 30m.
    expect(screen.getByText("42m").className).toContain("font-mono");
    expect(screen.getByText("30m").className).toContain("text-right");
  });

  test("source pills: running, timer, manual, gap fill", async () => {
    await mountWith(SEGMENTS);
    await screen.findByText("Running");
    expect(screen.getByText("Timer")).toBeTruthy();
    expect(screen.getByText("Manual")).toBeTruthy();
    expect(screen.getByText("Gap fill")).toBeTruthy();
  });

  test("the Edit entry trigger is the more icon, not a chevron", async () => {
    await mountWith(SEGMENTS);
    await screen.findByText("Running");
    const trigger = screen.getAllByRole("button", { name: "Edit entry" })[0];
    expect(trigger.querySelector('path[d="m9 6 6 6-6 6"]')).toBeNull();
  });

  test("newest first by default, toggles to oldest first", async () => {
    await mountWith(SEGMENTS);
    await screen.findByText("Running");
    expect(within(bodyRows()[0]).getByText("Running")).toBeTruthy();
    expect(within(bodyRows()[3]).getByText("Gap fill")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Newest first" }));
    expect(within(bodyRows()[0]).getByText("Gap fill")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Oldest first" })).toBeTruthy();
  });

  test("filters by category and shows an empty message when nothing matches", async () => {
    await mountWith(SEGMENTS.filter((s) => s.id !== "s-timer"));
    await screen.findByText("Running");
    const select = screen.getByLabelText("Filter by category");
    fireEvent.change(select, { target: { value: "cat-2" } });
    expect(screen.getByText("No entries in this category.")).toBeTruthy();
    fireEvent.change(select, { target: { value: "cat-1" } });
    expect(screen.getAllByRole("row").length).toBe(4);
  });

  test("the linked task name opens the task", async () => {
    await mountWith(SEGMENTS);
    const link = await screen.findByRole("button", { name: "Write the plan" });
    await userEvent.click(link);
    expect(screen.getByTestId("open-task").textContent).toBe("task-1");
  });

  test("Edit opens an editor row; category change patches the segment", async () => {
    const { mock } = await mountWith([SEGMENTS[1]]);
    await screen.findByText("Timer");
    await userEvent.click(screen.getByRole("button", { name: "Edit entry" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    mock.respondNext("/api/segments/s-timer", { ...SEGMENTS[1], categoryId: "cat-1" }, "PATCH");
    await userEvent.click(screen.getByRole("combobox", { name: "Category" }));
    await userEvent.click(within(await screen.findByRole("listbox")).getByText("Focus Work"));
    await waitFor(() =>
      expect(mock.calls.some((c) => c.method === "PATCH" && (c.body as { categoryId?: string }).categoryId === "cat-1")).toBe(
        true,
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
  });

  test("clearing the task link patches taskId empty", async () => {
    const { mock } = await mountWith([SEGMENTS[0]]);
    await screen.findByText("Running");
    await userEvent.click(screen.getByRole("button", { name: "Edit entry" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    await userEvent.click(screen.getByRole("combobox", { name: "Task" }));
    mock.respondNext("/api/segments/s-run", { ...SEGMENTS[0], taskId: undefined }, "PATCH");
    await userEvent.click(await screen.findByText("No task"));
    await waitFor(() =>
      expect(mock.calls.some((c) => c.method === "PATCH" && (c.body as { taskId?: string }).taskId === "")).toBe(true),
    );
  });

  test("the description saves on blur only when changed, and is the edit row's first field", async () => {
    const { mock } = await mountWith([{ ...SEGMENTS[1], note: "first" }]);
    await screen.findByText("Timer");
    await userEvent.click(screen.getByRole("button", { name: "Edit entry" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const note = screen.getByPlaceholderText("What did you do?");
    expect(note.closest("div[data-variant]")?.parentElement?.firstElementChild).toBe(note.closest("div[data-variant]"));
    note.focus();
    fireEvent.blur(note);
    expect(mock.calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    mock.respondNext("/api/segments/s-timer", { ...SEGMENTS[1], note: "second" }, "PATCH");
    fireEvent.change(note, { target: { value: "second" } });
    fireEvent.blur(note);
    await waitFor(() =>
      expect(mock.calls.filter((c) => c.method === "PATCH").map((c) => (c.body as { note?: string }).note)).toEqual(["second"]),
    );
  });

  test("Delete removes the entry with no confirmation", async () => {
    const { mock } = await mountWith([SEGMENTS[1]]);
    await screen.findByText("Timer");
    await userEvent.click(screen.getByRole("button", { name: "Edit entry" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === "DELETE" && c.url.includes("/api/segments/s-timer"))).toBe(true));
    expect(await screen.findByText("Nothing tracked on this day.")).toBeTruthy();
  });

  test("empty state and day label", async () => {
    await mountWith([]);
    expect(await screen.findByText("Nothing tracked on this day.")).toBeTruthy();
    expect(screen.getByText("Today")).toBeTruthy();
  });

  test("another day shows its date in the header", async () => {
    await mountWith([], "2026-02-27");
    expect(await screen.findByText("Fri 27 Feb")).toBeTruthy();
  });

  test("an entry with no task is titled by its description, behind a dot naming its category", async () => {
    await mountWith([{ ...SEGMENTS[1], note: "Walked to the shop" }]);
    const row = (await screen.findAllByRole("row"))[1];
    await within(row).findByText("Walked to the shop");
    expect(within(row).getByRole("img", { name: "Admin" })).toBeTruthy();
    expect(within(row).queryByText("Admin")).toBeNull();
  });

  test("a task entry shows its note on a second line", async () => {
    await mountWith([{ ...SEGMENTS[0], endedAt: at(2026, 3, 1, 13, 48), note: "Slides 1 to 8" }]);
    const row = (await screen.findAllByRole("row"))[1];
    await within(row).findByRole("button", { name: "Write the plan" });
    expect(within(row).getByText("Slides 1 to 8").className).toContain("text-meta");
    expect(within(row).getByRole("img", { name: "Focus Work" })).toBeTruthy();
  });

  test("a long multi-line description shows only its first line, truncated, with that line in the title", async () => {
    const first = "A".repeat(300);
    await mountWith([{ ...SEGMENTS[1], note: `${first}\nsecond line` }]);
    const row = (await screen.findAllByRole("row"))[1];
    const title = await within(row).findByText(first);
    expect(title.className).toContain("truncate");
    expect(title.getAttribute("title")).toBe(first);
    expect(row.textContent).not.toContain("second line");
  });
});

describe("a description that does not save", () => {
  const LONG = "a".repeat(600);
  const REASON = "A description can be up to 500 characters. This has 600";
  const ENTRY = { ...SEGMENTS[1], note: "first" };

  const field = () => screen.getByLabelText("What did you do, Today 09:40") as HTMLInputElement;
  const patches = (mock: MockFetch) => mock.calls.filter((c) => c.method === "PATCH").map((c) => c.body);

  async function editRow(row = 0) {
    await userEvent.click(screen.getAllByRole("button", { name: "Edit entry" })[row]);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
  }

  /** Opens the editor on the 09:40 entry and pastes text that the server will refuse. */
  async function refused(segments: Segment[] = [ENTRY]) {
    const { mock } = await mountWith(segments);
    await screen.findByText("Timer");
    await editRow();
    await userEvent.click(field());
    fireEvent.change(field(), { target: { value: LONG } });
    mock.failNext("/api/segments/s-timer", 400, REASON);
    return { mock };
  }

  test("Done keeps a refused description on screen", async () => {
    const { mock } = await refused();
    await userEvent.click(screen.getByRole("button", { name: "Done" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(REASON);
    expect(field()).toHaveValue(LONG);
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();

    await userEvent.click(field());
    fireEvent.change(field(), { target: { value: "shorter" } });
    mock.respondNext("/api/segments/s-timer", { ...ENTRY, note: "shorter" }, "PATCH");
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Done" })).toBeNull());
    expect(patches(mock)).toEqual([{ note: LONG }, { note: "shorter" }]);
  });

  test("opening another row's editor does not drop a refused description", async () => {
    await refused([ENTRY, SEGMENTS[2]]);
    await editRow(1);

    expect(await screen.findByRole("alert")).toHaveTextContent(REASON);
    expect(field()).toHaveValue(LONG);
    expect(screen.getAllByPlaceholderText("What did you do?")).toHaveLength(1);
  });

  test("Discard puts the saved description back", async () => {
    const { mock } = await refused();
    await userEvent.tab();
    await screen.findByRole("alert");
    await userEvent.click(field());
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));

    expect(field()).toHaveValue("first");
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
    expect(patches(mock)).toHaveLength(1);
  });

  test("the filter does not hide the row being edited", async () => {
    await mountWith([ENTRY, SEGMENTS[3]]);
    await screen.findByText("Timer");
    await editRow();
    fireEvent.change(screen.getByLabelText("Filter by category"), { target: { value: "cat-1" } });

    expect(field()).toHaveValue("first");
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("Timer")).toBeNull();
  });
});

describe("a refused description waits for its row to come back", () => {
  const LONG = "a".repeat(600);
  const REASON = "A description can be up to 500 characters. This has 600";
  const ENTRY = { ...SEGMENTS[1], note: "first" };
  const SECOND = seg("s-second", { startedAt: at(2026, 3, 1, 11, 0), endedAt: at(2026, 3, 1, 12, 0), note: "other" });

  const field = (time = "09:40") => screen.getByLabelText(`What did you do, Today ${time}`) as HTMLInputElement;
  const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

  /** The card, with buttons to show another day's list and to leave the page. */
  function Page({ today }: { today: Segment[] }) {
    const { setSegments } = useTasks();
    const [here, setHere] = useState(true);
    const [day, setDay] = useState(TODAY);
    // A day's list is loaded, so it arrives a moment after the click.
    const show = (list: Segment[]) => setTimeout(() => setSegments(list), 10);
    return (
      <>
        <button onClick={() => { setDay("2026-03-02"); show([SEGMENTS[2]]); }}>Another day</button>
        <button onClick={() => { setDay(TODAY); show(today); }}>This day</button>
        <output aria-label="Selected day">{day}</output>
        <button onClick={() => show(today.slice(1))}>Only the second</button>
        <button onClick={() => setHere((v) => !v)}>Change page</button>
        {here && <RecordsModule now={NOW} dayISO={day} todayISO={TODAY} />}
      </>
    );
  }

  async function mountPage(today: Segment[] = [ENTRY]) {
    const view = renderWorkspace(
      <>
        <Loader />
        <Page today={today} />
      </>,
      emptyWorkspace({ categories, tasks: [task], projects: [project] }),
    );
    view.mock.respondWith("/api/segments?", { segments: today, running: null });
    await screen.findAllByText("Timer");
    return view;
  }

  /** Opens a row's editor and pastes text that the server will refuse. */
  async function paste(mock: MockFetch, row = 0, time = "09:40", id = "s-timer") {
    await userEvent.click(screen.getAllByRole("button", { name: "Edit entry" })[row]);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    await userEvent.click(field(time));
    fireEvent.change(field(time), { target: { value: LONG } });
    mock.failNext(`/api/segments/${id}`, 400, REASON);
  }

  async function expectOpenThenFix(mock: MockFetch) {
    expect(await screen.findByRole("alert")).toHaveTextContent(REASON);
    expect(field()).toHaveValue(LONG);
    expect(field()).toHaveAttribute("aria-invalid", "true");

    await userEvent.click(field());
    fireEvent.change(field(), { target: { value: "shorter" } });
    mock.respondNext("/api/segments/s-timer", { ...ENTRY, note: "shorter" }, "PATCH");
    await press("Done");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Done" })).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
  }

  test("a late refusal does not replace another day's rows", async () => {
    const { mock } = await mountPage();
    await paste(mock);
    const real = globalThis.fetch;
    let release!: () => void;
    let started!: () => void;
    const requestStarted = new Promise<void>((resolve) => { started = resolve; });
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const response = await real(url, init);
      if (url === "/api/segments/s-timer" && init?.method === "PATCH") {
        started();
        await new Promise<void>((resolve) => { release = resolve; });
      }
      return response;
    });
    await userEvent.tab();
    await requestStarted;
    await press("Another day");
    await screen.findByText("Manual");
    expect(screen.getByLabelText("Selected day")).toHaveTextContent("2026-03-02");
    await act(async () => release());
    expect(screen.getByLabelText("Selected day")).toHaveTextContent("2026-03-02");
    expect(screen.getByText("Manual")).toBeInTheDocument();
    expect(screen.queryByText("Timer")).not.toBeInTheDocument();
    await press("This day");
    expect(screen.getByLabelText("Selected day")).toHaveTextContent(TODAY);
    expect(await screen.findByRole("alert")).toHaveTextContent(REASON);
    expect(field()).toHaveValue(LONG);
    expect(mock.calls.filter((c) => c.method === "PATCH")).toEqual([
      { url: "/api/segments/s-timer", method: "PATCH", body: { note: LONG } },
    ]);
  });

  test("a refused description opens again with its day", async () => {
    const { mock } = await mountPage();
    await paste(mock);
    await press("Another day");
    await screen.findByText("Manual");
    await press("This day");

    await expectOpenThenFix(mock);
  });

  test("a refused description opens again with the page", async () => {
    const { mock } = await mountPage();
    await paste(mock);
    await press("Change page");
    expect(screen.queryByText("Recent entries")).toBeNull();
    await press("Change page");

    await expectOpenThenFix(mock);
  });

  test("a reopened editor stays after its text saves, until Done", async () => {
    const { mock } = await mountPage();
    await paste(mock);
    await press("Change page");
    await press("Change page");
    await screen.findByRole("alert");

    await userEvent.click(field());
    fireEvent.change(field(), { target: { value: "shorter" } });
    mock.respondNext("/api/segments/s-timer", { ...ENTRY, note: "shorter" }, "PATCH");
    await userEvent.tab();
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(field()).toHaveValue("shorter");
    await press("Done");
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
  });

  test("two refused descriptions both open, and fixing one closes it", async () => {
    const { mock } = await mountPage([ENTRY, SECOND]);
    // Newest first: the 11:00 entry, then the 09:40 one.
    await paste(mock, 1);
    await press("Only the second");
    await waitFor(() => expect(bodyRows()).toHaveLength(1));
    await paste(mock, 0, "11:00", "s-second");
    await press("This day");
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
    expect(field("09:40")).toHaveValue(LONG);
    expect(field("11:00")).toHaveValue(LONG);
    // The filter does not hide either of them: the 09:40 entry is not Focus Work.
    fireEvent.change(screen.getByLabelText("Filter by category"), { target: { value: "cat-1" } });
    expect(field("09:40")).toHaveValue(LONG);

    await userEvent.click(field("11:00"));
    fireEvent.change(field("11:00"), { target: { value: "shorter" } });
    mock.respondNext("/api/segments/s-second", { ...SECOND, note: "shorter" }, "PATCH");
    await userEvent.click(screen.getAllByRole("button", { name: "Done" })[0]);

    await waitFor(() => expect(screen.queryByLabelText("What did you do, Today 11:00")).toBeNull());
    expect(field("09:40")).toHaveValue(LONG);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });
});

describe("a refused description and a newer one", () => {
  const ENTRY = { ...SEGMENTS[1], taskId: "task-1", note: "first" };
  const NEWER = "Not saved. A newer text is saved. Try again replaces it, Discard keeps it.";

  const field = () => screen.getByLabelText("What did you do, Today 09:40") as HTMLInputElement;
  const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
  const sent = (mock: MockFetch) => mock.calls.filter((c) => c.method === "PATCH").map((c) => c.body);
  const later = () => act(() => new Promise<void>((done) => setTimeout(done, 20)));

  /** The card and the panel, on an entry whose new description the server has just refused. */
  async function refused() {
    const { id, taskId, categoryId, startedAt, createdAt, updatedAt, note } = ENTRY;
    const entry = { id, taskId, categoryId, startedAt, createdAt, updatedAt, note, endedAt: ENTRY.endedAt!, minutes: 30 };
    const view = renderWorkspace(
      <>
        <Loader />
        <RecordsModule now={NOW} dayISO={TODAY} todayISO={TODAY} />
        <TaskPanel />
      </>,
      emptyWorkspace({ categories, tasks: [task], projects: [project], timeEntries: [entry] }),
    );
    view.mock.respondWith("/api/segments?", { segments: [ENTRY], running: null });
    await screen.findByText("Timer");
    await press("Edit entry");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    await userEvent.click(field());
    fireEvent.change(field(), { target: { value: "Old words" } });
    view.mock.failNext("/api/segments/s-timer", 500);
    await userEvent.tab();
    await screen.findByRole("alert");
    return { ...view, entry };
  }

  /** The description saved by the day ribbon, through the store. */
  async function elsewhere(mock: MockFetch, note: string) {
    mock.respondNext("/api/segments/s-timer", { ...ENTRY, note }, "PATCH");
    await act(() => store.patchSegment("s-timer", { note }));
  }

  /** Focus and Tab, then Done. */
  async function leaveAndDone() {
    await userEvent.click(field());
    await userEvent.tab();
    await press("Done");
    await later();
  }

  test("a refused description does not replace one saved in the day ribbon", async () => {
    const { mock } = await refused();
    await elsewhere(mock, "From the ribbon");
    expect(screen.getByRole("alert")).toHaveTextContent(NEWER);

    await leaveAndDone();
    expect(field()).toHaveValue("Old words");
    expect(sent(mock)).toEqual([{ note: "Old words" }, { note: "From the ribbon" }]);

    await press("Discard");
    expect(field()).toHaveValue("From the ribbon");
    expect(screen.queryByRole("alert")).toBeNull();
    await press("Done");
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
    expect(sent(mock)).toHaveLength(2);
  });

  test("a newer description that is the refused one settles it", async () => {
    const { mock } = await refused();
    await elsewhere(mock, "Old words");
    await userEvent.click(field());
    await press("Discard");
    await userEvent.tab();

    expect(field()).toHaveValue("Old words");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(sent(mock)).toEqual([{ note: "Old words" }, { note: "Old words" }]);
  });

  /** Opens the entry's task and saves `note` on the session in the panel. */
  async function saveInPanel(mock: MockFetch, entry: object, note: string) {
    await press("Write the plan");
    const dialog = await screen.findByRole("dialog", { name: "Task" });
    const session = within(dialog).getByLabelText(/^Note for the session/);
    await userEvent.click(session);
    fireEvent.change(session, { target: { value: note } });
    mock.respondNext("/api/time-entries/s-timer", { ...entry, note }, "PATCH");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }

  test("a late successful panel acknowledgement cannot undo a newer confirmation", async () => {
    const { mock, entry } = await refused();
    await saveInPanel(mock, entry, "Bridge note");
    await press("Write the plan");
    const dialog = await screen.findByRole("dialog", { name: "Task" });
    const session = within(dialog).getByLabelText(/^Note for the session/);
    const real = globalThis.fetch;
    let release!: () => void;
    let started!: () => void;
    const requestStarted = new Promise<void>((resolve) => { started = resolve; });
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const response = await real(url, init);
      if (url === "/api/time-entries/s-timer" && init?.body === JSON.stringify({ note: "first" })) {
        started();
        await new Promise<void>((resolve) => { release = resolve; });
      }
      return response;
    });
    mock.respondNext("/api/time-entries/s-timer", { ...entry, note: "first" }, "PATCH");
    await userEvent.click(session);
    fireEvent.change(session, { target: { value: "first" } });
    await userEvent.tab();
    await requestStarted;
    mock.respondNext("/api/time-entries/s-timer", { ...entry, note: "Newest successful" }, "PATCH");
    await userEvent.click(session);
    fireEvent.change(session, { target: { value: "Newest successful" } });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await act(async () => { release(); await later(); });
    expect(store.timeEntries.find((e) => e.id === entry.id)?.note).toBe("Newest successful");
    expect(within(bodyRows()[0]).getByText("Newest successful")).toBeInTheDocument();
    await press("Write the plan");
    const reopened = await screen.findByRole("dialog", { name: "Task" });
    expect(within(reopened).getByLabelText(/^Note for the session/)).toHaveValue("Newest successful");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(field()).toHaveValue("Old words");
    expect(screen.getByRole("alert")).toHaveTextContent(NEWER);
    await userEvent.click(field());
    await userEvent.tab();
    expect(mock.calls.filter((c) => c.method === "PATCH")).toEqual([
      { url: "/api/segments/s-timer", method: "PATCH", body: { note: "Old words" } },
      { url: "/api/time-entries/s-timer", method: "PATCH", body: { note: "Bridge note" } },
      { url: "/api/time-entries/s-timer", method: "PATCH", body: { note: "first" } },
      { url: "/api/time-entries/s-timer", method: "PATCH", body: { note: "Newest successful" } },
    ]);
  });

  test("focused Discard after crossed successes restores the newest confirmed note", async () => {
    const { mock, entry } = await refused();
    await saveInPanel(mock, entry, "Bridge note");
    await press("Write the plan");
    const dialog = await screen.findByRole("dialog", { name: "Task" });
    const session = within(dialog).getByLabelText(/^Note for the session/);
    const real = globalThis.fetch;
    let release!: () => void;
    let started!: () => void;
    const requestStarted = new Promise<void>((resolve) => { started = resolve; });
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const response = await real(url, init);
      if (url === "/api/time-entries/s-timer" && init?.body === JSON.stringify({ note: "First successful" })) {
        started();
        await new Promise<void>((resolve) => { release = resolve; });
      }
      return response;
    });
    mock.respondNext("/api/time-entries/s-timer", { ...entry, note: "First successful" }, "PATCH");
    await userEvent.click(session);
    fireEvent.change(session, { target: { value: "First successful" } });
    await userEvent.tab();
    await requestStarted;
    mock.respondNext("/api/time-entries/s-timer", { ...entry, note: "Second successful" }, "PATCH");
    await userEvent.click(session);
    fireEvent.change(session, { target: { value: "Second successful" } });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await act(async () => { release(); await later(); });
    expect(store.timeEntries.find((e) => e.id === entry.id)?.note).toBe("Second successful");
    expect(within(bodyRows()[0]).getByText("Second successful")).toBeInTheDocument();
    await press("Write the plan");
    const reopened = await screen.findByRole("dialog", { name: "Task" });
    expect(within(reopened).getByLabelText(/^Note for the session/)).toHaveValue("Second successful");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(field()).toHaveValue("Old words");
    expect(screen.getByRole("alert")).toHaveTextContent(NEWER);
    await userEvent.click(field());
    fireEvent.mouseDown(screen.getByRole("button", { name: "Discard" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(field()).toHaveValue("Second successful");
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.tab();
    await press("Done");
    expect(mock.calls.filter((c) => c.method === "PATCH")).toEqual([
      { url: "/api/segments/s-timer", method: "PATCH", body: { note: "Old words" } },
      { url: "/api/time-entries/s-timer", method: "PATCH", body: { note: "Bridge note" } },
      { url: "/api/time-entries/s-timer", method: "PATCH", body: { note: "First successful" } },
      { url: "/api/time-entries/s-timer", method: "PATCH", body: { note: "Second successful" } },
    ]);
  });

  test("a note saved in the task panel shows in Recent entries", async () => {
    const { mock, entry } = await refused();
    await press("Discard");
    await saveInPanel(mock, entry, "From the panel");
    expect(within(bodyRows()[0]).getByText("From the panel")).toBeTruthy();
    expect(field()).toHaveValue("From the panel");

    await saveInPanel(mock, entry, "");
    expect(screen.queryByText("From the panel")).toBeNull();
    expect(field()).toHaveValue("");
  });

  test("a refused description does not replace a note saved in the task panel", async () => {
    const { mock, entry } = await refused();
    await saveInPanel(mock, entry, "From the panel");
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(NEWER));

    await leaveAndDone();
    expect(field()).toHaveValue("Old words");
    expect(sent(mock)).toEqual([{ note: "Old words" }, { note: "From the panel" }]);
  });
});


test("a panel note stays confirmed across a category reread", async () => {
  const segment = seg("s-cross", { taskId: task.id, note: "Old words", startedAt: at(2026, 3, 1, 8, 0), endedAt: at(2026, 3, 1, 8, 30) });
  const entry = { ...segment, taskId: task.id, endedAt: segment.endedAt!, minutes: 30 };
  const other = makeTask({ id: "task-2", title: "Another task" });
  const { mock } = renderWorkspace(
    <><Loader /><RibbonModule dayISO={TODAY} isToday={false} /><RecordsModule now={NOW} dayISO={TODAY} todayISO={TODAY} /><TaskPanel /></>,
    emptyWorkspace({ categories, tasks: [task, other], projects: [project], timeEntries: [entry] }),
  );
  mock.respondWith("/api/segments?", { segments: [segment], running: null });
  fireEvent.click((await screen.findAllByTitle("Write the plan"))[0]);
  await screen.findByLabelText("Note");
  await act(async () => store.openTask(task.id));
  const panel = await screen.findByRole("dialog", { name: "Task" });
  const field = within(panel).getByLabelText(/^Note for the session/);
  const real = globalThis.fetch;
  const events: string[] = [];
  let release!: () => void;
  let started!: () => void;
  const requestStarted = new Promise<void>((resolve) => { started = resolve; });
  const held = new Promise<void>((resolve) => { release = resolve; });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/api/time-entries/s-cross" && init?.method === "PATCH") {
      events.push("note started");
      started();
      await held;
      events.push("note forwarded");
    }
    const response = await real(url, init);
    if (url === "/api/segments/s-cross" && init?.method === "PATCH") events.push("category answered");
    if (url === "/api/time-entries" && events.includes("category answered")) {
      const data = await response.clone().json();
      expect(data.entries).toEqual([{ ...entry, categoryId: "cat-2" }]);
      events.push("reread answered");
    }
    return response;
  });
  mock.respondNext("/api/time-entries/s-cross", { ...entry, categoryId: "cat-2", note: "New panel note" }, "PATCH");
  fireEvent.change(field, { target: { value: "New panel note" } });
  fireEvent.blur(field);
  await requestStarted;
  await act(async () => store.openTask(other.id));
  await screen.findByDisplayValue("Another task");
  await act(async () => store.closeTask());
  mock.respondNext("/api/segments/s-cross", { ...segment, categoryId: "cat-2" }, "PATCH");
  mock.respondWith("/api/time-entries", { entries: [{ ...entry, categoryId: "cat-2" }], running: null });
  await userEvent.click(screen.getByRole("combobox", { name: "Category" }));
  await userEvent.click(within(await screen.findByRole("listbox")).getByText("Admin"));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(events).toEqual(["note started", "category answered", "reread answered"]));
  expect(store.timeEntries.find((e) => e.id === entry.id)).toMatchObject({ id: entry.id, categoryId: "cat-2", minutes: 30 });
  await act(async () => release());
  await waitFor(() => expect(within(bodyRows()[0]).getByText("New panel note")).toBeInTheDocument());
  await act(async () => store.openTask(task.id));
  const reopened = await screen.findByRole("dialog", { name: "Task" });
  expect(within(reopened).getByLabelText(/^Note for the session/)).toHaveValue("New panel note");
  expect(store.timeEntries.find((e) => e.id === entry.id)).toMatchObject({ id: entry.id, note: "New panel note", categoryId: "cat-2", startedAt: entry.startedAt, endedAt: entry.endedAt, minutes: 30 });
  expect(events).toEqual(["note started", "category answered", "reread answered", "note forwarded"]);
  expect(mock.calls).toEqual([
    { url: "/api/segments/s-cross", method: "PATCH", body: { categoryId: "cat-2" } },
    { url: "/api/time-entries/s-cross", method: "PATCH", body: { note: "New panel note" } },
  ]);
});
