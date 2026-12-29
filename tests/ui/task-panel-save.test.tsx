import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import ErrorToast from "@/components/ErrorToast";
import TaskPanel from "@/components/TaskPanel";
import TaskRow from "@/components/TaskRow";
import type { Task } from "@/lib/types";
import { emptyWorkspace, makeTask, renderWorkspace } from "./harness";

async function openPanel(overrides: Partial<Task> = {}) {
  const task = makeTask(overrides);
  const { mock } = renderWorkspace(
    <ul>
      <TaskRow task={task} todayISO="2026-03-01" />
      <TaskPanel />
      <ErrorToast />
    </ul>,
    emptyWorkspace({ tasks: [task] }),
  );
  await userEvent.click(await screen.findByRole("button", { name: task.title }));
  const dialog = await screen.findByRole("dialog", { name: "Task" });
  const patches = () => mock.calls.filter((c) => c.method === "PATCH").map((c) => c.body);
  return { task, mock, dialog, patches };
}

describe("closing the panel with Escape keeps what was typed", () => {
  test("notes are saved once", async () => {
    const { dialog, patches } = await openPanel();
    await userEvent.type(within(dialog).getByLabelText("Notes"), "Ask about the invoice");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(patches()).toEqual([{ notes: "Ask about the invoice" }]);
  });

  test("a new title is saved once", async () => {
    const { dialog, patches } = await openPanel();
    const title = within(dialog).getByLabelText("Title");
    await userEvent.clear(title);
    await userEvent.type(title, "Write the better plan");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(patches()).toEqual([{ title: "Write the better plan" }]));
  });
});

describe("date and time fields save when you finish, not on every key", () => {
  test("typing a date sends nothing until the field loses focus", async () => {
    const { dialog, patches } = await openPanel();
    const date = within(dialog).getByLabelText("Date");
    act(() => date.focus());
    // What Chrome reports while a year is typed into a date field.
    for (const value of ["0002-03-09", "0020-03-09", "0202-03-09", "2026-03-09"]) {
      fireEvent.change(date, { target: { value } });
    }
    expect(patches()).toEqual([]);
    fireEvent.blur(date);
    await waitFor(() => expect(patches()).toEqual([{ scheduled: "2026-03-09" }]));
  });

  test("Enter saves once", async () => {
    const { dialog, patches } = await openPanel();
    const date = within(dialog).getByLabelText("Date");
    act(() => date.focus());
    fireEvent.change(date, { target: { value: "2026-03-09" } });
    fireEvent.keyDown(date, { key: "Enter" });
    await waitFor(() => expect(patches()).toEqual([{ scheduled: "2026-03-09" }]));
  });

  test("an unfinished year goes back to the saved date", async () => {
    const { dialog, patches } = await openPanel();
    const date = within(dialog).getByLabelText("Date");
    act(() => date.focus());
    fireEvent.change(date, { target: { value: "0026-03-09" } });
    fireEvent.blur(date);
    expect(patches()).toEqual([]);
    expect(date).toHaveValue("2026-03-01");
  });

  test("clearing the field on purpose still removes the date", async () => {
    const { dialog, patches } = await openPanel();
    const date = within(dialog).getByLabelText("Date");
    act(() => date.focus());
    fireEvent.change(date, { target: { value: "" } });
    fireEvent.blur(date);
    await waitFor(() => expect(patches()).toEqual([{ scheduled: null }]));
  });
});

describe("a save that fails", () => {
  test("keeps the notes on screen and offers another try", async () => {
    const { task, mock, dialog } = await openPanel();
    mock.failNext(`/api/tasks/${task.id}`, 500, "That didn't save");
    const notes = within(dialog).getByLabelText("Notes");
    await userEvent.type(notes, "Ask about the invoice");
    await userEvent.tab();

    expect(await within(dialog).findByText("Not saved. Your text is still here.")).toBeInTheDocument();
    expect(notes).toHaveValue("Ask about the invoice");

    await userEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(within(dialog).queryByText("Not saved. Your text is still here.")).not.toBeInTheDocument(),
    );
    expect(notes).toHaveValue("Ask about the invoice");
    expect(mock.calls.filter((c) => c.method === "PATCH")).toHaveLength(2);
  });
});

