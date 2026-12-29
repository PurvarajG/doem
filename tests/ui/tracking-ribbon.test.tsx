import { useEffect } from "react";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import ClaudeBlock from "@/components/tracking/ClaudeBlock";
import RibbonModule from "@/components/tracking/modules/RibbonModule";
import { useTasks } from "@/lib/store-context";
import type { ClaudeSession } from "@/lib/desktop-bridge";
import type { Gap, Segment } from "@/lib/types";
import { emptyWorkspace, makeCategory, makeTask, renderWorkspace, type MockFetch } from "./harness";

const claude = vi.hoisted(() => ({ sessions: [] as unknown[] }));
vi.mock("@/lib/useClaudeSessions", () => ({ useClaudeSessions: () => claude.sessions }));

const DAY = "2026-03-01";
const at = (h: number, m = 0) => new Date(2026, 2, 1, h, m).toISOString();

const SEGMENTS: Segment[] = [
  {
    id: "seg-1",
    startedAt: at(9),
    endedAt: at(10),
    categoryId: makeCategory().id,
    taskId: "11111111-1111-4111-8111-111111111111",
    note: "first",
    source: "manual",
    createdAt: at(9),
    updatedAt: at(9),
  },
];
const GAPS: Gap[] = [{ startedAt: at(10), endedAt: at(11), minutes: 60 }];

/** The store, for a change made somewhere else while the ribbon is on screen. */
let store: ReturnType<typeof useTasks>;

function Loader({ segments, gaps }: { segments: Segment[]; gaps: Gap[] }) {
  const workspace = useTasks();
  const { setSegments, setGaps } = workspace;
  useEffect(() => {
    store = workspace;
  });
  useEffect(() => {
    setSegments(segments);
    setGaps(gaps);
  }, [setSegments, setGaps, segments, gaps]);
  return null;
}

function setup(segments = SEGMENTS, gaps = GAPS, categories = [makeCategory()]) {
  return renderWorkspace(
    <>
      <Loader segments={segments} gaps={gaps} />
      <RibbonModule dayISO={DAY} isToday={false} />
    </>,
    emptyWorkspace({ tasks: [makeTask()], categories }),
  );
}

beforeEach(() => {
  claude.sessions = [];
});
afterEach(cleanup);

