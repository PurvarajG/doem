"use client";

import { useEffect, useRef, useState } from "react";
import { addDays } from "../parse";
import type { Segment, TimeEntry } from "../types";
import { request } from "./request";

/** Local midnight of a YYYY-MM-DD date, as a UTC ISO timestamp. */
function localMidnightISO(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toISOString();
}

/** The store's time data. A new reference in any of them means the rows may have changed. */
export type TimeSources = { segments: Segment[]; runningSegment: Segment | null; timeEntries: TimeEntry[] };

const NONE: Segment[] = [];

/**
 * Read-only: fetches segments for local dates startISO..endISO inclusive from
 * GET /api/segments. Refetches when the dates or any of the sources change, so
 * edits, starts and stops show up. The running segment is appended when the response
 * has it and the list does not. A failed fetch keeps the previous segments, and
 * a response that arrives after a newer request was sent is ignored.
 */
export function useSegmentRange(
  startISO: string | null,
  endISO: string | null,
  { segments: storeSegments, runningSegment, timeEntries }: TimeSources,
): { segments: Segment[]; loading: boolean } {
  // The inputs a fetch was made for travel with its result, so "loading" is
  // derived (current inputs differ from the settled ones), never set in an effect.
  const [settled, setSettled] = useState<{
    start: string | null;
    end: string | null;
    store: Segment[];
    running: unknown;
    entries: TimeEntry[];
    segments: Segment[];
  } | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    if (!startISO || !endISO) {
      latest.current += 1; // invalidate anything still in flight
      return;
    }
    const id = ++latest.current;
    const from = localMidnightISO(startISO);
    const to = localMidnightISO(addDays(endISO, 1));
    const done = (segments: Segment[] | null) =>
      setSettled((prev) => ({
        start: startISO,
        end: endISO,
        store: storeSegments,
        running: runningSegment,
        entries: timeEntries,
        segments: segments ?? prev?.segments ?? [],
      }));
    request<{ segments: Segment[]; running: Segment | null }>(
      `/api/segments?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    )
      .then(({ segments: loaded, running }) => {
        if (id !== latest.current) return;
        done(running && !loaded.some((s) => s.id === running.id) ? [...loaded, running] : loaded);
      })
      .catch(() => {
        if (id !== latest.current) return;
        done(null);
      });
  }, [startISO, endISO, storeSegments, runningSegment, timeEntries]);

  const active = !!startISO && !!endISO;
  const loading =
    active &&
    !(
      settled &&
      settled.start === startISO &&
      settled.end === endISO &&
      settled.store === storeSegments &&
      settled.running === runningSegment &&
      settled.entries === timeEntries
    );
  return { segments: active && settled ? settled.segments : NONE, loading };
}
