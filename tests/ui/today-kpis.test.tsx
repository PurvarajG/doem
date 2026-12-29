import { screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import TodayKpis from "@/components/today/TodayKpis";
import type { Capacity } from "@/lib/today";
import { emptyWorkspace, renderWorkspace } from "./harness";

const cap = (o: Partial<Capacity> = {}): Capacity => ({
  endHour: 18,
  endLabel: "18:00",
  roomMinutes: 120,
  limitMinutes: null,
  plannedMinutes: 90,
  taskCount: 1,
  committedMinutes: 90,
  freeMinutes: 130,
  dayDone: false,
  over: false,
  ...o,
});

function setup(c: Capacity, carried = 2) {
  // 2026-11-12 is a Thursday.
  renderWorkspace(
    <TodayKpis cap={c} planned={[60, 0, 200]} tracked={[0, 90, 30]} weekTracked={120} carriedCount={carried} />,
    emptyWorkspace(),
  );
}

describe("TodayKpis", () => {
  test("renders the four labels and no Overdue", () => {
    setup(cap());
    for (const l of ["Left to do", "Planned", "Tracked", "Free today", "Carried over"]) {
      expect(screen.getByText(l)).toBeInTheDocument();
    }
    expect(screen.queryByText(/overdue/i)).not.toBeInTheDocument();
  });

  test("left to do sits over the whole day's plan, and tracked over the week", () => {
    setup(cap());
    expect(screen.getByText("1h 30m")).toBeInTheDocument();
    expect(screen.getByText("3h 20m")).toBeInTheDocument();
    expect(screen.queryByText(/vs last/)).toBeNull();
    expect(screen.getByText("Week so far")).toBeInTheDocument();
    expect(screen.getByText("2h")).toBeInTheDocument();
  });

  test("a long week stays in hours, as Tracking shows it", () => {
    renderWorkspace(<TodayKpis cap={cap()} planned={[0]} tracked={[0]} weekTracked={1971} carriedCount={0} />, emptyWorkspace());
    expect(screen.getByText("32h 51m")).toBeInTheDocument();
  });

  test("Free today shows time and the end label", () => {
    setup(cap());
    expect(screen.getByText("2h 10m")).toBeInTheDocument();
    expect(screen.getByText("18:00")).toBeInTheDocument();
  });

  test("Free today names the daily limit when that is what fills up", () => {
    setup(cap({ limitMinutes: 480 }));
    expect(screen.getByText("Daily limit")).toBeInTheDocument();
    expect(screen.getByText("8h")).toBeInTheDocument();
    expect(screen.queryByText("18:00")).toBeNull();
  });

  test("Day's done replaces the free time", () => {
    setup(cap({ dayDone: true }));
    expect(screen.getByText("Day's done")).toBeInTheDocument();
  });

  test("Over by replaces the free time, in hi red", () => {
    setup(cap({ over: true, roomMinutes: 60, plannedMinutes: 90, freeMinutes: 0 }));
    const words = screen.getByText("Over by");
    const v = words.parentElement!;
    expect(v).toHaveTextContent("Over by 30m");
    expect(v).toHaveClass("text-hi", "whitespace-nowrap");
    // Small words, so the whole warning fits the narrowest tile.
    expect(words).toHaveClass("text-secondary");
  });

  test("Free time is not hi when not over", () => {
    setup(cap());
    const v = screen.getByText("2h 10m");
    expect(v.closest(".text-hi")).toBeNull();
  });

  test("Carried over shows a count and a Reschedule link", () => {
    setup(cap(), 1);
    const link = screen.getByRole("link", { name: "Reschedule" });
    expect(link).toHaveAttribute("href", "#carried-over");
    const tile = screen.getByText("Carried over").closest("div")!.parentElement!;
    expect(within(tile.parentElement!).getByText("task")).toBeInTheDocument();
  });

  test("sparks only on Left to do and Tracked", () => {
    setup(cap());
    expect(screen.getAllByRole("img")).toHaveLength(2);
  });
});
