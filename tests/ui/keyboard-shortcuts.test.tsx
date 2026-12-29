import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import KeyboardShortcuts from "@/components/KeyboardShortcuts";
import TaskRow from "@/components/TaskRow";
import CarriedOver from "@/components/today/CarriedOver";
import { addDays, toISODate } from "@/lib/parse";
import { useTasks } from "@/lib/store-context";
import type { Task } from "@/lib/types";
import { emptyWorkspace, makeTask, renderWorkspace } from "./harness";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

function Probe() {
  return <output data-testid="open-id">{useTasks().openTaskId ?? ""}</output>;
}

const A = makeTask({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", title: "First task", sortOrder: 0 });
const B = makeTask({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", title: "Second task", sortOrder: 1 });
const TODAY = toISODate(new Date());

const rect = (r: Partial<DOMRect>): DOMRect =>
  ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => {}, ...r }) as DOMRect;

function setup() {
  const ws = emptyWorkspace({ tasks: [A, B] });
  const view = renderWorkspace(
    <>
      <input id="doem-quick-add" aria-label="Quick add" />
      <ul>
        <TaskRow task={A} todayISO={TODAY} />
        <TaskRow task={B} todayISO={TODAY} />
      </ul>
      <KeyboardShortcuts />
      <Probe />
    </>,
    ws,
  );
  return view;
}

const C = makeTask({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", title: "Third task", sortOrder: 2 });

/** A list that drops finished tasks, the way Today and the Inbox do. */
function OpenTasks() {
  const { tasks } = useTasks();
  return (
    <ul>
      {tasks
        .filter((t) => t.status === "open")
        .map((t) => (
          <TaskRow key={t.id} task={t} todayISO={TODAY} />
        ))}
    </ul>
  );
}

function setupList() {
  return renderWorkspace(
    <>
      <OpenTasks />
      <KeyboardShortcuts />
    </>,
    emptyWorkspace({ tasks: [A, B, C] }),
  );
}

/** A list that drops a task once its day no longer fits, as Today and Carried over do. */
function DatedTasks({ keep }: { keep: (day: string) => boolean }) {
  const { tasks } = useTasks();
  return (
    <ul>
      {tasks
        .filter((t) => t.status === "open" && keep(t.scheduled!))
        .map((t) => (
          <TaskRow key={t.id} task={t} todayISO={TODAY} />
        ))}
    </ul>
  );
}

function setupDated(day: string, keep: (day: string) => boolean) {
  return renderWorkspace(
    <>
      <DatedTasks keep={keep} />
      <KeyboardShortcuts />
    </>,
    emptyWorkspace({ tasks: [A, B, C].map((t) => ({ ...t, scheduled: day })) }),
  );
}

/** Open tasks in plain lists, one above the other. */
function Lists({ by }: { by: ((task: Task) => boolean)[] }) {
  const open = useTasks().tasks.filter((t) => t.status === "open");
  return (
    <>
      {by.map((keep, i) => (
        <ul key={i}>
          {open.filter(keep).map((t) => (
            <TaskRow key={t.id} task={t} todayISO={TODAY} />
          ))}
        </ul>
      ))}
    </>
  );
}

const D = makeTask({ id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", title: "Task for today", scheduled: TODAY });
const [OLD_A, OLD_B, OLD_C] = [A, B, C].map((t) => ({ ...t, scheduled: addDays(TODAY, -1) }));

/** Today: the day's own list above the real Carried over. A high priority task stands above, as Up next does. */
function TodayLists() {
  const open = useTasks().tasks.filter((t) => t.status === "open");
  const above = (t: Task) => t.scheduled === TODAY || t.priority === 1;
  return (
    <>
      <Lists by={[above]} />
      <CarriedOver tasks={open.filter((t) => !above(t))} todayISO={TODAY} />
    </>
  );
}

/** Opens Carried over and marks one of its tasks with j. */
async function markCarried(task: Task) {
  const view = renderWorkspace(
    <>
      <TodayLists />
      <KeyboardShortcuts />
    </>,
    emptyWorkspace({ tasks: [D, OLD_A, OLD_B, OLD_C] }),
  );
  await userEvent.click(await screen.findByRole("button", { name: "Carried over, 3" }));
  for (let i = 0; i < 4 && !li(task.id).hasAttribute("data-kbd-selected"); i++) await userEvent.keyboard("j");
  expect(li(task.id)).toHaveAttribute("data-kbd-selected", "true");
  return view;
}

const inCarriedOver = (id: string) => document.getElementById("carried-over-list")!.contains(li(id));

/** y on a carried-over task, then wait until today's list has it. */
async function moveToToday(task: Task) {
  const { mock } = await markCarried(task);
  mock.respondWith("/api/tasks/reschedule", [{ ...task, scheduled: TODAY }]);
  await userEvent.keyboard("y");
  await waitFor(() => expect(inCarriedOver(task.id)).toBe(false));
  expect(li(task.id)).toBeInTheDocument();
}

/** jsdom never matches :focus-visible, so treat any focus as visible. */
function showFocus() {
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
    return matches.call(this, selector === ":focus-visible" ? ":focus" : selector);
  });
}

const li = (id: string) => document.querySelector(`[data-task-id="${id}"]`) as HTMLElement;

/** A menu closes at once if it cannot measure its button. */
function stubMenuRects() {
  Element.prototype.getBoundingClientRect = vi.fn(function (this: Element) {
    if (this.getAttribute("aria-haspopup") === "menu")
      return rect({ top: 100, bottom: 136, left: 20, right: 56, width: 36, height: 36 });
    return rect({});
  }) as unknown as typeof Element.prototype.getBoundingClientRect;
}

function TaskCount() {
  return <p>{useTasks().tasks.length} tasks</p>;
}

describe("KeyboardShortcuts", () => {
  beforeEach(() => {
    Element.prototype.getBoundingClientRect = vi.fn(() => rect({})) as unknown as typeof Element.prototype.getBoundingClientRect;
    Element.prototype.scrollIntoView = vi.fn();
  });

  test("j selects the first row, k moves back", async () => {
    setup();
    await screen.findByText("First task");
    await userEvent.keyboard("j");
    expect(li(A.id)).toHaveAttribute("data-kbd-selected", "true");
    await userEvent.keyboard("j");
    expect(li(A.id)).not.toHaveAttribute("data-kbd-selected");
    expect(li(B.id)).toHaveAttribute("data-kbd-selected", "true");
    await userEvent.keyboard("k");
    expect(li(A.id)).toHaveAttribute("data-kbd-selected", "true");
  });

  test("keys are ignored while an input has focus", async () => {
    setup();
    await screen.findByText("First task");
    await userEvent.click(screen.getByLabelText("Quick add"));
    await userEvent.keyboard("j");
    expect(document.querySelector("[data-kbd-selected]")).toBeNull();
  });

  test("modifier chords are ignored", async () => {
    setup();
    await screen.findByText("First task");
    await userEvent.keyboard("{Meta>}j{/Meta}");
    expect(document.querySelector("[data-kbd-selected]")).toBeNull();
  });

  test("x completes the selected task", async () => {
    const { mock } = setup();
    await screen.findByText("First task");
    mock.respondWith("/complete", { task: { ...A, status: "done" }, next: null });
    await userEvent.keyboard("jx");
    await waitFor(() => expect(mock.calls.some((c) => c.url.includes(`${A.id}/complete`))).toBe(true));
  });

  test("t reschedules to tomorrow", async () => {
    const { mock } = setup();
    await screen.findByText("First task");
    await userEvent.keyboard("jt");
    await waitFor(() =>
      expect(JSON.stringify(mock.calls)).toContain(addDays(TODAY, 1)),
    );
  });

  test("d opens the list of days and moves nothing", async () => {
    stubMenuRects();
    const { mock } = setup();
    await screen.findByText("First task");
    await userEvent.keyboard("jd");
    expect(screen.getByRole("menu", { name: "Move to another day" })).toBeInTheDocument();
    expect(mock.calls).toEqual([]);
  });

  test("a day chosen after d moves the task there", async () => {
    stubMenuRects();
    const { mock } = setup();
    await screen.findByText("First task");
    mock.respondWith("/api/tasks/reschedule", [{ ...A, scheduled: addDays(TODAY, 1) }]);
    await userEvent.keyboard("jd");
    expect(mock.calls).toEqual([]);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(mock.calls).toHaveLength(1));
    expect(mock.calls[0]).toMatchObject({
      method: "POST",
      url: "/api/tasks/reschedule",
      body: { ids: [A.id], day: addDays(TODAY, 1) },
    });
  });

  test("d opens the task when it has no day button", async () => {
    renderWorkspace(
      <>
        <ul>
          <li data-task-id={A.id}>Only text</li>
        </ul>
        <KeyboardShortcuts />
        <Probe />
        <TaskCount />
      </>,
      emptyWorkspace({ tasks: [A] }),
    );
    await screen.findByText("1 tasks");
    fireEvent.mouseMove(screen.getByText("Only text"));
    await userEvent.keyboard("d");
    expect(screen.getByTestId("open-id")).toHaveTextContent(A.id);
  });

  test("e opens the task panel", async () => {
    setup();
    await screen.findByText("First task");
    await userEvent.keyboard("je");
    expect(screen.getByTestId("open-id")).toHaveTextContent(A.id);
  });

  test("Backspace trashes and moves the selection", async () => {
    const { mock } = setup();
    await screen.findByText("First task");
    await userEvent.keyboard("j{Backspace}");
    await waitFor(() => expect(mock.calls.some((c) => c.url.includes(A.id))).toBe(true));
    await waitFor(() => expect(li(B.id)).toHaveAttribute("data-kbd-selected", "true"));
  });

  test("Backspace trashes the task under the pointer, with no j or k first", async () => {
    const { mock } = setup();
    await screen.findByText("First task");
    fireEvent.mouseMove(screen.getByText("Second task"));
    expect(li(B.id)).toHaveAttribute("data-kbd-selected", "hover");
    await userEvent.keyboard("{Backspace}");
    await waitFor(() => expect(mock.calls.some((c) => c.url.includes(B.id))).toBe(true));
    expect(mock.calls.some((c) => c.url.includes(A.id))).toBe(false);
    // The mark does not jump to a neighbour the pointer never touched.
    expect(document.querySelector("[data-kbd-selected]")).toBeNull();
  });

  test("moving the pointer off a task drops it as the target", async () => {
    const { mock } = setup();
    await screen.findByText("First task");
    fireEvent.mouseMove(screen.getByText("Second task"));
    fireEvent.mouseMove(document.body);
    await userEvent.keyboard("{Backspace}");
    expect(mock.calls.some((c) => c.url.includes(B.id))).toBe(false);
  });

  test("a keyboard selection survives the pointer moving over empty space", async () => {
    setup();
    await screen.findByText("First task");
    await userEvent.keyboard("j");
    fireEvent.mouseMove(document.body);
    expect(li(A.id)).toHaveAttribute("data-kbd-selected", "true");
  });

  test("Backspace trashes the task open in the panel", async () => {
    const { mock } = setup();
    await screen.findByText("First task");
    await userEvent.keyboard("je");
    expect(screen.getByTestId("open-id")).toHaveTextContent(A.id);
    const panel = document.createElement("div");
    panel.setAttribute("role", "dialog");
    document.body.appendChild(panel);
    try {
      await userEvent.keyboard("{Backspace}");
      await waitFor(() => expect(mock.calls.some((c) => c.url.includes(A.id))).toBe(true));
      expect(screen.getByTestId("open-id")).toHaveTextContent("");
    } finally {
      panel.remove();
    }
  });

  test("arrow keys move like j and k, Escape clears", async () => {
    setup();
    await screen.findByText("First task");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(li(B.id)).toHaveAttribute("data-kbd-selected", "true");
    await userEvent.keyboard("{ArrowUp}");
    expect(li(A.id)).toHaveAttribute("data-kbd-selected", "true");
    await userEvent.keyboard("{Escape}");
    expect(document.querySelector("[data-kbd-selected]")).toBeNull();
  });

  test("1 sets high priority, y moves to today", async () => {
    const { mock } = setup();
    await screen.findByText("First task");
    await userEvent.keyboard("j1");
    await waitFor(() => expect(JSON.stringify(mock.calls)).toContain('"priority":1'));
    await userEvent.keyboard("y");
    await waitFor(() => expect(JSON.stringify(mock.calls)).toContain(TODAY));
  });

  test("f starts a focus session on the selected task", async () => {
    const { mock } = setup();
    await screen.findByText("First task");
    await userEvent.keyboard("jf");
    await waitFor(() => expect(mock.calls.some((c) => c.url.includes("/api/time-entries"))).toBe(true));
    expect(JSON.stringify(mock.calls.filter((c) => c.url.includes("/api/time-entries")))).toContain(A.id);
  });

  test("f inside an input does nothing", async () => {
    const { mock } = setup();
    await screen.findByText("First task");
    await userEvent.keyboard("j");
    await userEvent.click(screen.getByLabelText("Quick add"));
    await userEvent.keyboard("f");
    expect(mock.calls.some((c) => c.url.includes("/api/time-entries"))).toBe(false);
  });

  test("? opens the sheet", async () => {
    setup();
    await screen.findByText("First task");
    await userEvent.keyboard("?");
    expect(await screen.findByText("Keyboard shortcuts")).toBeInTheDocument();
  });

  test("/ focuses quick add without typing it", async () => {
    setup();
    await screen.findByText("First task");
    await userEvent.keyboard("/");
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById("doem-quick-add")));
    expect((document.activeElement as HTMLInputElement).value).toBe("");
  });

  test("x, j, x finishes the next task after the first one leaves the list", async () => {
    const { mock } = setupList();
    await screen.findByText("First task");
    for (const t of [A, B, C]) {
      mock.respondWith(`${t.id}/complete`, { task: { ...t, status: "done" }, next: null });
    }
    await userEvent.keyboard("jj");
    expect(li(B.id)).toHaveAttribute("data-kbd-selected", "true");
    await userEvent.keyboard("x");
    await waitFor(() => expect(li(B.id)).toBeNull());
    await userEvent.keyboard("j");
    expect(li(C.id)).toHaveAttribute("data-kbd-selected", "true");
    await userEvent.keyboard("x");
    await waitFor(() => expect(li(C.id)).toBeNull());
    expect(li(A.id)).not.toBeNull();
    // Nothing is left below, so j goes to the closest task above.
    await userEvent.keyboard("j");
    expect(li(A.id)).toHaveAttribute("data-kbd-selected", "true");
  });

  test("keys act on the task with keyboard focus, not the one under the pointer", async () => {
    showFocus();
    const { mock } = setupList();
    await screen.findByText("First task");
    fireEvent.mouseMove(screen.getByText("Third task"));
    while (!li(A.id).contains(document.activeElement)) await userEvent.tab();
    expect(li(A.id)).toHaveAttribute("data-kbd-selected", "true");
    fireEvent.mouseMove(screen.getByText("Second task"));
    expect(li(A.id)).toHaveAttribute("data-kbd-selected", "true");
    await userEvent.keyboard("{Backspace}");
    await waitFor(() => expect(mock.calls).toHaveLength(1));
    expect(mock.calls[0]).toMatchObject({ method: "DELETE", url: `/api/tasks/${A.id}` });
  });

  test("t, then j, goes to the neighbour", async () => {
    const { mock } = setupDated(TODAY, (day) => day === TODAY);
    await screen.findByText("First task");
    mock.respondWith("/api/tasks/reschedule", [{ ...B, scheduled: addDays(TODAY, 1) }]);
    await userEvent.keyboard("jjt");
    await waitFor(() => expect(li(B.id)).toBeNull());
    await userEvent.keyboard("j");
    expect(li(C.id)).toHaveAttribute("data-kbd-selected", "true");
  });

  test("y does the same", async () => {
    const { mock } = setupDated(addDays(TODAY, -1), (day) => day < TODAY);
    await screen.findByText("First task");
    mock.respondWith("/api/tasks/reschedule", [{ ...B, scheduled: TODAY }]);
    await userEvent.keyboard("jjy");
    await waitFor(() => expect(li(B.id)).toBeNull());
    await userEvent.keyboard("j");
    expect(li(C.id)).toHaveAttribute("data-kbd-selected", "true");
  });

  test("a day picked with d does the same", async () => {
    stubMenuRects();
    const { mock } = setupDated(TODAY, (day) => day === TODAY);
    await screen.findByText("First task");
    mock.respondWith("/api/tasks/reschedule", [{ ...B, scheduled: addDays(TODAY, 1) }]);
    await userEvent.keyboard("jjd");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(li(B.id)).toBeNull());
    await userEvent.keyboard("j");
    expect(li(C.id)).toHaveAttribute("data-kbd-selected", "true");
  });

  test("d keeps the place of a row picked by the pointer", async () => {
    stubMenuRects();
    // Focusing the day button then takes the row over from the pointer, as in a browser.
    showFocus();
    const { mock } = setupDated(TODAY, (day) => day === TODAY);
    await screen.findByText("First task");
    mock.respondWith("/api/tasks/reschedule", [{ ...B, scheduled: addDays(TODAY, 1) }]);
    fireEvent.mouseMove(screen.getByText("Second task"));
    expect(li(B.id)).toHaveAttribute("data-kbd-selected", "hover");
    await userEvent.keyboard("d");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(li(B.id)).toBeNull());
    await userEvent.keyboard("j");
    expect(li(C.id)).toHaveAttribute("data-kbd-selected", "true");
  });

  test("a priority key says what it did", async () => {
    setup();
    await screen.findByText("First task");
    const said = () => document.querySelector("[data-announcer]")!.textContent!.trim();
    await userEvent.keyboard("j1");
    await waitFor(() => expect(said()).toBe("“First task” is now high priority."));
    await userEvent.keyboard("2");
    await waitFor(() => expect(said()).toBe("“First task” is now medium priority."));
    await userEvent.keyboard("3");
    await waitFor(() => expect(said()).toBe("“First task” is now low priority."));
    await userEvent.keyboard("0");
    await waitFor(() => expect(said()).toBe("“First task” has no priority now."));
  });

  test("a priority that did not save is not announced", async () => {
    function Failure() {
      return <p>{useTasks().error}</p>;
    }
    const { mock } = renderWorkspace(
      <>
        <ul>
          <TaskRow task={A} todayISO={TODAY} />
        </ul>
        <KeyboardShortcuts />
        <Failure />
      </>,
      emptyWorkspace({ tasks: [A] }),
    );
    await screen.findByText("First task");
    await userEvent.keyboard("j");
    mock.failNext(`/api/tasks/${A.id}`);
    await userEvent.keyboard("1");
    await screen.findByText("That didn't save");
    expect(document.querySelector("[data-announcer]")).not.toHaveTextContent("priority");
  });

  test("y in Carried over, then j, goes to the next carried-over task", async () => {
    await moveToToday(OLD_B);
    expect(document.querySelector("[data-kbd-selected]")).toBeNull();
    await userEvent.keyboard("j");
    expect(li(C.id)).toHaveAttribute("data-kbd-selected", "true");
  });

  test("y in Carried over, then k, goes to the one before", async () => {
    await moveToToday(OLD_B);
    await userEvent.keyboard("k");
    expect(li(A.id)).toHaveAttribute("data-kbd-selected", "true");
  });

  test("y on the last carried-over task, then j, goes to the closest one above", async () => {
    await moveToToday(OLD_C);
    await userEvent.keyboard("j");
    expect(li(B.id)).toHaveAttribute("data-kbd-selected", "true");
  });

  test("a task moved between two other lists keeps the mark", async () => {
    const tomorrow = addDays(TODAY, 1);
    const tasks = [{ ...A, scheduled: TODAY }, { ...B, scheduled: TODAY }, { ...C, scheduled: tomorrow }];
    const { mock } = renderWorkspace(
      <>
        <Lists by={[(t) => t.scheduled === TODAY, (t) => t.scheduled === tomorrow]} />
        <KeyboardShortcuts />
      </>,
      emptyWorkspace({ tasks }),
    );
    await screen.findByText("First task");
    const [first, second] = screen.getAllByRole("list");
    mock.respondWith("/api/tasks/reschedule", [{ ...A, scheduled: tomorrow }]);
    await userEvent.keyboard("jt");
    await waitFor(() => expect(second).toContainElement(li(A.id)));
    expect(first).not.toContainElement(li(A.id));
    await waitFor(() => expect(li(A.id)).toHaveAttribute("data-kbd-selected", "true"));
    await userEvent.keyboard("j");
    expect(li(C.id)).toHaveAttribute("data-kbd-selected", "true");
  });

  test("a carried-over task that becomes Up next keeps the mark", async () => {
    const { mock } = await markCarried(OLD_B);
    mock.failNext("/api/tasks/reschedule");
    await userEvent.keyboard("t");
    await waitFor(() => expect(mock.calls).toHaveLength(1));
    await userEvent.keyboard("1");
    await waitFor(() => expect(inCarriedOver(B.id)).toBe(false));
    await waitFor(() => expect(li(B.id)).toHaveAttribute("data-kbd-selected", "true"));
  });
});
