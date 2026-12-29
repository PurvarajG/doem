import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { describe, expect, test, vi } from "vitest";
import TaskPanel from "@/components/TaskPanel";
import TaskRow from "@/components/TaskRow";
import { useTasks } from "@/lib/store-context";
import type { TimeEntry } from "@/lib/types";
import { emptyWorkspace, makeCategory, makeTask, renderWorkspace } from "./harness";

const task = makeTask();
const other = makeTask({ id: "22222222-2222-4222-8222-222222222222", title: "Water the plants" });
const LONG = "a".repeat(612);
const REASON = "A description can be up to 500 characters. This has 612";
const NOT_SAVED = "Not saved. Your text is still here.";

function entry(n: number): TimeEntry {
  const day = `2026-03-0${n}`;
  return {
    id: `cccccccc-cccc-4ccc-8ccc-ccccccccccc${n}`,
    taskId: task.id,
    categoryId: makeCategory().id,
    startedAt: `${day}T12:00:00.000Z`,
    endedAt: `${day}T12:30:00.000Z`,
    minutes: 30,
    createdAt: `${day}T12:00:00.000Z`,
    updatedAt: `${day}T12:30:00.000Z`,
  };
}

/** The store, for a change made somewhere else while the panel is open. */
let store: ReturnType<typeof useTasks>;
function Store() {
  const workspace = useTasks();
  useEffect(() => {
    store = workspace;
  });
  return null;
}

/** The real panel on a task with finished sessions, and the newest one's note focused. */
async function openPanel(sessions = 1, initialNote?: string) {
  const entries = Array.from({ length: sessions }, (_, i) => ({ ...entry(sessions - i), note: initialNote }));
  const theirs = { ...entry(9), taskId: other.id };
  const { mock } = renderWorkspace(
    <ul>
      <TaskRow task={task} todayISO="2026-03-01" />
      <TaskRow task={other} todayISO="2026-03-01" />
      <TaskPanel />
      <Store />
    </ul>,
    emptyWorkspace({ tasks: [task, other], timeEntries: [...entries, theirs] }),
  );
  await userEvent.click(await screen.findByRole("button", { name: task.title }));
  const dialog = await screen.findByRole("dialog", { name: "Task" });
  const field = (await within(dialog).findAllByLabelText(/^Note for the session/))[0] as HTMLInputElement;
  await userEvent.click(field);
  const patches = () => mock.calls.filter((c) => c.method === "PATCH").map((c) => c.body);
  const url = `/api/time-entries/${entries[0].id}`;
  const type = (value: string) => fireEvent.change(field, { target: { value } });
  const refuse = () => mock.failNext(url, 400, REASON);
  const accept = (note: string) => mock.respondNext(url, { ...entries[0], note }, "PATCH");
  /** Moves the open panel to another task, as ⌘K does, and answers with its note fields. */
  const show = async (next: typeof task) => {
    await userEvent.click(screen.getByRole("button", { name: next.title }));
    await within(dialog).findByDisplayValue(next.title);
    return within(dialog).getAllByLabelText(/^Note for the session/) as HTMLInputElement[];
  };
  /** What was sent to the newest session from the panel. */
  const sent = () => mock.calls.filter((c) => c.method === "PATCH" && c.url === url).map((c) => c.body);
  /** Saves another note on that session, as Recent entries does it. */
  const elsewhere = async (note: string) => {
    const changed = { ...entries[0], note };
    mock.respondNext(`/api/segments/${entries[0].id}`, changed, "PATCH");
    mock.respondNext("/api/time-entries", { entries: [changed, ...entries.slice(1), theirs], running: null }, "GET");
    await act(() => store.patchSegment(entries[0].id, { note }));
  };
  return { mock, dialog, field, entries, patches, type, refuse, accept, show, url, sent, elsewhere };
}

const escape = () => userEvent.keyboard("{Escape}");
const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

/** Holds every PATCH until it is released, as a slow save would. */
function holdSaves() {
  const held: (() => void)[] = [];
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const response = await real(url, init);
    if (init?.method === "PATCH") await new Promise<void>((release) => held.push(release));
    return response;
  });
  return held;
}

