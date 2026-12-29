import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import InboxPage from "@/app/inbox/page";
import UpcomingPage from "@/app/upcoming/page";
import KeyboardShortcuts from "@/components/KeyboardShortcuts";
import Today from "@/components/Today";
import ProjectList from "@/components/kanban/ProjectList";
import { addDays, toISODate } from "@/lib/parse";
import { useTasks } from "@/lib/store-context";
import type { Task, TimeEntry } from "@/lib/types";
import { emptyWorkspace, makeProject, makeStages, makeTask, renderWorkspace } from "./harness";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const today = toISODate(new Date());
const project = makeProject();
const stages = makeStages(project.id);
const [A, B, C, D] = ["a", "b", "c", "d"].map((x) => `${x.repeat(8)}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`);

const four = (over: Partial<Task> = {}) =>
  [A, B, C, D].map((id, i) =>
    makeTask({ id, title: `Task ${i + 1}`, scheduled: today, sortOrder: i, boardOrder: i, ...over }),
  );

const row = (id: string) => document.querySelector<HTMLElement>(`[data-task-id="${id}"]`);
const order = () => [...document.querySelectorAll("[data-task-id]")].map((r) => r.getAttribute("data-task-id"));
const box = (id: string) => within(row(id)!).getAllByRole("checkbox")[0];
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
/** Long enough for the save to come back, well inside the hold. */
const SAVED = 250;
const GONE = { timeout: 2500 };

let api: ReturnType<typeof useTasks>;
function Grab() {
  const value = useTasks();
  // eslint-disable-next-line react-hooks/globals
  api = value;
  return null;
}

async function mount(ui: React.ReactNode, tasks: Task[], extra = {}) {
  const view = renderWorkspace(
    <>
      <Grab />
      {ui}
      <KeyboardShortcuts />
    </>,
    emptyWorkspace({ tasks, projects: [project], stages, ...extra }),
  );
  for (const t of tasks) {
    const stageId = t.stageId ? stages[3].id : undefined;
    const done = { ...t, status: "done", completedAt: new Date().toISOString(), stageId, boardOrder: 0 };
    view.mock.respondWith(`${t.id}/complete`, { task: done, next: null });
    view.mock.respondWith(`${t.id}/reopen`, t);
  }
  await waitFor(() => expect(row(tasks[0].id)).not.toBeNull());
  return view;
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

describe("a ticked row keeps its place for a moment", () => {
  test.each([
    ["Today", <Today key="t" />, four()],
    ["Inbox", <InboxPage key="i" />, four({ scheduled: null })],
    ["Next 7 days", <UpcomingPage key="u" />, four({ scheduled: addDays(today, 2) }).slice(0, 3)],
  ])("%s: saved at once, ticked in place, then gone", async (_name, ui, tasks) => {
    const { mock } = await mount(ui, tasks);
    const before = order();
    fireEvent.click(box(B));
    expect(mock.calls.some((c) => c.url === `/api/tasks/${B}/complete`)).toBe(true);
    await wait(SAVED);
    expect(api.tasks.find((t) => t.id === B)!.status).toBe("done");
    expect(order()).toEqual(before);
    expect(box(B)).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(row(B)).toBeNull(), GONE);
  });

  test("a project list keeps the row in its column, then moves it to Done", async () => {
    await mount(<ProjectList project={project} todayISO={today} />, four({ projectId: project.id, stageId: stages[0].id }));
    const before = order();
    fireEvent.click(box(B));
    await wait(SAVED);
    expect(order()).toEqual(before);
    expect(box(B)).toHaveAttribute("aria-checked", "true");
    const done = document.querySelector<HTMLElement>(`[aria-labelledby="list-stage-${stages[3].id}"]`)!;
    await waitFor(() => expect(done.contains(row(B))).toBe(true), GONE);
  });

  test("Up next holds too, even when its own timer stops", async () => {
    const running = { id: "e1", taskId: C, startedAt: new Date().toISOString(), createdAt: new Date().toISOString() } as TimeEntry;
    const { mock } = await mount(<Today />, four(), { running, timeEntries: [running] });
    await waitFor(() => expect(screen.getByTestId("up-next")).toHaveAttribute("data-task-id", C));
    mock.respondWith("/api/time-entries", { entries: [], running: null });
    fireEvent.click(box(C));
    await wait(SAVED);
    expect(api.running).toBeNull();
    expect(screen.getByTestId("up-next")).toHaveAttribute("data-task-id", C);
    expect(box(C)).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(screen.getByTestId("up-next")).toHaveAttribute("data-task-id", A), GONE);
  });

  test("the day's numbers do not wait", async () => {
    await mount(<UpcomingPage />, four({ scheduled: addDays(today, 2) }).slice(0, 3));
    expect(screen.getByText("3 tasks, 1h 30m planned.")).toBeInTheDocument();
    fireEvent.click(box(B));
    expect(await screen.findByText("2 tasks, 1h planned.")).toBeInTheDocument();
    expect(row(B)).not.toBeNull();
  });

  test("undo during the hold leaves the task open where it was", async () => {
    await mount(<InboxPage />, four({ scheduled: null }));
    const before = order();
    fireEvent.click(box(B));
    await waitFor(() => expect(api.undoOffer).not.toBeNull());
    await act(async () => void (await api.undo()));
    expect(box(B)).toHaveAttribute("aria-checked", "false");
    await wait(1200);
    expect(order()).toEqual(before);
  });

  test("a save that fails unticks the row", async () => {
    const { mock } = await mount(<InboxPage />, four({ scheduled: null }));
    mock.failNext(`${B}/complete`);
    fireEvent.click(box(B));
    await waitFor(() => expect(box(B)).toHaveAttribute("aria-checked", "false"));
  });

  test("x then j or k goes to the neighbour during the hold, and skips rows on their way out", async () => {
    await mount(<InboxPage />, four({ scheduled: null }));
    const [first, second, third, fourth] = order();
    await userEvent.keyboard("jjx");
    await userEvent.keyboard("j");
    expect(row(third!)).toHaveAttribute("data-kbd-selected", "true");
    await userEvent.keyboard("xk");
    expect(row(first!)).toHaveAttribute("data-kbd-selected", "true");
    await userEvent.keyboard("j");
    expect(row(fourth!)).toHaveAttribute("data-kbd-selected", "true");
    await waitFor(() => expect(row(second!)).toBeNull(), GONE);
    await waitFor(() => expect(row(third!)).toBeNull(), GONE);
  });

  test("x, then j after the row has left, still goes to the neighbour", async () => {
    await mount(<InboxPage />, four({ scheduled: null }));
    const [, second, third] = order();
    await userEvent.keyboard("jjx");
    await waitFor(() => expect(row(second!)).toBeNull(), GONE);
    await userEvent.keyboard("j");
    expect(row(third!)).toHaveAttribute("data-kbd-selected", "true");
  });

  test("holding x down ticks once", async () => {
    await mount(<InboxPage />, four({ scheduled: null }));
    await userEvent.keyboard("j");
    const id = order()[0]!;
    fireEvent.keyDown(document.body, { key: "x" });
    fireEvent.keyDown(document.body, { key: "x", repeat: true });
    await wait(SAVED);
    expect(api.tasks.find((t) => t.id === id)!.status).toBe("done");
  });
});
