"use client";

import { useEffect, useState } from "react";
import type { ExternalEvent } from "../icloud";
import { addDays, toISODate } from "../parse";
import { fetchExternalEvents } from "../useExternalEvents";

/** Next 7 days needs six; the rest covers a window left open and looking a week further on. */
const DAYS_AHEAD = 14;

export type CalendarEventsApi = {
  /** The Mac's calendar from today to two weeks ahead. Empty when it can't be read. */
  calendarEvents: ExternalEvent[];
};

/** Loads once, and again whenever the window regains focus, so a meeting added in Calendar counts. */
export function useCalendarEvents(): CalendarEventsApi {
  const [calendarEvents, setCalendarEvents] = useState<ExternalEvent[]>([]);

  useEffect(() => {
    let controller: AbortController | null = null;
    const load = () => {
      controller?.abort();
      const { signal } = (controller = new AbortController());
      const today = toISODate(new Date());
      void fetchExternalEvents(today, addDays(today, DAYS_AHEAD), signal).then(({ events }) => {
        if (!signal.aborted) setCalendarEvents(events);
      });
    };
    load();
    window.addEventListener("focus", load);
    return () => {
      controller?.abort();
      window.removeEventListener("focus", load);
    };
  }, []);

  return { calendarEvents };
}
