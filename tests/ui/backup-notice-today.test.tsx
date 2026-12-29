import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import Today from "@/components/Today";
import { renderWorkspace } from "./harness";

vi.mock("@/lib/useNow", async () => {
  const React = await import("react");
  return { useNow: () => React.useMemo(() => new Date(), []) };
});

describe("Backup warning on Today", () => {
  test("it sits above the add field on Today", async () => {
    const { mock } = renderWorkspace(<Today />);
    mock.respondWith("/api/backup", { late: true, last: "2020-01-01" });
    act(() => void window.dispatchEvent(new Event("focus")));

    // In all three views, and only once.
    for (const view of ["List", "Board", "Day"]) {
      await userEvent.click(screen.getByRole("radio", { name: view }));
      const notice = await screen.findByText("No backup since 1 Jan 2020.");
      const field = document.getElementById("doem-quick-add")!;
      expect(notice.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});
