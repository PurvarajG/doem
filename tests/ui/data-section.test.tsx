import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DataSection from "@/components/settings/DataSection";

describe("DataSection", () => {
  let saved: string[];

  beforeEach(() => {
    saved = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("saves everything as one file", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("{}", { headers: { "Content-Disposition": 'attachment; filename="doem-export-2026-12-25.json"' } }),
    );
    render(<DataSection backups={null} />);
    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(fetch).toHaveBeenCalledWith("/api/export");
    expect(saved).toEqual(["doem-export-2026-12-25.json"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says so when the export fails, and saves nothing", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 500 }));
    render(<DataSection backups={null} />);
    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The export didn't work. Try again.");
    expect(saved).toEqual([]);
  });

  it("says when the last daily backup was made and where it is", () => {
    const { rerender } = render(<DataSection backups={{ dir: "/Data/backups", last: "2026-12-25" }} />);
    expect(screen.getByText(/Last backup: Fri 25 Dec/)).toBeTruthy();
    expect(screen.getByText("/Data/backups")).toBeTruthy();
    rerender(<DataSection backups={{ dir: "/Data/backups", last: null }} />);
    expect(screen.getByText(/No backup yet/)).toBeTruthy();
    rerender(<DataSection backups={null} />);
    expect(screen.queryByText("Daily backups")).toBeNull();
  });
});
