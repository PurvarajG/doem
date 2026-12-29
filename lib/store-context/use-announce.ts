"use client";

import { useCallback, useState } from "react";

export type AnnounceApi = {
  /** The last thing to read out. The id changes each time, even for the same words. */
  announcement: { id: number; text: string } | null;
  /**
   * Tells a screen reader something the page only shows. KeyboardShortcuts reads
   * it out. Anything that offers an undo needs none: the undo bar already speaks.
   */
  announce: (text: string) => void;
};

export function useAnnounce(): AnnounceApi {
  const [announcement, setAnnouncement] = useState<AnnounceApi["announcement"]>(null);
  const announce = useCallback(
    (text: string) => setAnnouncement((prev) => ({ id: (prev?.id ?? 0) + 1, text })),
    [],
  );
  return { announcement, announce };
}