describe("text saves while you type", () => {
  const PAUSE = { timeout: 2000 };

  test("notes save after a pause, with the field still focused", async () => {
    const { dialog, patches } = await openPanel();
    const notes = within(dialog).getByLabelText("Notes");
    await userEvent.type(notes, "Ask about the invoice");
    await waitFor(() => expect(patches()).toEqual([{ notes: "Ask about the invoice" }]), PAUSE);
    expect(notes).toHaveFocus();
    expect(notes).toHaveValue("Ask about the invoice");
  });

  test("leaving after a pause does not save the same text again", async () => {
    const { dialog, patches } = await openPanel();
    await userEvent.type(within(dialog).getByLabelText("Notes"), "Ask about the invoice");
    await waitFor(() => expect(patches()).toEqual([{ notes: "Ask about the invoice" }]), PAUSE);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(patches()).toEqual([{ notes: "Ask about the invoice" }]);
  });

  test("a title with a space at the end is sent once", async () => {
    const { dialog, patches } = await openPanel();
    const title = within(dialog).getByLabelText("Title");
    await userEvent.clear(title);
    await userEvent.type(title, "Write the plan today ");
    await waitFor(() => expect(patches()).toEqual([{ title: "Write the plan today" }]), PAUSE);
    await userEvent.tab();
    expect(patches()).toEqual([{ title: "Write the plan today" }]);
  });

  test("a failed save while typing keeps the text and tries again after more typing", async () => {
    const { task, mock, dialog, patches } = await openPanel();
    mock.failNext(`/api/tasks/${task.id}`, 500, "That didn't save");
    const notes = within(dialog).getByLabelText("Notes");
    await userEvent.type(notes, "One");
    expect(
      await within(dialog).findByText("Not saved. Your text is still here.", undefined, PAUSE),
    ).toBeInTheDocument();
    expect(notes).toHaveValue("One");

    await userEvent.type(notes, " two");
    await waitFor(() => {
      expect(patches().at(-1)).toEqual({ notes: "One two" });
      expect(within(dialog).queryByText("Not saved. Your text is still here.")).not.toBeInTheDocument();
    }, PAUSE);
    expect(notes).toHaveFocus();
    expect(notes).toHaveValue("One two");
  });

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

  test("leaving while a save is under way does not send it again", async () => {
    const { dialog, patches } = await openPanel();
    const held = holdSaves();
    const title = within(dialog).getByLabelText("Title");
    await userEvent.clear(title);
    await userEvent.type(title, "One ");
    await waitFor(() => expect(held).toHaveLength(1), PAUSE);
    await userEvent.tab();
    await act(async () => held[0]());
    expect(patches()).toEqual([{ title: "One" }]);
  });

  test("text changed back while a later save is under way is saved again", async () => {
    const { dialog, patches } = await openPanel();
    const held = holdSaves();
    const notes = within(dialog).getByLabelText("Notes");
    await userEvent.type(notes, "One");
    await waitFor(() => expect(held).toHaveLength(1), PAUSE);
    await userEvent.type(notes, " two");
    await waitFor(() => expect(held).toHaveLength(2), PAUSE);
    // The older answer lands first and puts its own text back in the task.
    await act(async () => held[0]());
    await userEvent.type(notes, "{Backspace>4}");
    await userEvent.tab();
    expect(patches()).toEqual([{ notes: "One" }, { notes: "One two" }, { notes: "One" }]);
  });
});

