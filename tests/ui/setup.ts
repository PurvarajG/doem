import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { forgetKeptTexts } from "@/lib/keptText";

afterEach(() => {
  cleanup();
  forgetKeptTexts();
  vi.restoreAllMocks();
});
