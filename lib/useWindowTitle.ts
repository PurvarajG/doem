"use client";

import { useEffect } from "react";
import { TITLE_TEMPLATE } from "./app-meta";

/**
 * Titles the window from the browser, for a page whose name depends on data.
 * Next writes the layout's title again when the query changes, so pass the
 * query as `query` to follow it.
 */
export function useWindowTitle(name: string | undefined, query?: unknown): void {
  useEffect(() => {
    if (name) document.title = TITLE_TEMPLATE.replace("%s", () => name);
  }, [name, query]);
}
