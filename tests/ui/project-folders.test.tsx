import { act, createEvent, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ProjectTree from "@/components/sidebar/ProjectTree";
import UndoBar from "@/components/ui/UndoBar";
import type { Folder } from "@/lib/types";
import { emptyWorkspace, makeProject, renderWorkspace } from "./harness";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn() }),
}));

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
});

const at = "2026-03-01T09:00:00.000Z";
const work: Folder = { id: "f1", name: "Work", sortOrder: 0, createdAt: at };
const home: Folder = { id: "f2", name: "Home", sortOrder: 1, createdAt: at };
const alpha = makeProject({ id: "p1", name: "Alpha" });
const beta = makeProject({ id: "p2", name: "Beta", folderId: "f1", sortOrder: 1 });
const old = makeProject({ id: "p3", name: "Old", folderId: "f1", archived: true, sortOrder: 2 });

async function setup() {
  const view = renderWorkspace(
    <>
      <ProjectTree />
      <UndoBar />
    </>,
    emptyWorkspace({ projects: [alpha, beta, old], folders: [work, home] }),
  );
  await screen.findByRole("button", { name: "Work" });
  return view;
}

/** The drag of one project, as the browser hands it to each event. */
const dragging = (id: string) => ({
  dataTransfer: { types: ["application/x-doem-project"], getData: () => id, dropEffect: "none" },
});
/** jsdom has no DragEvent, so where the pointer went has to be added by hand. */
function leave(from: Element, to: Element) {
  const event = createEvent.dragLeave(from);
  Object.defineProperty(event, "relatedTarget", { value: to });
  fireEvent(from, event);
}
const block = (name: string) =>
  screen.getByRole("button", { name }).closest<HTMLElement>('[data-part="folder"]')!;

describe("Folder drop area", () => {
  it("takes a project dropped on the Drag projects here hint", async () => {
    const { mock } = await setup();
    const hint = screen.getByText("Drag projects here");
    fireEvent.dragOver(hint, dragging("p1"));
    expect(block("Home").className).toContain("ring-accent");
    fireEvent.drop(hint, dragging("p1"));
    expect(block("Home").className).not.toContain("ring-accent");
    await waitFor(() =>
      expect(mock.calls).toEqual([{ url: "/api/projects/p1", method: "PATCH", body: { folderId: "f2" } }]),
    );
  });

  it("takes a project dropped on one already inside", async () => {
    const { mock } = await setup();
    fireEvent.drop(screen.getByRole("link", { name: /Beta/ }), dragging("p1"));
    await waitFor(() => expect(mock.calls[0]?.body).toEqual({ folderId: "f1" }));
  });

  it("keeps its outline while the drag crosses what is inside, and drops it on the way out", async () => {
    await setup();
    const folder = block("Work");
    const inside = screen.getByRole("link", { name: /Beta/ });
    fireEvent.dragOver(inside, dragging("p1"));
    leave(inside, screen.getByRole("button", { name: "Work" }));
    expect(folder.className).toContain("ring-accent");
    leave(inside, document.body);
    expect(folder.className).not.toContain("ring-accent");
  });
});

describe("Undo for folder changes", () => {
  const undo = () => fireEvent.click(screen.getByRole("button", { name: "Undo" }));

  it("moving a project into a folder names both, and Undo takes it out again", async () => {
    const { mock } = await setup();
    fireEvent.drop(screen.getByRole("button", { name: "Work" }), dragging("p1"));
    expect(await screen.findByText("Moved “Alpha” to Work")).toBeInTheDocument();
    undo();
    await waitFor(() => expect(mock.calls[1]).toEqual({ url: "/api/projects/p1", method: "PATCH", body: { folderId: "" } }));
  });

  it("taking a project out of its folder can be undone", async () => {
    const { mock } = await setup();
    fireEvent.drop(screen.getByText("Projects"), dragging("p2"));
    expect(await screen.findByText("Moved “Beta” out of Work")).toBeInTheDocument();
    undo();
    await waitFor(() => expect(mock.calls[1]?.body).toEqual({ folderId: "f1" }));
  });

  it("offers nothing when the move didn't save", async () => {
    const { mock } = await setup();
    // updateProject reads the projects from a ref that an effect fills after that paint.
    // Without it there is no Undo even for a save that worked.
    await act(async () => {});
    mock.failNext("/api/projects/p1");
    fireEvent.drop(screen.getByRole("button", { name: "Work" }), dragging("p1"));
    await waitFor(() => expect(mock.calls).toHaveLength(1));
    await waitFor(() => expect(block("Work").contains(screen.getByRole("link", { name: /Alpha/ }))).toBe(false));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("deleting a folder can be undone: same place, same projects, archived ones too", async () => {
    const { mock } = await setup();
    fireEvent.click(screen.getByRole("button", { name: "Delete folder Work" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete Work" }));
    expect(await screen.findByText("Deleted folder “Work”")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Work" })).toBeNull();
    mock.respondNext("/api/folders/f1", work, "PUT");
    undo();
    expect(await screen.findByRole("button", { name: "Work" })).toBeInTheDocument();
    expect(mock.calls[1]).toEqual({
      url: "/api/folders/f1",
      method: "PUT",
      body: { name: "Work", sortOrder: 0, projectIds: ["p2", "p3"] },
    });
    expect(block("Work").contains(screen.getByRole("link", { name: /Beta/ }))).toBe(true);
    const names = [...document.querySelectorAll('[data-part="folder-row"]')].map((r) => r.textContent);
    expect(names).toEqual(["Work", "Home"]);
  });
});