describe("RibbonModule", () => {
  test("renders a calendar-form block per segment and a gap block, never 'untracked'", async () => {
    const { container } = setup();
    const block = await screen.findByTitle("Write the plan");
    expect(block).toHaveClass("cal-ev");
    expect(block.style.getPropertyValue("--c")).toBe("var(--color-cat-indigo)");
    expect(await screen.findByText("1h gap")).toBeInTheDocument();
    expect(container.textContent?.toLowerCase()).not.toContain("untracked");
  });

  test("clicking a gap opens the fill form", async () => {
    setup();
    fireEvent.click(await screen.findByText("1h gap"));
    expect(await screen.findByPlaceholderText("What did you do?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a cut" })).toBeInTheDocument();
  });

  test("clicking a segment opens the editor; Save patches only a changed task", async () => {
    const { mock } = setup();
    fireEvent.click(await screen.findByTitle("Write the plan"));
    const note = await screen.findByLabelText("Note");
    fireEvent.change(note, { target: { value: "edited" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === "PATCH")).toBe(true));
    const patch = mock.calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toContain("/api/segments/seg-1");
    expect(patch.body).toMatchObject({ note: "edited" });
    expect(patch.body).not.toHaveProperty("taskId");
  });

  test("Delete calls deleteSegment", async () => {
    const { mock } = setup();
    fireEvent.click(await screen.findByTitle("Write the plan"));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(mock.calls.some((c) => c.method === "DELETE" && c.url.includes("/api/segments/seg-1"))).toBe(true),
    );
  });

  test("toggle label has no dash and toggles the full day", async () => {
    // A segment at 05:00 sits outside 07:00 to 23:00 and is hidden by the crop.
    const early: Segment = { ...SEGMENTS[0], id: "seg-2", startedAt: at(5), endedAt: at(6), taskId: undefined };
    setup([...SEGMENTS, early], []);
    const toggle = await screen.findByRole("button", { name: /outside 07:00 to 23:00\. Show full day/ });
    expect(toggle.textContent).toBe("1h outside 07:00 to 23:00. Show full day");
    expect(toggle.textContent).not.toMatch(/[–—]/);
    fireEvent.click(toggle);
    const back = await screen.findByRole("button", { name: "Show waking hours" });
    expect(back).toBeInTheDocument();
    fireEvent.click(back);
    expect(await screen.findByRole("button", { name: /Show full day/ })).toBeInTheDocument();
  });

  describe("suggested Claude blocks", () => {
    // 14:00 to 14:45, clear of the 09:00 segment and the 10:00 gap.
    const SESSION: ClaudeSession = {
      id: "sess-1",
      projectPath: "/work/doem",
      projectName: "doem",
      branch: "main",
      lastPrompt: "Fix the ribbon",
      firstMessageAt: at(14),
      lastMessageAt: at(14, 45),
      waiting: false,
      active: false,
    };

    test("renders one outlined, non-dashed block; clicking it adds the segment once", async () => {
      claude.sessions = [SESSION];
      const { mock } = setup();
      const block = await screen.findByRole("button", { name: /Accept suggested block: Claude Code: / });
      expect(block).toHaveAccessibleName("Accept suggested block: Claude Code: doem, 14:00 to 14:45");
      expect(block.className).not.toContain("border-dashed");
      expect(block.textContent).toContain("14:00 to 14:45");
      expect(mock.calls.some((c) => c.method === "POST" && c.url.includes("/api/segments"))).toBe(false);
      fireEvent.click(block);
      await waitFor(() => expect(mock.calls.some((c) => c.method === "POST")).toBe(true));
      const posts = mock.calls.filter((c) => c.method === "POST" && c.url.includes("/api/segments"));
      expect(posts).toHaveLength(1);
      expect(posts[0].body).toMatchObject({ startedAt: at(14), endedAt: at(14, 45) });
    });

    test("no sessions, no suggestion", async () => {
      setup();
      await screen.findByText("1h gap");
      expect(screen.queryByRole("button", { name: /Accept suggested block/ })).toBeNull();
    });
  });
});

