"use client";

import { useEffect, useState } from "react";
import type { ExternalEvent } from "./icloud";

/** Never rejects: whatever goes wrong comes back as no events and `ok: false`. */
export async function fetchExternalEvents(
  startISO: string,
  endISO: string,
  signal: AbortSignal,
): Promise<{ events: ExternalEvent[]; ok: boolean }> {
  try {
    const response = await fetch(`/api/external-events?start=${startISO}&end=${endISO}`, { signal });
    if (!response.ok) return { events: [], ok: false };
    const data = (await response.json()) as { events?: ExternalEvent[]; ok?: boolean };
    return { events: data.events ?? [], ok: data.ok === true };
  } catch {
    return { events: [], ok: false };
  }
}

/**
 * Imported events for a visible date range. Only the Calendar page needs this,
 * because it can show any month. Everything else reads `calendarEvents` from
 * the store.
 *
 * `ok: false` is the single degraded state — unset credentials, a dead network,
 * a CalDAV error. Callers render nothing and say nothing: a warning banner
 * every time iCloud hiccups is worse than quietly missing reference events.
 */
export function useExternalEvents(startISO: string, endISO: string) {
  const [events, setEvents] = useState<ExternalEvent[]>([]);
  const [ok, setOk] = useState(false);

  useEffect(() => {
    if (!startISO || !endISO) return;

    // A month flip mid-flight must not let the old range's response win.
    const controller = new AbortController();

    void fetchExternalEvents(startISO, endISO, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      setEvents(data.events);
      setOk(data.ok);
    });

    return () => controller.abort();
  }, [startISO, endISO]);

  return { events, ok };
}
