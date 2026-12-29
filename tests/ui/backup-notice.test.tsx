import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BackupNotice from "@/components/today/BackupNotice";

const announce = vi.fn();
vi.mock("@/lib/store-context", () => ({ useTasks: () => ({ announce }) }));

const SAFE = "Your tasks are safe, but there is no recent copy if your data won't open. Check that this Mac has free space, then try again.";
const DIDNT = "That didn't work. The reason is in doem.log, in Doem's data folder.";
const SINCE = "No backup since Wed 23 Dec.";
const HOUR = 60 * 60 * 1000;

const late = (last: string | null = "2026-12-23") => Response.json({ late: true, last });
const fine = () => Response.json({ late: false, last: "2026-12-27" });
const broken = () => Response.json({ error: "The database could not be opened" }, { status: 500 });

/** An answer that arrives when the test says so. */
function later() {
  let send: (res: Response) => void = () => {};
  const answer = new Promise<Response>((resolve) => (send = resolve));
  return { answer, send: (res: Response) => act(async () => send(res)) };
}

let asked: ReturnType<typeof vi.fn>;

/** Each request takes the next answer; with none left there is no answer at all. */
function serve(...answers: (Response | Promise<Response>)[]) {
  asked = vi.fn(async () => {
    const next = answers.shift();
    if (!next) throw new TypeError("Failed to fetch");
    return next;
  });
  vi.stubGlobal("fetch", asked);
}

const show = () => render(<BackupNotice todayISO="2026-12-27" />);
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
const focusWindow = async () => {
  act(() => void window.dispatchEvent(new Event("focus")));
  await settle();
};
const tryAgain = () => screen.getByRole("button", { name: "Try again" });
const gone = () => waitFor(() => expect(screen.queryByRole("status")).toBeNull());

beforeEach(() => announce.mockClear());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("BackupNotice", () => {
  it("says when the last backup was, once the server calls it late", async () => {
    serve(late());
    show();
    expect(await screen.findByText(SINCE)).toBeInTheDocument();
    expect(screen.getByText(SAFE)).toBeInTheDocument();
    expect(screen.getByRole("status")).toContainElement(tryAgain());
    expect(asked).toHaveBeenCalledWith("/api/backup", expect.anything());
  });

  it("says so when there has never been one", async () => {
    serve(late(null));
    show();
    expect(await screen.findByText("Doem hasn't backed up your data yet.")).toBeInTheDocument();
    expect(screen.getByText(SAFE)).toBeInTheDocument();
  });

  it("draws nothing when it is not late, or when the request fails", async () => {
    // Not late, a database that will not open, no answer, and an answer of another shape.
    for (const answers of [[fine()], [broken()], [], [Response.json({ ok: true })]]) {
      serve(...answers);
      const { container, unmount } = show();
      await settle();
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it("Try again clears it and says so", async () => {
    const post = later();
    serve(late(), post.answer);
    show();
    await screen.findByText(SINCE);
    await userEvent.click(tryAgain());
    expect(asked).toHaveBeenLastCalledWith("/api/backup", expect.objectContaining({ method: "POST" }));
    expect(tryAgain()).toHaveAttribute("aria-busy", "true");
    expect(tryAgain()).toBeDisabled();

    await post.send(fine());
    await gone();
    expect(announce).toHaveBeenCalledExactlyOnceWith("Backed up.");
  });

  it("a try that fails says where to look", async () => {
    // Still late, a server error, and no answer at all.
    for (const answers of [[late()], [broken()], []]) {
      serve(late(), ...answers);
      const { unmount } = show();
      await screen.findByText(SINCE);
      await userEvent.click(tryAgain());
      expect(await screen.findByText(DIDNT)).toBeInTheDocument();
      expect(screen.queryByText(SAFE)).toBeNull();
      expect(screen.getByText(SINCE)).toBeInTheDocument();
      expect(tryAgain()).toBeEnabled();
      unmount();
    }
    expect(announce).not.toHaveBeenCalled();
  });

  it("asks again when the window gets focus", async () => {
    serve(late(), fine());
    show();
    await screen.findByText(SINCE);
    await focusWindow();
    await gone();
    expect(announce).not.toHaveBeenCalled();
  });

  it("keeps the failed line until the server says it is not late", async () => {
    serve(late(), late(), late("2026-12-24"), broken(), fine(), late());
    show();
    await screen.findByText(SINCE);
    await userEvent.click(tryAgain());
    await screen.findByText(DIDNT);

    await focusWindow();
    expect(screen.getByText("No backup since Thu 24 Dec.")).toBeInTheDocument();
    expect(screen.getByText(DIDNT)).toBeInTheDocument();
    await focusWindow();
    expect(screen.getByText(DIDNT)).toBeInTheDocument();

    await focusWindow();
    await gone();
    await focusWindow();
    expect(screen.getByText(SAFE)).toBeInTheDocument();
  });

  it("an older answer that arrives late does not bring it back", async () => {
    const slow = later();
    const post = later();
    serve(late(), slow.answer, post.answer);
    show();
    await screen.findByText(SINCE);
    await focusWindow();
    await userEvent.click(tryAgain());
    // Nothing more is asked while the try is out.
    await focusWindow();
    expect(asked).toHaveBeenCalledTimes(3);

    await post.send(fine());
    await gone();
    await slow.send(late());
    await settle();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("asks every hour, and stops once it has gone", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const post = later();
    serve(fine(), late(), post.answer);
    const { unmount } = show();
    await settle();
    expect(screen.queryByRole("status")).toBeNull();

    await act(async () => void vi.advanceTimersByTime(HOUR));
    await settle();
    expect(screen.getByText(SINCE)).toBeInTheDocument();

    await userEvent.click(tryAgain());
    unmount();
    await post.send(fine());
    await focusWindow();
    await act(async () => void vi.advanceTimersByTime(HOUR));
    expect(asked).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
    expect(announce).not.toHaveBeenCalled();
  });
});