describe("a save from the ribbon that fails", () => {
  const REASON = "A description can be up to 500 characters. This has 612";
  const CATEGORIES = [makeCategory(), makeCategory({ id: "cat-admin", name: "Admin" })];
  const LONG = "a".repeat(612);

  const patches = (mock: MockFetch) => mock.calls.filter((c) => c.method === "PATCH").map((c) => c.body);
  const note = () => screen.getByLabelText("Note") as HTMLInputElement;
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

  // With no layout, the picker would think its button had scrolled away and close.
  beforeEach(() => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      { top: 100, bottom: 136, left: 20, right: 100, width: 80, height: 36 } as DOMRect,
    );
  });

  async function openEditor(segments = SEGMENTS) {
    const view = setup(segments, [], CATEGORIES);
    fireEvent.click(await screen.findByTitle("Write the plan"));
    return view;
  }

  async function pickAdmin() {
    fireEvent.click(screen.getByRole("combobox", { name: "Category" }));
    const list = await screen.findByRole("listbox", { name: "Category" });
    fireEvent.click(within(list).getByRole("option", { name: "Admin" }));
  }

  test("a refused save keeps the editor open with the text and the category", async () => {
    const { mock } = await openEditor();
    await pickAdmin();
    fireEvent.change(note(), { target: { value: LONG } });
    mock.failNext("/api/segments/seg-1", 400, REASON);
    save();

    expect(await screen.findByRole("alert")).toHaveTextContent(REASON);
    expect(note()).toHaveValue(LONG);
    expect(screen.getByRole("combobox", { name: "Category" })).toHaveTextContent("Admin");

    fireEvent.change(note(), { target: { value: "shorter" } });
    mock.respondNext("/api/segments/seg-1", { ...SEGMENTS[0], note: "shorter", categoryId: "cat-admin" }, "PATCH");
    save();
    await waitFor(() => expect(screen.queryByLabelText("Note")).toBeNull());
    expect(patches(mock)).toEqual([
      { categoryId: "cat-admin", note: LONG },
      { categoryId: "cat-admin", note: "shorter" },
    ]);
  });

  test("a save that fails for another reason keeps the text too", async () => {
    const { mock } = await openEditor();
    fireEvent.change(note(), { target: { value: "edited" } });
    mock.failNext("/api/segments/seg-1", 500);
    save();

    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved. Your text is still here.");
    expect(note()).toHaveValue("edited");
  });

  test("only a changed description is sent", async () => {
    const old = { ...SEGMENTS[0], note: "a".repeat(602) };
    const { mock } = await openEditor([old]);
    await pickAdmin();
    mock.respondNext("/api/segments/seg-1", { ...old, categoryId: "cat-admin" }, "PATCH");
    save();
    await waitFor(() => expect(screen.queryByLabelText("Note")).toBeNull());
    expect(patches(mock)).toEqual([{ categoryId: "cat-admin" }]);
  });

  test("clicking another entry shows that entry's own description", async () => {
    const other: Segment = { ...SEGMENTS[0], id: "seg-2", startedAt: at(12), endedAt: at(13), taskId: undefined, note: "second" };
    await openEditor([...SEGMENTS, other]);
    expect(note()).toHaveValue("first");
    fireEvent.click(screen.getByTitle("second"));
    expect(note()).toHaveValue("second");
  });

  test("a refused description is there when its block is opened again", async () => {
    const other: Segment = { ...SEGMENTS[0], id: "seg-2", startedAt: at(12), endedAt: at(13), taskId: undefined, note: "second" };
    const { mock } = await openEditor([...SEGMENTS, other]);
    fireEvent.change(note(), { target: { value: LONG } });
    mock.failNext("/api/segments/seg-1", 400, REASON);
    save();
    await screen.findByRole("alert");
    fireEvent.click(screen.getByTitle("second"));
    expect(note()).toHaveValue("second");
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(screen.getByTitle("Write the plan"));
    expect(note()).toHaveValue(LONG);
    expect(note()).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent(REASON);

    // Cancel drops it.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByTitle("Write the plan"));
    expect(note()).toHaveValue("first");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("Save waits for the answer and cannot be pressed twice", async () => {
    const { mock } = await openEditor();
    const release = holdPatches();
    fireEvent.change(note(), { target: { value: "edited" } });
    mock.respondNext("/api/segments/seg-1", { ...SEGMENTS[0], note: "edited" }, "PATCH");
    save();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    save();
    expect(note()).toHaveValue("edited");
    await waitFor(() => expect(release).toHaveLength(1));
    await act(async () => release[0]());
    await waitFor(() => expect(screen.queryByLabelText("Note")).toBeNull());
    expect(patches(mock)).toHaveLength(1);
  });

  test("a slow good save does not close the editor of another entry", async () => {
    const other: Segment = { ...SEGMENTS[0], id: "seg-2", startedAt: at(12), endedAt: at(13), taskId: undefined, note: "second" };
    const { mock } = await openEditor([...SEGMENTS, other]);
    const release = holdPatches();
    fireEvent.change(note(), { target: { value: "edited" } });
    mock.respondNext("/api/segments/seg-1", { ...SEGMENTS[0], note: "edited" }, "PATCH");
    save();
    fireEvent.click(screen.getByTitle("second"));
    await waitFor(() => expect(release).toHaveLength(1));
    await act(async () => release[0]());
    expect(note()).toHaveValue("second");
  });
});

/** Holds every PATCH until it is released, as a slow save would. */
function holdPatches() {
  const held: (() => void)[] = [];
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const response = await real(url, init);
    if (init?.method === "PATCH") await new Promise<void>((release) => held.push(release));
    return response;
  });
  return held;
}

