"use client";

import { useTasks } from "@/lib/store-context";
import Button from "@/components/ui/Button";

/**
 * Shows the server's own wording, so "That did not save" is the last resort.
 * Not positioned: the feedback stack in AppChrome places it.
 */
export default function ErrorToast() {
  const { error, dismissError } = useTasks();
  if (!error) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-auto flex max-w-full items-center gap-3 rounded-card bg-surface px-4 py-3 shadow-md ring-1 ring-line"
    >
      <span className="min-w-0 wrap-break-word text-secondary text-ink">{error}</span>
      {/* Keeps the focus where it is: a field that blurs would save its refused text again. */}
      <Button variant="ghost" size="sm" onMouseDown={(e) => e.preventDefault()} onClick={dismissError}>
        Dismiss
      </Button>
    </div>
  );
}
