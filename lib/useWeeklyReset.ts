"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { toISODate } from "./parse";
import { useTasks } from "./store-context";
import { withSettingsDefaults } from "./store-context/use-tracking-config";
import { useNow } from "./useNow";
import { lastResetDay } from "./wrap";

/**
 * This week's reset. `day` is null and `done` undefined until they are known.
 * It is on offer from its day until it is finished or the next one begins, but
 * not to someone who only started using Doem after that day.
 */
export function useWeeklyReset(): {
  day: string | null;
  isToday: boolean;
  done: boolean | undefined;
  offered: boolean;
} {
  const { ready, settings, tasks, resetsDone, loadReset } = useTasks();
  const now = useNow();
  const todayISO = now ? toISODate(now) : null;
  const day = ready && todayISO ? lastResetDay(todayISO, withSettingsDefaults(settings).weeklyResetDay) : null;

  useEffect(() => {
    if (day) void loadReset(day);
  }, [day, loadReset]);

  const isToday = day !== null && day === todayISO;
  const done = day ? resetsDone[day] : undefined;
  const offered =
    day !== null && done === false && (isToday || tasks.some((t) => toISODate(new Date(t.createdAt)) <= day));
  return { day, isToday, done, offered };
}

/**
 * Whether /wrap is the weekly reset: asked for with ?reset=1, or on the reset
 * day until it is finished. Null until known.
 */
export function useShowsReset(): boolean | null {
  const asked = useSearchParams()?.get("reset") === "1";
  const { day, isToday, done } = useWeeklyReset();
  if (asked) return true;
  if (day === null) return null;
  if (!isToday) return false;
  return done === undefined ? null : !done;
}
