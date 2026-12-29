import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import QuickAdd from "@/components/QuickAdd";
import { fmtDate } from "@/lib/format";
import { toISODate, addDays } from "@/lib/parse";
import { useTasks } from "@/lib/store-context";
import { emptyWorkspace, makeProject, makeTask, renderWorkspace } from "./harness";

const PLACEHOLDER = "Add a task. Try: Call printer 20m tomorrow #MSM26";
const N1 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const N2 = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const N3 = "ffffffff-ffff-4fff-8fff-ffffffffffff";

function Offer() {
  const { undoOffer, undo } = useTasks();
  return (
    <>
      <span data-testid="offer">{undoOffer?.label ?? "none"}</span>
      <button onClick={() => void undo()}>undo</button>
    </>
  );
}

async function setup() {
  const view = renderWorkspace(
    <>
      <QuickAdd />
      <Offer />
    </>,
    emptyWorkspace(),
  );
  await screen.findByPlaceholderText(PLACEHOLDER);
  await waitFor(() => expect(view.mock).toBeDefined());
  return view;
}

describe("QuickAdd composer", () => {
  test("hint chips stay visible while typing, with parsed chips beside them", async () => {
    await setup();
    expect(screen.getByText("20m")).toBeInTheDocument();
    expect(screen.getByText("p1")).toBeInTheDocument();
    expect(screen.getByText("#project")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add" })).not.toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText(PLACEHOLDER), "Call 20m");
    const hints = within(document.querySelector('[data-part="hint-chips"]') as HTMLElement);
    const live = within(document.querySelector('[data-part="live-chips"]') as HTMLElement);
    expect(hints.getByText("20m")).toBeInTheDocument();
    expect(hints.getByText("p1")).toBeInTheDocument();
    expect(hints.getByText("#project")).toBeInTheDocument();
    expect(live.getByText("20m")).toBeInTheDocument();
  });

  test("chips leave room for the task, and the hints go once there are several", async () => {
    await setup();
    const input = screen.getByPlaceholderText(PLACEHOLDER);
    const hints = document.querySelector('[data-part="hint-chips"]') as HTMLElement;
    await userEvent.type(input, "Email Sam 45m");
    expect(hints).not.toHaveClass("hidden");
    await userEvent.type(input, " tomorrow p1");
    expect(hints).toHaveClass("hidden");
    // The chips scroll inside their share, so the typed task stays readable.
    expect(document.querySelector('[data-part="live-chips"]')).toHaveClass("max-w-[45%]", "overflow-x-auto");
  });

  test("shows parsed chips as you type", async () => {
    await setup();
    await userEvent.type(screen.getByPlaceholderText(PLACEHOLDER), "Call 20m p1 tomorrow weekly");
    expect(within(document.querySelector('[data-part="live-chips"]') as HTMLElement).getByText("20m")).toBeInTheDocument();
    expect(screen.getByText("High")).toBeInTheDocument();
    expect(screen.getByText("Weekly")).toBeInTheDocument();
    const today = toISODate(new Date());
    expect(screen.getByText(fmtDate(addDays(today, 1), today))).toBeInTheDocument();
  });

  test("marks the words that will leave the title, and names them for a screen reader", async () => {
    await setup();
    const input = screen.getByPlaceholderText(PLACEHOLDER);
    await userEvent.type(input, "Email Tom about sun cream tomorrow 20m");
    const marks = Array.from(document.querySelectorAll('[data-part="marks"] mark')).map((m) => m.textContent);
    expect(marks).toEqual(["tomorrow", "20m"]);
    expect(input).toHaveAccessibleDescription("Left out of the title: tomorrow, 20m");
    await userEvent.clear(input);
    await userEvent.type(input, "Email Tom");
    expect(document.querySelector('[data-part="marks"] mark')).toBeNull();
    expect(input).not.toHaveAccessibleDescription();
  });

  test("a line that is only details keeps all its words, so nothing is marked", async () => {
    await setup();
    await userEvent.type(screen.getByPlaceholderText(PLACEHOLDER), "tomorrow");
    expect(document.querySelector('[data-part="marks"] mark')).toBeNull();
  });

  test("when words were left out, Undo removes the task and brings back the typed line", async () => {
    const { mock } = await setup();
    const today = toISODate(new Date());
    mock.respondNext("/api/tasks", makeTask({ id: N1, title: "Buy stamps", scheduled: today }), "POST");
    const input = screen.getByPlaceholderText(PLACEHOLDER);
    await userEvent.type(input, "Buy stamps 20m{Enter}");
    await waitFor(() => expect(screen.getByTestId("offer").textContent).toBe("Added to Today"));
    expect(input).toHaveValue("");
    await userEvent.click(screen.getByRole("button", { name: "undo" }));
    await waitFor(() => expect(input).toHaveValue("Buy stamps 20m"));
    expect(mock.calls.some((c) => c.method === "DELETE" && c.url === `/api/tasks/${N1}`)).toBe(true);
  });

  test("Undo never writes over the next line", async () => {
    const { mock } = await setup();
    mock.respondNext("/api/tasks", makeTask({ id: N1, scheduled: toISODate(new Date()) }), "POST");
    const input = screen.getByPlaceholderText(PLACEHOLDER);
    await userEvent.type(input, "Buy stamps 20m{Enter}");
    await waitFor(() => expect(screen.getByTestId("offer").textContent).toBe("Added to Today"));
    await userEvent.type(input, "Next thought");
    await userEvent.click(screen.getByRole("button", { name: "undo" }));
    await waitFor(() => expect(screen.getByTestId("offer").textContent).toBe("none"));
    expect(input).toHaveValue("Next thought");
  });

  test("a line that is too long says so and is not sent", async () => {
    const { mock } = await setup();
    const input = screen.getByPlaceholderText(PLACEHOLDER);
    fireEvent.change(input, { target: { value: "x".repeat(501) } });
    expect(screen.getByRole("alert")).toHaveTextContent("501 of 500 characters");
    expect(input).toHaveAttribute("aria-invalid", "true");
    await userEvent.type(input, "{Enter}");
    expect(input).toHaveValue("x".repeat(501));
    expect(mock.calls).toHaveLength(0);
    fireEvent.change(input, { target: { value: "x".repeat(500) } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("no estimate typed, no estimate shown", async () => {
    await setup();
    await userEvent.type(screen.getByPlaceholderText(PLACEHOLDER), "Call p1");
    expect(within(document.querySelector('[data-part="live-chips"]') as HTMLElement).queryByText("30m")).toBeNull();
  });

  test("an unknown #name offers a new project chip that can be dropped", async () => {
    const { mock } = await setup();
    const input = screen.getByPlaceholderText(PLACEHOLDER);
    await userEvent.type(input, "Plan trip #holiday");
    expect(screen.getByText("New project: holiday")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Remove new project name" }));
    expect(screen.queryByText("New project: holiday")).not.toBeInTheDocument();

    mock.respondNext("/api/tasks", makeTask({ id: N1, title: "Plan trip" }), "POST");
    await userEvent.type(input, "{Enter}");
    await waitFor(() => expect(mock.calls.some((c) => c.url === "/api/tasks")).toBe(true));
    const body = mock.calls.find((c) => c.url === "/api/tasks")!.body as { text: string };
    expect(body.text).toBe("Plan trip");
  });

  test("pasting three lines asks, then adds one batch", async () => {
    const { mock } = await setup();
    mock.respondWith("/api/tasks/batch", [N1, N2, N3].map((id) => makeTask({ id })));
    fireEvent.paste(screen.getByPlaceholderText(PLACEHOLDER), {
      clipboardData: { getData: () => "one\ntwo 20m\nthree" },
    });
    expect(await screen.findByText("Add 3 tasks?")).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("region", { name: "Add several tasks" })).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(mock.calls.filter((c) => c.url === "/api/tasks/batch")).toHaveLength(1));
    const body = mock.calls.find((c) => c.url === "/api/tasks/batch")!.body as { items?: unknown; texts?: string[] };
    expect(JSON.stringify(body)).toContain("three");
    await waitFor(() => expect(screen.getByTestId("offer").textContent).toBe("Added 3 tasks"));
  });

  test("a task for another day offers an undo naming the day, and keeps focus", async () => {
    const { mock } = await setup();
    const today = toISODate(new Date());
    const day = addDays(today, 3);
    mock.respondNext("/api/tasks", makeTask({ id: N1, scheduled: day }), "POST");
    const input = screen.getByPlaceholderText(PLACEHOLDER);
    await userEvent.type(input, "Call printer +3d{Enter}");
    await waitFor(() => expect(screen.getByTestId("offer").textContent).toBe(`Added to ${fmtDate(day, today)}`));
    expect(input).toHaveFocus();
    expect(input).toHaveValue("");
  });

  test("defaultScheduled null files the task in the Inbox with an undo", async () => {
    const view = renderWorkspace(
      <>
        <QuickAdd defaultScheduled={null} />
        <Offer />
      </>,
      emptyWorkspace(),
    );
    await screen.findByPlaceholderText(PLACEHOLDER);
    view.mock.respondNext("/api/tasks", makeTask({ id: N1, title: "Buy stamps", scheduled: null }), "POST");
    await userEvent.type(screen.getByPlaceholderText(PLACEHOLDER), "Buy stamps{Enter}");
    await waitFor(() => expect(view.mock.calls.some((c) => c.url === "/api/tasks")).toBe(true));
    const body = view.mock.calls.find((c) => c.url === "/api/tasks")!.body as { scheduled?: string | null };
    expect(body.scheduled).toBeNull();
    await waitFor(() => expect(screen.getByTestId("offer").textContent).toBe("Added to Inbox"));
  });

  test("without defaultScheduled the task is scheduled today and offers no undo", async () => {
    const { mock } = await setup();
    const today = toISODate(new Date());
    mock.respondNext("/api/tasks", makeTask({ id: N1, title: "Buy stamps", scheduled: today }), "POST");
    await userEvent.type(screen.getByPlaceholderText(PLACEHOLDER), "Buy stamps{Enter}");
    await waitFor(() => expect(mock.calls.some((c) => c.url === "/api/tasks")).toBe(true));
    const body = mock.calls.find((c) => c.url === "/api/tasks")!.body as { scheduled?: string | null };
    expect(body.scheduled).toBe(today);
    await waitFor(() => expect(screen.getByPlaceholderText(PLACEHOLDER)).toHaveValue(""));
    expect(screen.getByTestId("offer").textContent).toBe("none");
  });
});

describe("QuickAdd placeholder prop", () => {
  test("a placeholder prop replaces the default text, and the default stays without it", async () => {
    const view = renderWorkspace(
      <>
        <QuickAdd placeholder="Add to the inbox. No day needed." />
        <Offer />
      </>,
      emptyWorkspace(),
    );
    expect(await screen.findByPlaceholderText("Add to the inbox. No day needed.")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(PLACEHOLDER)).not.toBeInTheDocument();
    view.unmount();

    renderWorkspace(<QuickAdd />, emptyWorkspace());
    expect(await screen.findByPlaceholderText(PLACEHOLDER)).toBeInTheDocument();
  });
});

describe("QuickAdd capture props", () => {
  const mount = async (props: React.ComponentProps<typeof QuickAdd>) => {
    const view = renderWorkspace(<QuickAdd {...props} />, emptyWorkspace());
    const input = await screen.findByPlaceholderText(PLACEHOLDER);
    view.mock.respondWith("/api/tasks", makeTask({ id: N1, title: "x", scheduled: null }));
    return { ...view, input };
  };

  test("onSaved gets stay false for Enter and true for Shift+Enter", async () => {
    const onSaved = vi.fn();
    const { input } = await mount({ onSaved });
    await userEvent.type(input, "one{Enter}");
    await waitFor(() => expect(onSaved).toHaveBeenLastCalledWith({ stay: false }));
    await userEvent.type(input, "two{Shift>}{Enter}{/Shift}");
    await waitFor(() => expect(onSaved).toHaveBeenLastCalledWith({ stay: true }));
    expect(input).toHaveValue("");
  });

  test("onEscape fires on Esc", async () => {
    const onEscape = vi.fn();
    const { input } = await mount({ onEscape });
    await userEvent.type(input, "{Escape}");
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  test("saveOnWindowBlur saves text, or escapes when empty", async () => {
    const onSaved = vi.fn();
    const onEscape = vi.fn();
    const { input, mock } = await mount({ saveOnWindowBlur: true, onSaved, onEscape });
    fireEvent.blur(window);
    expect(onEscape).toHaveBeenCalledTimes(1);
    await userEvent.type(input, "one");
    fireEvent.blur(window);
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ stay: false }));
    expect(mock.calls.filter((c) => c.url === "/api/tasks")).toHaveLength(1);
  });

  test("dumpPreview false keeps a multi-line paste out of the preview", async () => {
    const { input } = await mount({ dumpPreview: false });
    fireEvent.paste(input, { clipboardData: { getData: () => "one\ntwo" } });
    expect(screen.queryByText("Add 2 tasks?")).not.toBeInTheDocument();
  });
});

describe("QuickAdd project suggestions", () => {
  const PAGE = makeProject({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1", name: "Pricing Page" });
  const APP = makeProject({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2", name: "Mobile App" });
  const GONE = makeProject({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3", name: "Old Pricing", archived: true });

  const mount = async (props: React.ComponentProps<typeof QuickAdd> = {}) => {
    const view = renderWorkspace(<QuickAdd {...props} />, emptyWorkspace({ projects: [PAGE, APP, GONE] }));
    const input = await screen.findByRole("combobox", { name: "New task" });
    await userEvent.type(input, "Hi #m");
    await screen.findByRole("option", { name: "Mobile App" });
    await userEvent.clear(input);
    view.mock.respondWith("/api/tasks", makeTask({ id: N1, title: "Draft FAQ", projectId: PAGE.id }));
    return { ...view, input };
  };
  const options = () => screen.queryAllByRole("option").map((o) => o.textContent);

  test("typing # lists active projects, and any part of a name narrows them", async () => {
    const { input } = await mount();
    expect(input).toHaveAttribute("aria-expanded", "false");
    await userEvent.type(input, "Draft FAQ #");
    expect(options()).toEqual(["Pricing Page", "Mobile App"]);
    await userEvent.type(input, "page");
    expect(options()).toEqual(["Pricing Page"]);
    expect(input).toHaveAttribute("aria-expanded", "true");
    expect(input).toHaveAttribute("aria-controls", screen.getByRole("listbox", { name: "Projects" }).id);
    expect(input).toHaveAttribute("aria-activedescendant", screen.getByRole("option").id);
  });

  test("Enter chooses, a second Enter saves to that project", async () => {
    const { mock, input } = await mount();
    await userEvent.type(input, "Draft FAQ #pri{Enter}");
    expect(input).toHaveValue("Draft FAQ #Pricing Page ");
    expect(options()).toEqual([]);
    expect(mock.calls).toHaveLength(0);
    await userEvent.type(input, "30m{Enter}");
    await waitFor(() => expect(mock.calls).toHaveLength(1));
    expect(mock.calls[0].body).toMatchObject({ text: "Draft FAQ #Pricing Page 30m", projectId: PAGE.id });
  });

  test("arrows move and wrap, Tab chooses and stays in the field", async () => {
    const { input } = await mount();
    await userEvent.type(input, "Fix #{ArrowDown}");
    expect(screen.getByRole("option", { name: "Mobile App" })).toHaveAttribute("aria-selected", "true");
    await userEvent.type(input, "{ArrowDown}");
    expect(screen.getByRole("option", { name: "Pricing Page" })).toHaveAttribute("aria-selected", "true");
    await userEvent.type(input, "{ArrowUp}{Tab}");
    expect(input).toHaveValue("Fix #Mobile App ");
    expect(input).toHaveFocus();
  });

  test("choosing in the middle of a line puts the caret after the name at once", async () => {
    const { input } = await mount();
    await userEvent.type(input, "Fix # today");
    await userEvent.type(input, "mob", { initialSelectionStart: 5, initialSelectionEnd: 5 });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input).toHaveValue("Fix #Mobile App today");
    expect((input as HTMLInputElement).selectionStart).toBe("Fix #Mobile App ".length);
  });

  test("a click chooses", async () => {
    const { input } = await mount();
    await userEvent.type(input, "Fix #");
    await userEvent.click(screen.getByRole("option", { name: "Mobile App" }));
    expect(input).toHaveValue("Fix #Mobile App ");
    expect(input).toHaveFocus();
  });

  test("Esc closes the list and nothing else; then the name makes a new project", async () => {
    const onEscape = vi.fn();
    const { mock, input } = await mount({ onEscape });
    await userEvent.type(input, "Draft #pri{Escape}");
    expect(options()).toEqual([]);
    expect(onEscape).not.toHaveBeenCalled();
    expect(input).toHaveValue("Draft #pri");
    expect(screen.getByText("New project: pri")).toBeInTheDocument();
    await userEvent.type(input, "{Enter}");
    await waitFor(() => expect(mock.calls).toHaveLength(1));
    expect(mock.calls[0].body).toMatchObject({ text: "Draft #pri" });
  });

  test("an unknown name suggests nothing, so Enter saves at once", async () => {
    const { mock, input } = await mount();
    await userEvent.type(input, "Plan #holiday{Enter}");
    await waitFor(() => expect(mock.calls).toHaveLength(1));
  });
});
