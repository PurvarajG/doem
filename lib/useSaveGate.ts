"use client";

import { useState } from "react";

/** The saves under way or failed on one surface, so it never closes over text that did not save. */
export type SaveGate = {
  /** Remembers the last save of the field `key`, until it works. */
  track: (key: string, save: Promise<boolean>) => void;
  forget: (key: string) => void;
  /** `true` at once when nothing is held. Otherwise whether every held save worked. */
  settled: () => true | Promise<boolean>;
};

function createSaveGate(): SaveGate {
  const held = new Map<string, Promise<boolean>>();

  async function wait(): Promise<boolean> {
    const saves = [...held.values()];
    await Promise.all(saves);
    // A save that started while we waited counts too.
    if ([...held.values()].some((save) => !saves.includes(save))) return wait();
    return held.size === 0;
  }

  return {
    track(key, save) {
      held.set(key, save);
      void save.then((ok) => {
        if (ok && held.get(key) === save) held.delete(key);
      });
    },
    forget(key) {
      held.delete(key);
    },
    settled: () => (held.size === 0 ? true : wait()),
  };
}

export function useSaveGate(): SaveGate {
  const [gate] = useState(createSaveGate);
  return gate;
}

/**
 * Runs `close` once everything in `gate` has saved, or `refused` if something did not.
 * A field in `scope` that has the focus is left first, so what was typed into it while
 * waiting is saved and not removed from under the cursor.
 */
export function closeWhenSaved(
  gate: SaveGate,
  scope: HTMLElement | null,
  close: () => void,
  refused?: () => void,
) {
  const focused = document.activeElement;
  if (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) {
    if (scope?.contains(focused)) focused.blur();
  }
  const settled = gate.settled();
  if (settled === true) return close();
  void settled.then((ok) => (ok ? closeWhenSaved(gate, scope, close, refused) : refused?.()));
}