describe("the panel does not close over text that was not saved", () => {
  const NOT_SAVED = "Not saved. Your text is still here.";

  async function refused(label: "Title" | "Notes", text: string) {
    const view = await openPanel();
    const field = within(view.dialog).getByLabelText(label);
    await userEvent.click(field);
    fireEvent.change(field, { target: { value: text } });
    view.mock.failNext(`/api/tasks/${view.task.id}`, 400, `${label} can be shorter`);
    await userEvent.keyboard("{Escape}");
    return { ...view, field };
  }

  async function expectKept(dialog: HTMLElement, field: HTMLElement, text: string) {
    expect(await within(dialog).findByText(NOT_SAVED)).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Task" })).toBe(dialog);
    expect(field).toHaveValue(text);
    expect(field).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(field).toHaveFocus());
  }

  test("Escape keeps a refused title in the panel", async () => {
    const text = "a".repeat(612);
    const { dialog, field } = await refused("Title", text);
    await expectKept(dialog, field, text);
  });

  test("Escape keeps refused notes in the panel", async () => {
    const text = "a".repeat(100_009);
    const { dialog, field } = await refused("Notes", text);
    await expectKept(dialog, field, text);
  });

  test("Discard puts the saved title back and the panel closes", async () => {
    const { dialog, field, patches } = await refused("Title", "a".repeat(612));
    await expectKept(dialog, field, "a".repeat(612));
    await userEvent.click(within(dialog).getByRole("button", { name: "Discard" }));

    expect(field).toHaveValue("Write the plan");
    expect(within(dialog).queryByText(NOT_SAVED)).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(patches()).toHaveLength(1);
  });

  test("Discard reached by keyboard puts the saved title back", async () => {
    const { dialog, field, task, mock } = await refused("Title", "a".repeat(612));
    await expectKept(dialog, field, "a".repeat(612));
    // Leaving the field tries once more, and that is refused too.
    mock.failNext(`/api/tasks/${task.id}`, 400, "Title can be shorter");
    await userEvent.tab();
    await userEvent.tab();
    expect(within(dialog).getByRole("button", { name: "Discard" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(field).toHaveValue("Write the plan");
    expect(within(dialog).queryByText(NOT_SAVED)).not.toBeInTheDocument();
  });

  test("Discard after an emptied title brings the saved one back", async () => {
    const { dialog, mock, task } = await openPanel();
    const title = within(dialog).getByLabelText("Title");
    await userEvent.clear(title);
    // Past the pause: an empty title is not sent anywhere.
    await act(() => new Promise((r) => setTimeout(r, 700)));
    fireEvent.change(title, { target: { value: "a".repeat(612) } });
    mock.failNext(`/api/tasks/${task.id}`, 400, "Title can be shorter");
    await userEvent.tab();
    await userEvent.click(await within(dialog).findByRole("button", { name: "Discard" }));
    expect(title).toHaveValue("Write the plan");
  });

  test("folding More waits for refused tags", async () => {
    const { dialog, mock, task } = await openPanel();
    const more = within(dialog).getByRole("button", { name: "More" });
    await userEvent.click(more);
    const tags = within(dialog).getByLabelText("Tags");
    await userEvent.type(tags, "a".repeat(61));
    mock.failNext(`/api/tasks/${task.id}`, 400, "tags can be shorter");
    await userEvent.click(more);

    expect(await within(dialog).findByText(NOT_SAVED)).toBeInTheDocument();
    expect(tags).toBeInTheDocument();
    expect(tags).toHaveValue("a".repeat(61));
    expect(more).toHaveAttribute("aria-expanded", "true");
  });

  test("with nothing to save, Escape closes at once", async () => {
    await openPanel();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("refused text is still there after opening another task", () => {
  const NOT_SAVED = "Not saved. Your text is still here.";
  const task = makeTask();
  const other = makeTask({ id: "22222222-2222-4222-8222-222222222222", title: "Water the plants" });

  async function openTwo() {
    const { mock } = renderWorkspace(
      <ul>
        <TaskRow task={task} todayISO="2026-03-01" />
        <TaskRow task={other} todayISO="2026-03-01" />
        <TaskPanel />
      </ul>,
      emptyWorkspace({ tasks: [task, other] }),
    );
    await userEvent.click(await screen.findByRole("button", { name: task.title }));
    const dialog = await screen.findByRole("dialog", { name: "Task" });
    const show = async (next: Task) => {
      await userEvent.click(screen.getByRole("button", { name: next.title }));
      await within(dialog).findByDisplayValue(next.title);
    };
    return { mock, dialog, show };
  }

  /** Types `text`, then leaves for the other task while the server refuses it, and comes back. */
  async function leaveAndReturn(view: Awaited<ReturnType<typeof openTwo>>, label: string, text: string) {
    const field = within(view.dialog).getByLabelText(label);
    await userEvent.click(field);
    fireEvent.change(field, { target: { value: text } });
    view.mock.failNext(`/api/tasks/${task.id}`, 400, `${label} can be shorter`);
    await view.show(other);
    await act(() => new Promise<void>((done) => setTimeout(done, 20)));
    expect(within(view.dialog).queryByText(NOT_SAVED)).not.toBeInTheDocument();
    // The title input is found by its own value, which is the refused text.
    await userEvent.click(screen.getByRole("button", { name: task.title }));
  }

  async function expectKept(dialog: HTMLElement, label: string, text: string) {
    expect(await within(dialog).findByText(NOT_SAVED)).toBeInTheDocument();
    const field = within(dialog).getByLabelText(label);
    expect(field).toHaveValue(text);
    expect(field).toHaveAttribute("aria-invalid", "true");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.getByRole("dialog", { name: "Task" })).toBe(dialog);
  }

  test("a refused title is still there after opening another task", async () => {
    const view = await openTwo();
    await leaveAndReturn(view, "Title", "a".repeat(612));
    await expectKept(view.dialog, "Title", "a".repeat(612));
  });

  test("refused notes are still there after opening another task", async () => {
    const view = await openTwo();
    await leaveAndReturn(view, "Notes", "a".repeat(100_009));
    await expectKept(view.dialog, "Notes", "a".repeat(100_009));
  });

  test("refused tags are still there, with More open by itself", async () => {
    const view = await openTwo();
    await userEvent.click(within(view.dialog).getByRole("button", { name: "More" }));
    await leaveAndReturn(view, "Tags", "a".repeat(61));
    expect(within(view.dialog).getByRole("button", { name: "More" })).toHaveAttribute("aria-expanded", "true");
    await expectKept(view.dialog, "Tags", "a".repeat(61));
  });
});

describe("a refused text does not replace a newer one", () => {
  const NEWER = "Not saved. A newer text is saved. Try again replaces it, Discard keeps it.";
  const pause = () => act(() => new Promise<void>((done) => setTimeout(done, 700)));

  /** Types `text` into a field of the panel, which the server refuses, and leaves it. */
  async function refused(label: "Title" | "Notes" | "Tags", text: string) {
    const view = await openPanel();
    if (label === "Tags") await userEvent.click(within(view.dialog).getByRole("button", { name: "More" }));
    const field = within(view.dialog).getByLabelText(label);
    await userEvent.click(field);
    fireEvent.change(field, { target: { value: text } });
    view.mock.failNext(`/api/tasks/${view.task.id}`, 500);
    await userEvent.tab();
    await within(view.dialog).findByRole("alert");
    /** The newer text comes with the server's answer to a change of the priority. */
    const newer = (change: Partial<Task>) =>
      view.mock.respondNext(`/api/tasks/${view.task.id}`, { ...view.task, priority: 1, ...change }, "PATCH");
    const high = () => within(view.dialog).getByRole("radio", { name: "High" });
    return { ...view, field, newer, high };
  }

  test.each<["Title" | "Notes" | "Tags", "title" | "notes" | "tags", Partial<Task>, string]>([
    ["Title", "title", { title: "Newer title" }, "Newer title"],
    ["Notes", "notes", { notes: "Newer notes" }, "Newer notes"],
    ["Tags", "tags", { tags: ["newer"] }, "newer"],
  ])("a refused %s does not replace a newer one", async (label, key, change, shown) => {
    const { dialog, field, patches, newer, high } = await refused(label, "Old words");
    const old = patches()[0];
    expect(old).toHaveProperty(key);
    newer(change);
    await userEvent.click(high());
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent(NEWER));
    expect(field).toHaveValue("Old words");

    await userEvent.click(field);
    for (let i = 0; i < 2; i++) {
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(field).toHaveFocus());
      expect(screen.getByRole("dialog", { name: "Task" })).toBe(dialog);
    }
    fireEvent.change(field, { target: { value: "Old words, edited" } });
    await pause();
    expect(patches()).toEqual([old, { priority: 1 }]);

    await userEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    expect(field).toHaveFocus();
    expect(field).toHaveValue(shown);
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.tab();
    await pause();
    expect(patches()).toEqual([old, { priority: 1 }]);
    expect(field).toHaveValue(shown);
  });

  test("a pause that began before the newer title arrived sends nothing", async () => {
    const { dialog, field, patches, newer, high } = await refused("Title", "Old words");
    await userEvent.click(field);
    fireEvent.change(field, { target: { value: "Old words, edited" } });
    newer({ title: "Newer title" });
    // The click leaves the focus where it is, so only the pause could send.
    fireEvent.click(high());
    await waitFor(() => expect(within(dialog).getByRole("alert")).toHaveTextContent(NEWER));
    await pause();
    expect(patches()).toEqual([{ title: "Old words" }, { priority: 1 }]);
    expect(field).toHaveFocus();
    expect(field).toHaveValue("Old words, edited");
  });
});
