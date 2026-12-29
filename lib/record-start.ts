import { fmtClock } from "./format";
import { toISODate } from "./parse";

const MINUTE = 60_000;

const wholeMinute = (ms: number) => ms - (ms % MINUTE);

/**
 * The start to suggest for time recorded by hand, "HH:MM" local: the latest
 * free slot of `minutes` on `dayISO`, ending by `now` today and by 17:00 on any
 * other day. A span without an end is still running. Today with no room for that
 * length gives "", since any other start would be refused.
 */
export function suggestStart(
  spans: { startedAt: string; endedAt?: string }[],
  dayISO: string,
  minutes: number,
  now: Date,
): string {
  const midnight = new Date(`${dayISO}T00:00`).getTime();
  if (Number.isNaN(midnight)) return "";
  const today = dayISO === toISODate(now);
  let end = today ? wholeMinute(now.getTime()) : new Date(`${dayISO}T17:00`).getTime();
  const firstGuess = Math.max(midnight, end - minutes * MINUTE);
  const taken = spans.map((s) => ({
    from: Date.parse(s.startedAt),
    to: s.endedAt ? Date.parse(s.endedAt) : now.getTime(),
  }));

  for (;;) {
    const start = end - minutes * MINUTE;
    if (start < midnight) return today ? "" : fmtClock(new Date(firstGuess));
    const inTheWay = taken.filter((s) => s.from < end && s.to > start);
    if (inTheWay.length === 0) return fmtClock(new Date(start));
    end = wholeMinute(Math.min(...inTheWay.map((s) => s.from)));
  }
}
