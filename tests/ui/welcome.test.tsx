import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import Welcome from "@/components/Welcome";
import WhatsNew from "@/components/WhatsNew";
import { toISODate } from "@/lib/parse";
import { WHATS_NEW_SEEN_KEY, WHATS_NEW_VERSION } from "@/lib/whats-new";
import { emptyWorkspace, makeProject, makeTask, renderWorkspace, type Workspace } from "./harness";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn() }),
}));

let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
});

const mount = (workspace: Partial<Workspace> = {}) =>
  renderWorkspace(
    <>
      <WhatsNew />
      <Welcome />
    </>,
    emptyWorkspace(workspace),
  );

describe("Welcome", () => {
  test("a new install is welcomed: hours, a first task, then the tour", async () => {
    const heard = vi.fn();
    window.addEventListener("doem:tour", heard);
    const { mock } = mount();
    expect(await screen.findByRole("dialog", { name: "Welcome to Doem" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "What's new" })).toBeNull();

    expect(screen.getByRole("radio", { name: "8h" })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(screen.getByRole("radio", { name: "6h" }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() =>
      expect(mock.calls).toContainEqual({ url: "/api/tracking-settings", method: "PATCH", body: { planMinutes: 360 } }),
    );

    const input = await screen.findByRole("combobox", { name: "New task" });
    await waitFor(() => expect(input).toHaveFocus());
    const today = toISODate(new Date());
    mock.respondNext("/api/tasks", makeTask({ title: "Call the printer", scheduled: today }), "POST");
    await userEvent.type(input, "Call the printer{Enter}");

    expect(await screen.findByRole("dialog", { name: "Your first task is in" })).toBeInTheDocument();
    // The new task means there is data now; the release notes must still stay away.
    expect(screen.queryByRole("dialog", { name: "What's new" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Take the tour" }));
    window.removeEventListener("doem:tour", heard);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(store.get(WHATS_NEW_SEEN_KEY)).toBe(WHATS_NEW_VERSION);
  });

  test("the task can be skipped and the tour turned down", async () => {
    mount();
    await userEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await userEvent.click(await screen.findByRole("button", { name: "Skip" }));
    expect(screen.getByRole("dialog", { name: "You're ready" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("Esc leaves it, saves no hours, and it does not come back", async () => {
    const { mock, unmount } = mount();
    await screen.findByRole("dialog", { name: "Welcome to Doem" });
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mock.calls).toHaveLength(0);
    unmount();
    const again = mount();
    await waitFor(() => expect(again.mock).toBeDefined());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("data decides: an install with tasks or projects gets What's new, even with nothing remembered", async () => {
    const { unmount } = mount({ tasks: [makeTask()] });
    expect(await screen.findByRole("dialog", { name: "What's new" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Welcome to Doem" })).toBeNull();
    unmount();
    mount({ projects: [makeProject()] });
    expect(await screen.findByRole("dialog", { name: "What's new" })).toBeInTheDocument();
  });

  test("What's new asks an install that updates for its hours, and saves the choice", async () => {
    const { mock } = mount({ tasks: [makeTask()] });
    await screen.findByRole("dialog", { name: "What's new" });
    expect(screen.getByText("How many hours can you plan in a day?")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { checked: true })).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "6h" }));
    expect(mock.calls).toContainEqual({ url: "/api/tracking-settings", method: "PATCH", body: { planMinutes: 360 } });
    // The answer stays in view until the sheet closes.
    expect(screen.getByRole("radio", { name: "6h" })).toHaveAttribute("aria-checked", "true");
  });

  test("What's new does not ask once the hours are set", async () => {
    const { trackingSettings } = emptyWorkspace();
    mount({ tasks: [makeTask()], trackingSettings: { ...trackingSettings, planMinutes: 480 } });
    await screen.findByRole("dialog", { name: "What's new" });
    expect(screen.queryByText("How many hours can you plan in a day?")).toBeNull();
  });

  test("the hours question comes before the list", async () => {
    mount({ tasks: [makeTask()] });
    await screen.findByRole("dialog", { name: "What's new" });
    const question = screen.getByText("How many hours can you plan in a day?");
    const firstItem = screen.getByText("A day holds 8 hours");
    expect(question.compareDocumentPosition(firstItem) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("an emptied install that updates gets What's new too", async () => {
    store.set(WHATS_NEW_SEEN_KEY, "1.0.4");
    mount();
    expect(await screen.findByRole("dialog", { name: "What's new" })).toBeInTheDocument();
  });
});
