"use client";

import { useSyncExternalStore } from "react";

/**
 * The texts a save refused, by field (`task:<id>:notes`, `session:<id>`, …). Outside React,
 * so they outlive the screen they were typed on; in memory, so only for this run of the app.
 */
export type Kept = {
  text: string;
  /** What the field may show with nothing changed elsewhere since the refusal. */
  over: readonly string[];
};

let kept: ReadonlyMap<string, Kept> = new Map();
const NONE: ReadonlyMap<string, Kept> = new Map();
/** How many saves each field has sent or discarded. */
const turns = new Map<string, number>();
const listeners = new Set<() => void>();
/** The confirmed value when overlapping saves began, shared across field remounts. */
const pending = new Map<string, { value: string; count: number; confirmedTurn: number }>();

export function beginTextSave(field: string, value: string): string {
  const current = pending.get(field);
  if (current) {
    current.count++;
    return current.value;
  }
  pending.set(field, { value, count: 1, confirmedTurn: 0 });
  return value;
}

export function endTextSave(field: string, success: boolean, value: string, turn: number) {
  const current = pending.get(field);
  if (!current) return;
  if (success && turn > current.confirmedTurn) {
    current.value = value;
    current.confirmedTurn = turn;
  }
  if (--current.count === 0) pending.delete(field);
}

function publish(next: ReadonlyMap<string, Kept>) {
  kept = next;
  listeners.forEach((listener) => listener());
}

export function keepText(field: string, text: string, over: readonly string[]) {
  publish(new Map(kept).set(field, { text, over }));
}

export function dropText(field: string) {
  if (!kept.has(field)) return;
  const next = new Map(kept);
  next.delete(field);
  publish(next);
}

/**
 * Numbers a save of `field`. An answer counts only while its number is the latest, so an
 * older one never undoes a newer one, also when the field has been left and opened again.
 */
export function nextTurn(field: string): number {
  const turn = latestTurn(field) + 1;
  turns.set(field, turn);
  return turn;
}

export function latestTurn(field: string): number {
  return turns.get(field) ?? 0;
}

export function forgetKeptTexts() {
  turns.clear();
  pending.clear();
  publish(NONE);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useKeptTexts(): ReadonlyMap<string, Kept> {
  return useSyncExternalStore(
    subscribe,
    () => kept,
    () => NONE,
  );
}
