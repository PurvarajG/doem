import { act, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { addDays, toISODate } from "@/lib/parse";
import { useTasks } from "@/lib/store-context";
import { emptyWorkspace, renderWorkspace } from "./harness";

const event = (id: string, title: string) => ({
  id, title, start: "2026-03-10T14:00:00.000Z", end: "2026-03-10T15:00:00.000Z", allDay: false,
});

function Probe() {
  const { calendarEvents } = useTasks();
  return <output data-testid="events">{calendarEvents.map((e) => e.title).join(", ") || "none"}</output>;
}

const eventUrls = () =>
  vi.mocked(fetch).mock.calls.map(([url]) => String(url)).filter((u) => u.startsWith("/api/external-events"));

describe("calendar events in the store", () => {
  test("load once for today to two weeks ahead, and again when the window regains focus", async () => {
    const workspace = emptyWorkspace({ calendarEvents: [event("a", "Dentist")] });
    renderWorkspace(<Probe />, workspace);
    await waitFor(() => expect(screen.getByTestId("events")).toHaveTextContent("Dentist"));
    const today = toISODate(new Date());
    expect(eventUrls()).toEqual([`/api/external-events?start=${today}&end=${addDays(today, 14)}`]);

    workspace.calendarEvents = [event("b", "Offsite")];
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(screen.getByTestId("events")).toHaveTextContent("Offsite"));
    expect(eventUrls()).toHaveLength(2);
  });

  test("when the calendar cannot be read there are no events, and no message", async () => {
    const { mock } = renderWorkspace(
      <>
        <Probe />
        <ErrorProbe />
      </>,
      emptyWorkspace({ calendarEvents: [event("a", "Dentist")] }),
    );
    await waitFor(() => expect(screen.getByTestId("events")).toHaveTextContent("Dentist"));
    mock.failNext("/api/external-events");
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(screen.getByTestId("events")).toHaveTextContent("none"));
    expect(screen.getByTestId("error")).toHaveTextContent("no error");
  });
});

function ErrorProbe() {
  return <output data-testid="error">{useTasks().error ?? "no error"}</output>;
}
