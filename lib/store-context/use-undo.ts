"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type UndoAction = { label: string; run: () => void | Promise<void> };
export type UndoOffer = {
  id: number;
  label: string;
  revert: () => void | Promise<void>;
  action?: UndoAction;
  group?: string;
  count: number;
};
/** Offers of the same kind made while one is showing join it, so one Undo reverts them all. */
export type UndoGroup = { key: string; label: (count: number) => string };
export type UndoApi = {
  undoOffer: UndoOffer | null;
  offerUndo: (
    label: string,
    revert: () => void | Promise<void>,
    action?: UndoAction,
    group?: UndoGroup,
  ) => void;
  /** Runs the current offer's revert once, then clears it; no-op when none. */
  undo: () => Promise<void>;
  /** Clears the offer without reverting. */
  dismissUndo: () => void;
};

export const UNDO_MS = 6000;

export function useUndo(): UndoApi {
  const [undoOffer, setUndoOffer] = useState<UndoOffer | null>(null);
  const offerRef = useRef<UndoOffer | null>(null);
  const idRef = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const clear = useCallback(() => {
    clearTimer();
    offerRef.current = null;
    setUndoOffer(null);
  }, [clearTimer]);

  const offerUndo = useCallback(
    (label: string, revert: () => void | Promise<void>, action?: UndoAction, group?: UndoGroup) => {
      clearTimer();
      idRef.current += 1;
      const open = offerRef.current;
      const joins = group && open?.group === group.key ? open : null;
      const count = joins ? joins.count + 1 : 1;
      const offer: UndoOffer = {
        id: idRef.current,
        label: joins && group ? group.label(count) : label,
        // Newest first, the reverse of how they happened.
        revert: joins
          ? async () => {
              await revert();
              await joins.revert();
            }
          : revert,
        action,
        group: group?.key,
        count,
      };
      offerRef.current = offer;
      setUndoOffer(offer);
      timer.current = setTimeout(() => {
        if (offerRef.current?.id === offer.id) clear();
      }, UNDO_MS);
    },
    [clear, clearTimer],
  );

  const undo = useCallback(async () => {
    const offer = offerRef.current;
    if (!offer) return;
    clear();
    await offer.revert();
  }, [clear]);

  useEffect(() => clearTimer, [clearTimer]);

  return { undoOffer, offerUndo, undo, dismissUndo: clear };
}
