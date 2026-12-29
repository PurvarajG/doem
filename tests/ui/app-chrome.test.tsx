import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppChrome, { useSidebarCollapsed } from "@/components/AppChrome";
import { useTasks } from "@/lib/store-context";
import { emptyWorkspace, makeTask, renderWorkspace } from "./harness";

let pathname = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn() }),
}));

let store: Map<string, string>;

beforeEach(() => {
  store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
});

afterEach(() => {
  pathname = "/";
  vi.unstubAllGlobals();
});

function Probe() {
  const [collapsed, setCollapsed] = useSidebarCollapsed();
  return (
    <button onClick={() => setCollapsed(!collapsed)}>{collapsed ? "collapsed" : "expanded"}</button>
  );
}

describe("useSidebarCollapsed", () => {
  it("defaults to expanded", () => {
    render(<Probe />);
    expect(screen.getByRole("button").textContent).toBe("expanded");
  });

  it("persists a collapse and survives a remount", () => {
    const first = render(<Probe />);
    act(() => screen.getByRole("button").click());
    expect(screen.getByRole("button").textContent).toBe("collapsed");
    expect(store.get("doem.sidebarCollapsed")).toBe("1");
    first.unmount();

    render(<Probe />);
    expect(screen.getByRole("button").textContent).toBe("collapsed");
  });

  it("falls back to expanded when storage throws", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    render(<Probe />);
    expect(screen.getByRole("button").textContent).toBe("expanded");
  });
});

describe("AppChrome palette", () => {
  it("opens the command palette on Cmd+K", async () => {
    render(
      <AppChrome>
        <div />
      </AppChrome>,
    );
    expect(screen.queryByRole("dialog", { name: "Command palette" })).toBeNull();
    fireEvent.keyDown(document, { key: "k", metaKey: true });
    expect(await screen.findByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
  });
});

describe("AppChrome glass shell", () => {
  it("marks the window as a frosted bg-shell sheet and main as the inset panel", () => {
    const { container } = render(
      <AppChrome>
        <div />
      </AppChrome>,
    );
    const win = container.querySelector('[data-part="window"]');
    expect(win).not.toBeNull();
    expect(win).toHaveClass("shell-glass", "bg-shell", "relative");
    const main = container.querySelector('[data-part="main"]');
    expect(main).not.toBeNull();
    expect(main).toHaveClass("rounded-panel", "bg-surface", "m-2", "ml-0");
  });
});

describe("AppChrome feedback bars", () => {
  const task = makeTask();
  const message = "A task needs a title";
  const revert = vi.fn();

  /** Stands in for the page: the real store, inside the chrome's own provider. */
  function Probe() {
    const { openTask, patchTask, offerUndo } = useTasks();
    return (
      <>
        <button onClick={() => openTask(task.id)}>Open it</button>
        <button onClick={() => void patchTask(task.id, { title: "Renamed" })}>Fail a save</button>
        <button onClick={() => offerUndo("Task deleted", revert)}>Offer undo</button>
      </>
    );
  }

  function setup() {
    revert.mockClear();
    const view = renderWorkspace(
      <AppChrome>
        <Probe />
      </AppChrome>,
      emptyWorkspace({ tasks: [task] }),
    );
    const failSave = async () => {
      view.mock.failNext(`/api/tasks/${task.id}`, 400, message);
      await userEvent.click(screen.getByRole("button", { name: "Fail a save" }));
      return screen.findByText(message);
    };
    const openPanel = async () => {
      // The workspace has to have loaded before the panel can find the task.
      await userEvent.click(screen.getByRole("button", { name: "Open it" }));
      return screen.findByRole("dialog", { name: "Task" });
    };
    return { ...view, failSave, openPanel };
  }

  const windowRoot = () => document.querySelector('[data-part="window"]') as HTMLElement;
  const follows = (later: Element, earlier: Element) =>
    Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("the bars stand after the task panel, outside the window", async () => {
    const { failSave, openPanel } = setup();
    await openPanel();
    const error = await failSave();
    await userEvent.click(screen.getByRole("button", { name: "Offer undo" }));
    const undo = screen.getByText("Task deleted");
    const panel = document.querySelector("[data-side-panel]") as HTMLElement;

    expect(panel).not.toBeNull();
    for (const bar of [error, undo]) {
      expect(windowRoot()).not.toContainElement(bar);
      expect(follows(bar, panel)).toBe(true);
    }
    expect(follows(undo, error)).toBe(true);
  });

  it("an error is the same single element before and after the panel opens", async () => {
    const { failSave, openPanel } = setup();
    const before = await failSave();
    expect(windowRoot()).not.toContainElement(before);

    await openPanel();
    expect(document.querySelector("[data-side-panel]")).not.toBeNull();
    expect(screen.getAllByText(message)).toEqual([before]);

    await userEvent.click(screen.getByRole("button", { name: "Close panel" }));
    expect(screen.queryByRole("dialog", { name: "Task" })).toBeNull();
    expect(screen.getAllByText(message)).toEqual([before]);
  });

  it("Dismiss and Undo leave the open panel alone", async () => {
    const { failSave, openPanel } = setup();
    const panel = await openPanel();
    await failSave();
    await userEvent.click(screen.getByRole("button", { name: "Offer undo" }));
    const dismiss = screen.getByRole("button", { name: "Dismiss" });
    const undo = screen.getByRole("button", { name: "Undo" });
    // Outside the window's own layer is what lets a click reach them over the scrim.
    for (const button of [dismiss, undo]) expect(windowRoot()).not.toContainElement(button);

    await userEvent.click(dismiss);
    expect(screen.queryByText(message)).toBeNull();
    expect(panel).toBeInTheDocument();

    await userEvent.click(undo);
    await waitFor(() => expect(revert).toHaveBeenCalledTimes(1));
    expect(panel).toBeInTheDocument();
  });
});

describe("AppChrome capture route", () => {
  it("renders only the children on /capture: no sidebar, no nav", () => {
    pathname = "/capture";
    render(
      <AppChrome>
        <div>composer</div>
      </AppChrome>,
    );
    expect(screen.getByText("composer")).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(screen.queryByRole("main")).toBeNull();
    expect(document.querySelector('[data-part="window"]')).toBeNull();
  });
});
