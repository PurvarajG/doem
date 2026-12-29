import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import GoneQuiet from "@/components/wrap/GoneQuiet";
import { useTasks } from "@/lib/store-context";
import { emptyWorkspace, makeProject, makeTask, renderWorkspace } from "./harness";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TODAY = "2026-03-10";
const tasks = [
  makeTask({ id: A, title: "Old one" }),
  makeTask({ id: B, title: "Older one", scheduled: null }),
];

function Offer() {
  const { undoOffer, undo } = useTasks();
  return (
    <button data-testid="offer" onClick={() => void undo()}>
      {undoOffer?.label ?? "none"}
    </button>
  );
}

const setup = (list = tasks) =>
  renderWorkspace(
    <>
      <GoneQuiet tasks={list} todayISO={TODAY} />
      <Offer />
    </>,
    emptyWorkspace({ tasks: list }));

/** The list as the page feeds it: once loaded, minus whatever has been touched. */
function Quiet() {
  const { ready, tasks: all } = useTasks();
  return ready ? <GoneQuiet tasks={all.filter((t) => !t.touchedAt)} todayISO={TODAY} /> : null;
}

describe("GoneQuiet", () => {
  it("reserves a full title line above decision controls in both groups", () => {
    const projectId = "99999999-9999-4999-8999-999999999999";
    const list = [
      makeTask({ id: A, title: "Sort sample notes", scheduled: TODAY }),
      makeTask({ id: B, title: "Review fixture draft", scheduled: null, projectId }),
    ];
    renderWorkspace(<GoneQuiet tasks={list} todayISO={TODAY} />, emptyWorkspace({ tasks: list, projects: [makeProject({ id: projectId })] }));
    for (const task of list) {
      const row = screen.getByRole("button", { name: task.title }).closest("li")!;
      const titleCell = screen.getByRole("button", { name: task.title }).parentElement!;
      const controls = row.querySelector('button[aria-label="Move to trash"]')!.parentElement!;
      expect(titleCell.className).toContain("[[data-density=comfortable]_&]:col-span-2");
      expect(controls.className).toContain("[[data-density=comfortable]_&]:col-start-2");
      expect(controls.className).toContain("[[data-density=comfortable]_&]:justify-end");
    }
  });

  it("renders the header and rows", () => {
    setup();
    expect(screen.getByText("Gone quiet")).toBeTruthy();
    expect(screen.getByText("Untouched for 14 days")).toBeTruthy();
    expect(screen.getByText("Old one")).toBeTruthy();
    expect(screen.getByText("Older one")).toBeTruthy();
  });

  it("Keep saves the task as it is, which is what marks it as looked at", async () => {
    const { mock } = setup();
    await act(async () => fireEvent.click(screen.getAllByRole("button", { name: "Keep" })[0]));
    expect(mock.calls).toEqual([{ url: `/api/tasks/${A}`, method: "PATCH", body: {} }]);
  });

  it("Push back a week moves a dated task's day, so it can't come back as carried over", async () => {
    const { mock } = setup();
    mock.respondNext("/api/tasks/reschedule", [makeTask({ id: A, scheduled: "2026-03-17" })], "POST");
    await act(async () =>
      fireEvent.click(screen.getAllByRole("button", { name: "Push back a week" })[0]),
    );
    await waitFor(() => expect(mock.calls).toHaveLength(1));
    expect(mock.calls[0]).toEqual({
      url: "/api/tasks/reschedule",
      method: "POST",
      body: { ids: [A], day: "2026-03-17" },
    });
  });

  it("Push back a week hides an undated task until then, and Undo brings it back", async () => {
    const { mock } = setup();
    await waitFor(() => expect(screen.getByTestId("offer").textContent).toBe("none"));
    await act(async () =>
      fireEvent.click(screen.getAllByRole("button", { name: "Push back a week" })[1]),
    );
    await waitFor(() => expect(screen.getByTestId("offer").textContent).toMatch(/^Hidden until /));
    expect(mock.calls[0].body).toEqual({ startOn: "2026-03-17" });
    await act(async () => fireEvent.click(screen.getByTestId("offer")));
    expect(mock.calls[1].body).toEqual({ startOn: null });
  });

  it("Move to trash sends the trash request", async () => {
    const { mock } = setup();
    await act(async () =>
      fireEvent.click(screen.getAllByRole("button", { name: "Move to trash" })[0]),
    );
    await waitFor(() => expect(mock.calls.some((c) => c.url.includes(`/api/tasks/${A}`))).toBe(true));
  });

  describe("project tasks with no day", () => {
    const P = "99999999-9999-4999-8999-999999999999";
    const idea = (n: number) =>
      makeTask({ id: `${n}0000000-0000-4000-8000-000000000000`, title: `Idea ${n}`, scheduled: null, projectId: P });
    const ideas = [1, 2, 3, 4, 5, 6, 7].map((n) => idea(n));
    const titles = () => screen.queryAllByText(/^Idea \d$/).map((e) => e.textContent);

    it("shows five at most, under their own line, and says how many there are", async () => {
      renderWorkspace(<Quiet />, emptyWorkspace({ tasks: [...tasks, ...ideas], projects: [makeProject({ id: P })] }));
      expect(await screen.findByText("In a project, with no day")).toBeTruthy();
      expect(screen.getByText("5 of 7")).toBeTruthy();
      expect(titles()).toEqual(["Idea 1", "Idea 2", "Idea 3", "Idea 4", "Idea 5"]);
      expect(screen.getAllByRole("button", { name: "Pick a day" })).toHaveLength(7);
      expect(screen.getByRole("heading", { name: "Gone quiet" }).nextElementSibling?.textContent).toBe("7");
    });

    it("dealing with one leaves four, not a new fifth", async () => {
      const { mock } = renderWorkspace(<Quiet />, emptyWorkspace({ tasks: ideas, projects: [makeProject({ id: P })] }));
      expect(await screen.findByText("5 of 7")).toBeTruthy();
      mock.respondNext(ideas[0].id, { ...ideas[0], touchedAt: "2026-03-10T09:00:00.000Z" }, "PATCH");
      fireEvent.click(screen.getAllByRole("button", { name: "Keep" })[0]);
      expect(await screen.findByText("4 of 6")).toBeTruthy();
      expect(titles()).toEqual(["Idea 2", "Idea 3", "Idea 4", "Idea 5"]);
    });

    it("an archived project's tasks stay put away", async () => {
      renderWorkspace(<Quiet />, emptyWorkspace({ tasks: ideas, projects: [makeProject({ id: P, archived: true })] }));
      expect(await screen.findByText("Nothing has gone quiet.")).toBeTruthy();
      expect(titles()).toEqual([]);
    });
  });

  it("shows a quiet line when empty or all kept", async () => {
    setup([]);
    expect(screen.getByText("Nothing has gone quiet.")).toBeTruthy();
  });
});
