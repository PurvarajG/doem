"use client";

import { useCallback, useMemo, useState } from "react";
import type { DayEnergy, DayReview } from "../types";
import { request, RequestFailed } from "./request";

export type DayReviewsApi = {
  /** Null when that day has no review yet (a 404 is not an error). */
  getDayReview: (day: string) => Promise<DayReview | null>;
  saveDayReview: (
    day: string,
    input: { energy: DayEnergy | null; note: string | null },
  ) => Promise<DayReview | null>;
  /** Whether each weekly reset is finished, by the day it began. Missing means not loaded. */
  resetsDone: Record<string, boolean>;
  loadReset: (day: string) => Promise<void>;
  /** False when it didn't save. */
  finishReset: (day: string, done: boolean) => Promise<boolean>;
};

export function useDayReviews(onError: (message: string) => void): DayReviewsApi {
  const getDayReview = useCallback(
    async (day: string) => {
      try {
        return await request<DayReview>(`/api/day-reviews?day=${encodeURIComponent(day)}`);
      } catch (error) {
        if (error instanceof RequestFailed && error.status === 404) return null;
        onError((error as Error).message);
        return null;
      }
    },
    [onError],
  );

  const saveDayReview = useCallback<DayReviewsApi["saveDayReview"]>(
    async (day, input) => {
      try {
        return await request<DayReview>("/api/day-reviews", {
          method: "PUT",
          body: JSON.stringify({ day, ...input }),
        });
      } catch (error) {
        onError((error as Error).message);
        return null;
      }
    },
    [onError],
  );

  const [resetsDone, setResetsDone] = useState<Record<string, boolean>>({});

  const loadReset = useCallback(async (day: string) => {
    let done = false;
    try {
      const found = await request<DayReview[]>(`/api/day-reviews?from=${day}&to=${day}`);
      done = Array.isArray(found) && !!found[0]?.resetDoneAt;
    } catch {
      // This only decides whether the reset is offered, so offer it.
    }
    setResetsDone((prev) => (prev[day] === done ? prev : { ...prev, [day]: done }));
  }, []);

  const finishReset = useCallback(
    async (day: string, done: boolean) => {
      try {
        await request<DayReview>("/api/day-reviews", {
          method: "PUT",
          body: JSON.stringify({ day, resetDone: done }),
        });
        setResetsDone((prev) => ({ ...prev, [day]: done }));
        return true;
      } catch (error) {
        onError((error as Error).message);
        return false;
      }
    },
    [onError],
  );

  return useMemo(
    () => ({ getDayReview, saveDayReview, resetsDone, loadReset, finishReset }),
    [getDayReview, saveDayReview, resetsDone, loadReset, finishReset],
  );
}