describe("ClaudeBlock", () => {
  test("draws a plus icon and the range with 'to'", () => {
    const { container } = renderWorkspace(
      <ClaudeBlock label="Claude Code: doem" timeLabel="14:00 to 14:45" onAccept={() => {}} />,
      emptyWorkspace(),
    );
    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.textContent).toContain("14:00 to 14:45");
    expect(container.textContent).not.toMatch(/[–—-]/);
  });
});

describe("a refused description and a newer one in the ribbon", () => {
  const NEWER = "Not saved. A newer text is saved. Save replaces it, Cancel keeps it.";
  const OTHER: Segment = { ...SEGMENTS[0], id: "seg-2", startedAt: at(12), endedAt: at(13), taskId: undefined, note: "second" };
  const CATEGORIES = [makeCategory(), makeCategory({ id: "cat-admin", name: "Admin" })];

  const note = () => screen.getByLabelText("Note") as HTMLInputElement;
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const sent = (mock: MockFetch) => mock.calls.filter((c) => c.method === "PATCH").map((c) => c.body);

  beforeEach(() => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      { top: 100, bottom: 136, left: 20, right: 100, width: 80, height: 36 } as DOMRect,
    );
  });

  async function openEditor() {
    const view = setup([...SEGMENTS, OTHER], [], CATEGORIES);
    fireEvent.click(await screen.findByTitle("Write the plan"));
    return view;
  }

  /** Saves a description as Recent entries does it. */
  async function elsewhere(mock: MockFetch, text: string) {
    mock.respondNext("/api/segments/seg-1", { ...SEGMENTS[0], note: text }, "PATCH");
    await act(() => store.patchSegment("seg-1", { note: text }));
  }

  /** A refused description with a newer one saved, first seen in the editor that stayed open. */
  async function overtaken() {
    const view = await openEditor();
    fireEvent.change(note(), { target: { value: "Old words" } });
    view.mock.failNext("/api/segments/seg-1", 500);
    press("Save");
    await screen.findByRole("alert");
    await elsewhere(view.mock, "Newer words");
    return view;
  }

  /** Closes the editor by opening the other block, then opens the first one again. */
  function reopen() {
    fireEvent.click(screen.getByTitle("second"));
    fireEvent.click(screen.getByTitle("Write the plan"));
  }

  test("a refused description says when a newer one is saved", async () => {
    const { mock } = await overtaken();
    expect(screen.getByRole("alert")).toHaveTextContent(NEWER);
    expect(note()).toHaveValue("Old words");

    reopen();
    expect(screen.getByRole("alert")).toHaveTextContent(NEWER);
    expect(note()).toHaveValue("Old words");

    mock.respondNext("/api/segments/seg-1", { ...SEGMENTS[0], note: "Old words" }, "PATCH");
    press("Save");
    await waitFor(() => expect(screen.queryByLabelText("Note")).toBeNull());
    expect(sent(mock).at(-1)).toEqual({ categoryId: SEGMENTS[0].categoryId, note: "Old words" });
    expect(sent(mock)).toHaveLength(3);
  });

  test("Cancel keeps the newer description and sends nothing", async () => {
    const { mock } = await overtaken();
    reopen();
    expect(screen.getByRole("alert")).toHaveTextContent(NEWER);
    press("Cancel");
    fireEvent.click(screen.getByTitle("Write the plan"));

    expect(note()).toHaveValue("Newer words");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(sent(mock)).toHaveLength(2);
  });

  test("changing only the category does not send an untouched description", async () => {
    const { mock } = await openEditor();
    await elsewhere(mock, "Newer words");
    fireEvent.click(screen.getByRole("combobox", { name: "Category" }));
    const list = await screen.findByRole("listbox", { name: "Category" });
    fireEvent.click(within(list).getByRole("option", { name: "Admin" }));
    press("Save");
    await waitFor(() => expect(screen.queryByLabelText("Note")).toBeNull());
    expect(sent(mock).at(-1)).toEqual({ categoryId: "cat-admin" });
  });
});