describe("a session's note that does not save", () => {
  test("Escape keeps the panel open when a session's note is refused", async () => {
    const { dialog, field, patches, type, refuse, accept } = await openPanel();
    type(LONG);
    refuse();
    await escape();

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(REASON);
    expect(screen.getByRole("dialog", { name: "Task" })).toBe(dialog);
    expect(field).toHaveValue(LONG);
    expect(field).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(field).toHaveFocus());

    type("shorter");
    accept("shorter");
    await escape();
    await gone();
    expect(patches()).toEqual([{ note: LONG }, { note: "shorter" }]);
  });

  test("a second Escape does not throw the note away", async () => {
    const { dialog, field, patches, type, refuse } = await openPanel();
    type(LONG);
    refuse();
    await escape();
    await within(dialog).findByRole("alert");
    await waitFor(() => expect(field).toHaveFocus());

    refuse();
    await escape();
    await waitFor(() => expect(patches()).toHaveLength(2));
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.getByRole("dialog", { name: "Task" })).toBe(dialog);
    expect(field).toHaveValue(LONG);
  });

  test("so do × and a click beside the panel", async () => {
    const { dialog, field, patches, type, refuse } = await openPanel();
    type(LONG);
    refuse();
    await userEvent.click(within(dialog).getByRole("button", { name: "Close panel" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(REASON);
    expect(screen.getByRole("dialog", { name: "Task" })).toBe(dialog);
    await waitFor(() => expect(field).toHaveFocus());

    refuse();
    await userEvent.click(dialog.parentElement!.querySelector('[aria-hidden="true"]') as HTMLElement);
    await waitFor(() => expect(patches()).toHaveLength(2));
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.getByRole("dialog", { name: "Task" })).toBe(dialog);
    expect(field).toHaveValue(LONG);
  });

  test("a note that does not save for another reason stays too", async () => {
    const { mock, dialog, field, type } = await openPanel();
    type("Slides 1 to 8");
    mock.failNext("/api/time-entries/", 500);
    await escape();

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(NOT_SAVED);
    expect(screen.getByRole("dialog", { name: "Task" })).toBe(dialog);
    expect(field).toHaveValue("Slides 1 to 8");
  });

  test("Discard lets the panel close", async () => {
    const { dialog, field, patches, type, refuse } = await openPanel();
    type(LONG);
    refuse();
    await escape();
    await userEvent.click(await within(dialog).findByRole("button", { name: "Discard" }));

    expect(field).toHaveValue("");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    await escape();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(patches()).toHaveLength(1);
  });

  test("folding the sessions waits for a refused note", async () => {
    const { dialog, field, type, refuse } = await openPanel(4);
    type(LONG);
    refuse();
    const fold = within(dialog).getByRole("button", { name: "4 sessions" });
    await userEvent.click(fold);

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(REASON);
    expect(field).toBeInTheDocument();
    expect(field).toHaveValue(LONG);
    expect(fold).toHaveAttribute("aria-expanded", "true");
  });

  test("a note still being saved when the panel is closed keeps it open if refused", async () => {
    const { dialog, field, patches, type, refuse } = await openPanel();
    const held = holdSaves();
    type(LONG);
    refuse();
    await userEvent.tab();
    // Back in the field and out again, while the store already shows the new text.
    await userEvent.click(field);
    await escape();
    await escape();
    expect(screen.getByRole("dialog", { name: "Task" })).toBe(dialog);

    await act(async () => held[0]());
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(REASON);
    expect(screen.getByRole("dialog", { name: "Task" })).toBe(dialog);
    expect(field).toHaveValue(LONG);
    expect(patches()).toEqual([{ note: LONG }]);
  });

  test("text typed while the panel waits is saved before it closes", async () => {
    const { field, patches, type, accept } = await openPanel();
    const held = holdSaves();
    type("one");
    accept("one");
    await escape();
    await userEvent.click(field);
    type("one two");
    accept("one two");
    await act(async () => held[0]());
    await waitFor(() => expect(held).toHaveLength(2));
    expect(screen.getByRole("dialog", { name: "Task" })).toBeInTheDocument();
    await act(async () => held[1]());
    await gone();
    expect(patches()).toEqual([{ note: "one" }, { note: "one two" }]);
  });

  test("a good note saves once and the panel closes", async () => {
    const { patches, type, accept } = await openPanel();
    type("Slides 1 to 8");
    accept("Slides 1 to 8");
    await escape();
    await gone();
    expect(patches()).toEqual([{ note: "Slides 1 to 8" }]);
  });
});

/** Long enough for a canned answer to be read. */
const answered = () => act(() => new Promise<void>((done) => setTimeout(done, 20)));

