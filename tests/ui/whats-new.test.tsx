import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import WhatsNew from "@/components/WhatsNew";
import { WHATS_NEW, WHATS_NEW_SEEN_KEY, WHATS_NEW_VERSION, openWhatsNew } from "@/lib/whats-new";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push }),
}));

let ready = true;
vi.mock("@/lib/store-context", () => ({
  useTasks: () => ({
    ready,
    projects: [
      { id: "old", name: "Old", archived: true },
      { id: "p1", name: "Launch", archived: false },
    ],
  }),
}));

let store: Map<string, string>;

beforeEach(() => {
  push.mockClear();
  ready = true;
  store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
});

describe("WhatsNew", () => {
  test("opens by itself the first time and lists every change", () => {
    render(<WhatsNew />);
    expect(screen.getByRole("dialog", { name: "What's new" })).toBeInTheDocument();
    for (const { title } of WHATS_NEW.flatMap((g) => g.items)) expect(screen.getByText(title)).toBeInTheDocument();
  });

  test("waits for the store before opening", () => {
    ready = false;
    render(<WhatsNew />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("Got it closes it and it stays closed next time", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<WhatsNew />);
    await user.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(store.get(WHATS_NEW_SEEN_KEY)).toBe(WHATS_NEW_VERSION);
    unmount();
    render(<WhatsNew />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("the profile menu event reopens it after it was seen", () => {
    store.set(WHATS_NEW_SEEN_KEY, WHATS_NEW_VERSION);
    render(<WhatsNew />);
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => openWhatsNew());
    expect(screen.getByRole("dialog", { name: "What's new" })).toBeInTheDocument();
  });

  test("Show me goes to the page it names and closes the sheet", async () => {
    const user = userEvent.setup();
    const page = {
      project: "/projects/p1",
      inbox: "/inbox",
      upcoming: "/upcoming",
      archived: "/settings#projects",
      tracking: "/tracking",
      data: "/settings#data",
      reset: "/wrap?reset=1",
    };
    const items = WHATS_NEW.flatMap((g) => g.items).filter((i) => i.target);
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      store.clear();
      push.mockClear();
      const { unmount } = render(<WhatsNew />);
      await user.click(screen.getByRole("button", { name: `Show me: ${item.title}` }));
      expect(push).toHaveBeenCalledWith(page[item.target!]);
      expect(screen.queryByRole("dialog")).toBeNull();
      unmount();
    }
  });

  test("the list covers the release, not only its last part", () => {
    expect(WHATS_NEW_VERSION).toBe("1.2.0");
    const titles = WHATS_NEW.flatMap((g) => g.items).map((i) => i.title);
    expect(titles).toHaveLength(10);
    expect(titles).toEqual([
      "A day holds 8 hours",
      "Totals that agree",
      "Quick add keeps your words",
      "Repeats that carry on",
      "The weekly reset waits for you",
      "Readable Gone quiet titles",
      "What you type is saved",
      "A backup every day",
      "Export everything",
      "Claude Code awareness stays off",
    ]);
  });

  test("Take the tour closes the sheet and starts the walkthrough", async () => {
    const user = userEvent.setup();
    const heard = vi.fn();
    window.addEventListener("doem:tour", heard);
    render(<WhatsNew />);
    await user.click(screen.getByRole("button", { name: "Take the tour" }));
    window.removeEventListener("doem:tour", heard);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(store.get(WHATS_NEW_SEEN_KEY)).toBe(WHATS_NEW_VERSION);
  });
});
