import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WrapPage from "@/app/wrap/page";
import { useTasks } from "@/lib/store-context";
import { toISODate } from "@/lib/parse";
import { emptyWorkspace, makeTask, renderWorkspace } from "./harness";

let search = "";
const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/wrap",
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(search),
}));

const todayDay = new Date().getDay();
const otherDay = (todayDay + 3) % 7;

const todayISO = toISODate(new Date());

function Undo() {
  const { undoOffer, undo } = useTasks();
  return undoOffer ? <button onClick={() => void undo()}>{undoOffer.label}</button> : null;
}

function render(resetDay: number, finished = false) {
  const ws = emptyWorkspace();
  ws.trackingSettings = { ...ws.trackingSettings, weeklyResetDay: resetDay };
  const view = renderWorkspace(
    <>
      <WrapPage />
      <Undo />
    </>,
    ws,
  );
  view.mock.respondWith("/api/tasks/expire", []);
  if (finished) view.mock.respondWith("/api/day-reviews?from=", [{ day: todayISO, resetDoneAt: "2026-03-01T09:00:00.000Z" }]);
  return view;
}

describe("Wrap page", () => {
  beforeEach(() => {
    search = "";
    push.mockClear();
  });

  it("titles the window with what the page is", async () => {
    const day = render(otherDay);
    await screen.findByRole("heading", { name: /Wrap up/, level: 1 });
    // The page sets the title in an effect, which runs after the heading is drawn.
    await act(async () => {});
    expect(document.title).toBe("Wrap up · Doem");
    day.unmount();
    render(todayDay);
    await screen.findByRole("heading", { name: /Weekly reset/, level: 1 });
    await act(async () => {});
    expect(document.title).toBe("Weekly reset · Doem");
  });

  it("renders the four daily parts and no weekly section on a normal day", async () => {
    render(otherDay);
    expect(await screen.findByRole("heading", { name: /Wrap up/, level: 1 })).toBeTruthy();
    expect(screen.getAllByText("Nothing marked done today.")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Done today" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Tomorrow" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Estimates" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "How was today?" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Gone quiet" })).toBeNull();
    expect(screen.queryByText(/brain dump/i)).toBeNull();
    expect(screen.queryByLabelText("This week")).toBeNull();
    expect(screen.queryByRole("heading", { name: "The week ahead" })).toBeNull();
  });

  it("adds the weekly section with ?reset=1", async () => {
    search = "reset=1";
    render(otherDay);
    await screen.findByRole("heading", { name: "Gone quiet" });
    expect(screen.getByRole("heading", { name: "Inbox" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "The week ahead" })).toBeTruthy();
    expect(screen.getByText(/brain dump/i)).toBeTruthy();
    expect(screen.getByLabelText("This week")).toBeTruthy();
    expect(screen.getByText("Done")).toBeTruthy();
    expect(screen.getByText("Tracked")).toBeTruthy();
    expect(screen.getAllByText("Estimates").length).toBeGreaterThan(1);
  });

  it("adds the weekly section when today is the reset day", async () => {
    render(todayDay);
    await screen.findByRole("heading", { name: "Gone quiet" });
    expect(screen.getByLabelText("This week")).toBeTruthy();
  });

  it("is called Weekly reset on the reset day, and with ?reset=1 on any other", async () => {
    const first = render(todayDay);
    expect(await screen.findByRole("heading", { name: /^Weekly reset/, level: 1 })).toBeTruthy();
    first.unmount();
    search = "reset=1";
    render(otherDay);
    expect(await screen.findByRole("heading", { name: /^Weekly reset/, level: 1 })).toBeTruthy();
  });

  it("Finish the reset saves it for the day it began, goes to Today, and can be undone", async () => {
    const { mock } = render(todayDay);
    fireEvent.click(await screen.findByRole("button", { name: "Finish the reset" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    // Still the reset while Today loads, not a flash of the daily wrap.
    expect(screen.getByRole("heading", { name: /^Weekly reset/, level: 1 })).toBeTruthy();
    const saves = () => mock.calls.filter((c) => c.url === "/api/day-reviews");
    expect(saves()).toEqual([{ url: "/api/day-reviews", method: "PUT", body: { day: todayISO, resetDone: true } }]);
    fireEvent.click(screen.getByRole("button", { name: "Weekly reset finished" }));
    await waitFor(() => expect(saves()[1]?.body).toEqual({ day: todayISO, resetDone: false }));
  });

  it("stays on the page when finishing doesn't save", async () => {
    const { mock } = render(todayDay);
    const button = await screen.findByRole("button", { name: "Finish the reset" });
    mock.failNext("/api/day-reviews");
    fireEvent.click(button);
    await waitFor(() => expect(mock.calls.some((c) => c.url === "/api/day-reviews")).toBe(true));
    expect(push).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Finish the reset" })).toBeTruthy();
  });

  it("shows every row's choices without hovering", async () => {
    search = "reset=1";
    const old = { createdAt: "2026-01-01T09:00:00.000Z" };
    const { mock } = renderWorkspace(
      <WrapPage />,
      emptyWorkspace({
        tasks: [
          makeTask({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", title: "Leftover", scheduled: "2026-03-01", createdAt: new Date().toISOString() }),
          makeTask({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", title: "Loose", scheduled: null, createdAt: new Date().toISOString() }),
          makeTask({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", title: "Quiet", scheduled: null, projectId: "p", ...old }),
        ],
      }),
    );
    mock.respondWith("/api/tasks/expire", []);
    await screen.findByText("Leftover");
    expect(screen.getByRole("button", { name: "Later" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Today" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keep" })).toBeTruthy();
    expect(screen.queryAllByTestId("row-hover-cluster")).toHaveLength(0);
  });

  it("a quiet task leaves the list once it is kept", async () => {
    search = "reset=1";
    const quiet = makeTask({ title: "Old idea", scheduled: null, projectId: "p", createdAt: "2026-01-01T09:00:00.000Z" });
    const { mock } = renderWorkspace(<WrapPage />, emptyWorkspace({ tasks: [quiet] }));
    mock.respondWith("/api/tasks/expire", []);
    expect(await screen.findByText("Old idea")).toBeTruthy();
    mock.respondNext(`/api/tasks/${quiet.id}`, { ...quiet, touchedAt: new Date().toISOString() }, "PATCH");
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(await screen.findByText("Nothing has gone quiet.")).toBeTruthy();
  });

  it("a finished reset leaves the plain wrap for the evening", async () => {
    render(todayDay, true);
    expect(await screen.findByRole("heading", { name: /^Wrap up/, level: 1 })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Finish the reset" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Gone quiet" })).toBeNull();
  });
});
