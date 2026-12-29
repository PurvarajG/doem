import { screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Today from "@/components/Today";
import { emptyWorkspace, makeTask, renderWorkspace } from "./harness";

vi.mock("@/lib/useNow", async () => {
  const React = await import("react");
  return { useNow: () => React.useMemo(() => new Date(), []) };
});

// 16 August 2026 is a Sunday, the default reset day.
const old = makeTask({ title: "Old task", createdAt: "2026-08-10T09:00:00.000Z", scheduled: null });

async function setup(now: string, opts: { finished?: boolean; tasks?: (typeof old)[] } = {}) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
  const { mock } = renderWorkspace(<Today />, emptyWorkspace({ tasks: opts.tasks ?? [old] }));
  const day = "2026-08-16";
  if (opts.finished) mock.respondWith(`/api/day-reviews?from=${day}`, [{ day, resetDoneAt: `${day}T10:00:00.000Z` }]);
  // The offer waits for the saved reset, so let that load before looking.
  await waitFor(() =>
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).startsWith("/api/day-reviews?from="))).toBe(true),
  );
  await new Promise((r) => setTimeout(r, 20));
}

const reset = () => screen.queryByRole("link", { name: "Weekly reset" });
const wrap = () => screen.queryByRole("link", { name: "Wrap up the day" });

afterEach(() => vi.useRealTimers());

describe("Weekly reset on Today", () => {
  it("is offered all day on the reset day, in place of the wrap", async () => {
    await setup("2026-08-16T09:00:00");
    expect(reset()).toHaveAttribute("href", "/wrap?reset=1");
  });

  it("takes the wrap's place on the reset evening", async () => {
    await setup("2026-08-16T19:00:00");
    expect(reset()).toBeInTheDocument();
    expect(wrap()).toBeNull();
  });

  it("is still offered six days later, beside the wrap", async () => {
    await setup("2026-08-22T19:00:00");
    expect(reset()).toBeInTheDocument();
    expect(wrap()).toHaveAttribute("href", "/wrap");
  });

  it("goes once it is finished, and the evening wrap is back", async () => {
    await setup("2026-08-16T19:00:00", { finished: true });
    expect(reset()).toBeNull();
    expect(wrap()).toBeInTheDocument();
  });

  it("is not offered midweek to someone who started after the reset day", async () => {
    await setup("2026-08-19T09:00:00", { tasks: [makeTask({ createdAt: "2026-08-18T09:00:00.000Z" })] });
    expect(reset()).toBeNull();
  });
});