describe("a refused note waits for its field to come back", () => {
  async function expectRefused(dialog: HTMLElement, field: HTMLElement) {
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(REASON);
    expect(field).toHaveValue(LONG);
    expect(field).toHaveAttribute("aria-invalid", "true");
  }

  test("a refused note is still there after opening another task", async () => {
    const { dialog, patches, type, refuse, accept, show } = await openPanel();
    type(LONG);
    refuse();
    await show(other);
    await answered();
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();

    const [field] = await show(task);
    await expectRefused(dialog, field);
    await escape();
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.getByRole("dialog", { name: "Task" })).toBe(dialog);
    expect(patches()).toHaveLength(1);

    fireEvent.change(field, { target: { value: "shorter" } });
    accept("shorter");
    await escape();
    await gone();

    await userEvent.click(screen.getByRole("button", { name: task.title }));
    const again = await screen.findByRole("dialog", { name: "Task" });
    expect(within(again).getByLabelText(/^Note for the session/)).toHaveValue("shorter");
    expect(within(again).queryByRole("alert")).not.toBeInTheDocument();
  });

  test("a note refused after the panel has moved on is kept too", async () => {
    const { dialog, type, refuse, show } = await openPanel();
    const held = holdSaves();
    type(LONG);
    refuse();
    await show(other);
    await waitFor(() => expect(held).toHaveLength(1));
    await act(async () => held[0]());
    await answered();

    const [field] = await show(task);
    await expectRefused(dialog, field);
  });

  test("a refusal that arrives when the field is already back shows up there", async () => {
    const { dialog, type, refuse, show } = await openPanel();
    const held = holdSaves();
    type(LONG);
    refuse();
    await show(other);
    await waitFor(() => expect(held).toHaveLength(1));
    const [field] = await show(task);
    await act(async () => held[0]());

    await expectRefused(dialog, field);
    await escape();
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.getByRole("dialog", { name: "Task" })).toBe(dialog);
  });

  test("an older refusal does not bring back a text a newer save replaced", async () => {
    const { dialog, type, refuse, accept, show } = await openPanel();
    const held = holdSaves();
    type(LONG);
    refuse();
    await show(other);
    await waitFor(() => expect(held).toHaveLength(1));
    const [field] = await show(task);
    await userEvent.click(field);
    fireEvent.change(field, { target: { value: "newer" } });
    accept("newer");
    await userEvent.tab();
    await waitFor(() => expect(held).toHaveLength(2));
    await act(async () => held[1]());
    await act(async () => held[0]());
    await answered();

    expect(field).not.toHaveValue(LONG);
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    await escape();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("a second try from before that saves lets the panel close", async () => {
    const { dialog, type, refuse, accept, show } = await openPanel();
    type(LONG);
    refuse();
    await userEvent.tab();
    await within(dialog).findByRole("alert");
    const held = holdSaves();
    accept(LONG);
    await userEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(held).toHaveLength(1));
    await show(other);
    const [field] = await show(task);
    await expectRefused(dialog, field);
    await act(async () => held[0]());

    await waitFor(() => expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument());
    expect(field).toHaveValue(LONG);
    await escape();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("Discard ends it", async () => {
    const { dialog, type, refuse, show } = await openPanel();
    type(LONG);
    refuse();
    await show(other);
    await answered();
    const [field] = await show(task);
    await userEvent.click(await within(dialog).findByRole("button", { name: "Discard" }));
    expect(field).toHaveValue("");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();

    await show(other);
    const [again] = await show(task);
    expect(again).toHaveValue("");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    await escape();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("Discard during a second try puts back what is saved, not what is on its way", async () => {
    const { dialog, type, refuse, accept, show } = await openPanel();
    type(LONG);
    refuse();
    await show(other);
    await answered();
    const [field] = await show(task);
    const held = holdSaves();
    accept(LONG);
    await userEvent.click(field);
    await userEvent.click(await within(dialog).findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(held).toHaveLength(1));
    await userEvent.click(within(dialog).getByRole("button", { name: "Discard" }));

    expect(field).toHaveValue("");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    await act(async () => held[0]());
  });

  test("a note belongs to its own session", async () => {
    const { dialog, type, refuse, show } = await openPanel(2);
    type(LONG);
    refuse();
    const [theirs] = await show(other);
    await answered();
    expect(theirs).toHaveValue("");
    expect(theirs).not.toHaveAttribute("aria-invalid");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();

    const [first, second] = await show(task);
    await expectRefused(dialog, first);
    expect(second).toHaveValue("");
    expect(second).not.toHaveAttribute("aria-invalid");
    expect(within(dialog).getAllByRole("alert")).toHaveLength(1);
  });

  test("a click that leaves a refused note still does its job", async () => {
    const { mock, dialog, field, entries, patches, type, refuse } = await openPanel(2);
    type(LONG);
    refuse();
    const remove = within(dialog).getAllByRole("button", { name: "Delete time entry" })[1];
    fireEvent.pointerDown(remove);
    act(() => field.blur());
    await waitFor(() => expect(patches()).toHaveLength(1));
    await answered();
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();

    // What the server lists once the row is gone; the app reads it again after a delete.
    mock.respondWith("/api/time-entries", { entries: [entries[0]], running: null });
    fireEvent.pointerUp(remove);
    fireEvent.click(remove);
    await expectRefused(dialog, field);
    expect(within(dialog).getAllByLabelText(/^Note for the session/)).toHaveLength(1);
    expect(mock.calls.filter((c) => c.method === "DELETE").map((c) => c.url)).toEqual([
      `/api/time-entries/${entries[1].id}`,
    ]);
  });

  test("the wait ends when the window loses the focus, and only the main button starts it", async () => {
    const { dialog, field, patches, type, refuse } = await openPanel();
    type(LONG);
    refuse();
    fireEvent.pointerDown(dialog);
    act(() => field.blur());
    await waitFor(() => expect(patches()).toHaveLength(1));
    await answered();
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.blur(window);
    await expectRefused(dialog, field);

    await userEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    await userEvent.click(field);
    type(LONG);
    refuse();
    fireEvent.pointerDown(dialog, { button: 2 });
    act(() => field.blur());
    await expectRefused(dialog, field);
  });

  test("a note that saved is not kept", async () => {
    const { dialog, type, accept, show } = await openPanel();
    type("Slides 1 to 8");
    accept("Slides 1 to 8");
    await show(other);
    await answered();
    const [field] = await show(task);
    expect(field).toHaveValue("Slides 1 to 8");
    expect(field).not.toHaveAttribute("aria-invalid");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("a refused note and a newer one", () => {
  const NEWER = "Not saved. A newer text is saved. Try again replaces it, Discard keeps it.";

  /** A refused note whose field was left, then a newer note saved elsewhere while another task was open. */
  async function overtaken(text = "Old words", status = 500) {
    const view = await openPanel();
    view.type(text);
    view.mock.failNext(view.url, status, status === 400 ? REASON : undefined);
    await userEvent.tab();
    await within(view.dialog).findByRole("alert");
    await view.show(other);
    await view.elsewhere("Newer words");
    const [field] = await view.show(task);
    return { ...view, field };
  }

  test("a refused note does not replace a newer one", async () => {
    const { dialog, field, sent } = await overtaken();
    expect(field).toHaveValue("Old words");
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(NEWER);

    for (let i = 0; i < 3; i++) {
      await escape();
      await waitFor(() => expect(field).toHaveFocus());
      expect(screen.getByRole("dialog", { name: "Task" })).toBe(dialog);
    }
    expect(sent()).toEqual([{ note: "Old words" }]);
    expect(field).toHaveValue("Old words");
  });

  test("Try again replaces the newer note", async () => {
    const { dialog, sent, accept } = await overtaken();
    expect(within(dialog).getByRole("alert")).toHaveTextContent(NEWER);
    accept("Old words");
    await userEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument());
    await escape();
    await gone();
    expect(sent()).toEqual([{ note: "Old words" }, { note: "Old words" }]);
  });

  test("Discard keeps the newer note", async () => {
    const { dialog, field, sent } = await overtaken();
    expect(within(dialog).getByRole("alert")).toHaveTextContent(NEWER);
    await userEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    expect(field).toHaveValue("Newer words");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    await escape();
    await gone();
    expect(sent()).toEqual([{ note: "Old words" }]);
  });

  test("Try again that is refused too can be repeated with Escape", async () => {
    const { mock, dialog, field, url, sent, accept } = await overtaken();
    expect(within(dialog).getByRole("alert")).toHaveTextContent(NEWER);
    mock.failNext(url, 500);
    await userEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent(NOT_SAVED));

    accept("Old words");
    await userEvent.click(field);
    await escape();
    await gone();
    expect(sent()).toEqual([{ note: "Old words" }, { note: "Old words" }, { note: "Old words" }]);
  });

  test("an edit to an overtaken note is kept, not sent", async () => {
    const { dialog, field, sent, show } = await overtaken();
    await userEvent.click(field);
    fireEvent.change(field, { target: { value: "Old words, edited" } });
    await userEvent.tab();
    await answered();
    await show(other);
    const [again] = await show(task);

    expect(again).toHaveValue("Old words, edited");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(NEWER);
    expect(sent()).toEqual([{ note: "Old words" }]);
  });

  test("a note that is too long and overtaken says both", async () => {
    const { dialog } = await overtaken(LONG, 400);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      `${REASON}. A newer text is saved. Try again replaces it, Discard keeps it.`,
    );
  });

  test("a refused note is sent again by Escape while nothing newer is saved", async () => {
    const { mock, dialog, url, type, sent, accept, show } = await openPanel();
    type("Old words");
    mock.failNext(url, 500);
    await userEvent.tab();
    await within(dialog).findByRole("alert");
    await show(other);
    const [field] = await show(task);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(NOT_SAVED);

    accept("Old words");
    await userEvent.click(field);
    await escape();
    await gone();
    expect(sent()).toEqual([{ note: "Old words" }, { note: "Old words" }]);
  });
});

describe("crossing session note replies", () => {
  test("a confirmed segment note protects a refused draft when its reread fails", async () => {
    const { mock, dialog, entries, type, url, sent, show } = await openPanel();
    type("A words");
    mock.failNext(url, 500);
    await userEvent.tab();
    await within(dialog).findByRole("alert");
    await show(other);
    let reads = 0;
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
      if (input === "/api/time-entries" && (!init?.method || init.method === "GET")) reads++;
      return real(input, init);
    });
    mock.respondNext(`/api/segments/${entries[0].id}`, { ...entries[0], note: "B words" }, "PATCH");
    mock.failNext("/api/time-entries", 500);
    await act(() => store.patchSegment(entries[0].id, { note: "B words" }));
    const [field] = await show(task);
    expect(store.timeEntries.find((e) => e.id === entries[0].id)?.note).toBe("B words");
    expect(field).toHaveValue("A words");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("A newer text is saved");
    await escape();
    await escape();
    expect(field).toHaveFocus();
    expect(sent()).toEqual([{ note: "A words" }]);
    expect(mock.calls.filter((c) => c.method === "PATCH")).toEqual([
      { url, method: "PATCH", body: { note: "A words" } },
      { url: `/api/segments/${entries[0].id}`, method: "PATCH", body: { note: "B words" } },
    ]);
    expect(reads).toBe(1);
  });

  test("a successful reread also protects the refused draft", async () => {
    const { dialog, field, entries, type, mock, url, sent, show, elsewhere } = await openPanel();
    type("A words");
    mock.failNext(url, 500);
    await userEvent.tab();
    await within(dialog).findByRole("alert");
    await show(other);
    let reads = 0;
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
      if (input === "/api/time-entries" && (!init?.method || init.method === "GET")) reads++;
      return real(input, init);
    });
    await elsewhere("B words");
    const [reopened] = await show(task);
    expect(reopened).toHaveValue("A words");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("A newer text is saved");
    await escape();
    await escape();
    expect(reopened).toHaveFocus();
    expect(sent()).toEqual([{ note: "A words" }]);
    expect(store.timeEntries.find((e) => e.id === entries[0].id)?.note).toBe("B words");
    expect(mock.calls.filter((c) => c.method === "PATCH")).toEqual([
      { url, method: "PATCH", body: { note: "A words" } },
      { url: `/api/segments/${entries[0].id}`, method: "PATCH", body: { note: "B words" } },
    ]);
    expect(reads).toBe(1);
    expect(field).not.toBeInTheDocument();
  });

  test("an empty confirmed note also protects a refused draft when rereading fails", async () => {
    const { mock, dialog, entries, type, url, sent, show } = await openPanel(1, "Old words");
    type("A words");
    mock.failNext(url, 500);
    await userEvent.tab();
    await within(dialog).findByRole("alert");
    await show(other);
    mock.respondNext(`/api/segments/${entries[0].id}`, { ...entries[0], note: undefined }, "PATCH");
    mock.failNext("/api/time-entries", 500);
    await act(() => store.patchSegment(entries[0].id, { note: "" }));
    const [field] = await show(task);
    expect(store.timeEntries.find((e) => e.id === entries[0].id)?.note).toBeUndefined();
    expect(field).toHaveValue("A words");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("A newer text is saved");
    await escape();
    await escape();
    expect(field).toHaveFocus();
    expect(sent()).toEqual([{ note: "A words" }]);
    await userEvent.click(field);
    fireEvent.mouseDown(within(dialog).getByRole("button", { name: "Discard" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    expect(field).toHaveValue("");
    await userEvent.tab();
    expect(sent()).toEqual([{ note: "A words" }]);
  });

  test("a late panel refusal preserves a newer confirmed note on the same entry", async () => {
    const { mock, dialog, entries, type, url, sent, show, elsewhere } = await openPanel();
    const held = holdSaves();
    type("A words");
    mock.failNext(url, 500);
    await userEvent.tab();
    await waitFor(() => expect(held).toHaveLength(1));
    await show(other);
    // Release only the old panel response after the segment write succeeds.
    const save = elsewhere("B words");
    await waitFor(() => expect(held).toHaveLength(2));
    await act(async () => held[1]());
    await save;
    await act(async () => held[0]());
    const [field] = await show(task);
    expect(store.timeEntries.find((e) => e.id === entries[0].id)?.note).toBe("B words");
    expect(field).toHaveValue("A words");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("A newer text is saved");
    await escape();
    await escape();
    expect(sent()).toEqual([{ note: "A words" }]);
    await userEvent.click(field);
    await userEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    expect(field).toHaveValue("B words");
    await userEvent.tab();
    expect(sent()).toEqual([{ note: "A words" }]);
    expect(mock.calls.filter((c) => c.method === "PATCH")).toEqual([
      { url, method: "PATCH", body: { note: "A words" } },
      { url: `/api/segments/${entries[0].id}`, method: "PATCH", body: { note: "B words" } },
    ]);
  });

  test("a late panel refusal keeps a newly recorded session in the list", async () => {
    const { mock, dialog, type, url, sent } = await openPanel();
    const held = holdSaves();
    type("A words");
    mock.failNext(url, 500);
    await userEvent.tab();
    await waitFor(() => expect(held).toHaveLength(1));
    const recorded = { ...entry(2), note: "Recorded session" };
    mock.respondNext("/api/time-entries", recorded, "POST");
    await userEvent.click(within(dialog).getByRole("button", { name: "Record time" }));
    fireEvent.change(dialog.querySelector("#manual-date")!, { target: { value: "2026-03-02" } });
    fireEvent.change(dialog.querySelector("#manual-start")!, { target: { value: "12:00" } });
    fireEvent.change(dialog.querySelector("#manual-minutes")!, { target: { value: "30" } });
    await userEvent.click(within(dialog).getByRole("button", { name: /^Record$/ }));
    await waitFor(() => expect(mock.calls.filter((c) => c.method === "POST" && c.url === "/api/time-entries")).toEqual([
      { url: "/api/time-entries", method: "POST", body: { taskId: task.id, startedAt: recorded.startedAt, minutes: 30 } },
    ]));
    expect(store.timeEntries.find((e) => e.id === recorded.id)).toEqual(recorded);
    await act(async () => held[0]());
    expect(store.timeEntries.find((e) => e.id === recorded.id)).toEqual(recorded);
    expect(within(dialog).getByDisplayValue("Recorded session")).toBeInTheDocument();
    expect(mock.calls.filter((c) => c.method === "POST" && c.url === "/api/time-entries")).toHaveLength(1);
    expect(within(dialog).getByDisplayValue("A words")).toBeInTheDocument();
    expect(sent()).toEqual([{ note: "A words" }]);
  });

  test("reverse refusals across reopening retain the latest draft and allow an ordinary retry", async () => {
    const { mock, dialog, entries, type, url, sent, show, accept } = await openPanel(1, "Old words");
    const held = holdSaves();
    type("First refused");
    mock.failNext(url, 500);
    await userEvent.tab();
    await waitFor(() => expect(held).toHaveLength(1));
    await show(other);
    const [field] = await show(task);
    await userEvent.click(field);
    fireEvent.change(field, { target: { value: "Second refused" } });
    mock.failNext(url, 500);
    await userEvent.tab();
    await waitFor(() => expect(held).toHaveLength(2));
    await act(async () => held[1]());
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(NOT_SAVED);
    expect(field).toHaveValue("Second refused");
    await act(async () => held[0]());
    expect(store.timeEntries.find((e) => e.id === entries[0].id)?.note).toBe("Old words");
    expect(field).toHaveValue("Second refused");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(NOT_SAVED);
    accept("Second refused");
    await userEvent.click(field);
    await escape();
    await waitFor(() => expect(held).toHaveLength(3));
    await act(async () => held[2]());
    await gone();
    expect(sent()).toEqual([{ note: "First refused" }, { note: "Second refused" }, { note: "Second refused" }]);
  });

  test("focused Discard after reverse refusals restores the confirmed note without a write", async () => {
    const { mock, dialog, type, url, sent, show } = await openPanel(1, "Old words");
    const held = holdSaves();
    type("First refused");
    mock.failNext(url, 500);
    await userEvent.tab();
    await waitFor(() => expect(held).toHaveLength(1));
    await show(other);
    const [field] = await show(task);
    await userEvent.click(field);
    fireEvent.change(field, { target: { value: "Second refused" } });
    mock.failNext(url, 500);
    await userEvent.tab();
    await waitFor(() => expect(held).toHaveLength(2));
    await act(async () => held[1]());
    expect(within(dialog).getByRole("alert")).toHaveTextContent(NOT_SAVED);
    await act(async () => held[0]());
    expect(field).toHaveValue("Second refused");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(NOT_SAVED);
    await userEvent.click(field);
    fireEvent.mouseDown(within(dialog).getByRole("button", { name: "Discard" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    expect(field).toHaveValue("Old words");
    expect(field).toHaveFocus();
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.tab();
    expect(sent()).toEqual([{ note: "First refused" }, { note: "Second refused" }]);
  });


  test("refusals in request order also restore the original confirmed note", async () => {
    const { mock, dialog, entries, type, url, sent, show } = await openPanel(1, "Old words");
    const held = holdSaves();
    type("First refused");
    mock.failNext(url, 500);
    await userEvent.tab();
    await waitFor(() => expect(held).toHaveLength(1));
    await show(other);
    const [field] = await show(task);
    await userEvent.click(field);
    fireEvent.change(field, { target: { value: "Second refused" } });
    mock.failNext(url, 500);
    await userEvent.tab();
    await waitFor(() => expect(held).toHaveLength(2));
    await act(async () => held[0]());
    await act(async () => held[1]());
    expect(store.timeEntries.find((e) => e.id === entries[0].id)?.note).toBe("Old words");
    expect(field).toHaveValue("Second refused");
    expect(within(dialog).getByRole("alert")).toHaveTextContent(NOT_SAVED);
    await userEvent.click(field);
    fireEvent.mouseDown(within(dialog).getByRole("button", { name: "Discard" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    expect(field).toHaveValue("Old words");
    await userEvent.tab();
    expect(sent()).toEqual([{ note: "First refused" }, { note: "Second refused" }]);
  });


  test("a confirmation of the same text is not undone by an earlier refusal", async () => {
    const { mock, entries, type, url, show, elsewhere } = await openPanel(1, "Old words");
    const held = holdSaves();
    type("A words");
    mock.failNext(url, 500);
    await userEvent.tab();
    await waitFor(() => expect(held).toHaveLength(1));
    await show(other);
    const save = elsewhere("A words");
    await waitFor(() => expect(held).toHaveLength(2));
    await act(async () => held[1]());
    await save;
    await act(async () => held[0]());
    expect(store.timeEntries.find((e) => e.id === entries[0].id)?.note).toBe("A words");
  });


  test("a start-only edit adopts the server's recalculated end", async () => {
    const { mock, entries, url } = await openPanel(1, "Old words");
    const startedAt = "2026-03-01T13:00:00.000Z";
    const endedAt = "2026-03-01T13:30:00.000Z";
    mock.respondNext(url, { ...entries[0], startedAt, endedAt }, "PATCH");
    await act(() => store.patchTimeEntry(entries[0].id, { startedAt }));
    expect(store.timeEntries.find((e) => e.id === entries[0].id)).toMatchObject({ startedAt, endedAt, note: "Old words", minutes: 30 });
    expect(mock.calls.filter((c) => c.method === "PATCH")).toEqual([{ url, method: "PATCH", body: { startedAt } }]);
  });

});
