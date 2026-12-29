"use client";

import { useTasks } from "@/lib/store-context";
import { useSegmentRange } from "@/lib/store-context/use-segment-range";

/** Every segment of local dates startISO..endISO inclusive, kept current with the store. */
export function useRangeSegments(startISO: string | null, endISO: string | null) {
  return useSegmentRange(startISO, endISO, useTasks());
}
