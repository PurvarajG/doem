"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { beginTextSave, dropText, endTextSave, keepText, latestTurn, nextTurn, useKeptTexts } from "@/lib/keptText";
import type { SaveGate } from "@/lib/useSaveGate";
import { DESCRIPTION_MAX, tooLong } from "@/lib/validate";
import Button from "./ui/Button";
import Input, { type InputProps } from "./ui/Input";

export const NOT_SAVED = "Not saved. Your text is still here.";

/**
 * The line under a field whose text did not save. `send` and `drop` name the two buttons
 * that settle it, said only when a newer text has been saved since.
 */
export function notSavedMessage(reason: string | null, overtaken: boolean, send = "Try again", drop = "Discard") {
  if (!overtaken) return reason ?? NOT_SAVED;
  return `${reason ?? "Not saved"}. A newer text is saved. ${send} replaces it, ${drop} keeps it.`;
}

/** Set while the main mouse button is down. Resolves once it is up and its click has been handled. */
let pressed: Promise<void> | null = null;

if (typeof window !== "undefined") {
  let release = () => {};
  const up = () => {
    release();
    pressed = null;
  };
  window.addEventListener(
    "pointerdown",
    (e) => {
      // The click follows pointer up in the same task, so one more task is after it.
      if (e.button === 0) pressed ??= new Promise((done) => (release = () => setTimeout(done)));
    },
    true,
  );
  // A Mac's ctrl-click opens a menu and may never send its pointer up.
  for (const type of ["pointerup", "pointercancel", "contextmenu"]) window.addEventListener(type, up, true);
  window.addEventListener("blur", up);
}

/**
 * The state of a text field that saves on its own. A failed save rolls `value` back, never
 * what was typed: that is kept under `name` until it saves or is discarded, and comes back
 * with the field. Once a newer text is saved, only `retry` sends it. `gate` hears of every
 * save so the surface around it can wait.
 */
export function useSavedText(
  name: string,
  value: string,
  onSave: (next: string) => Promise<boolean>,
  gate: SaveGate,
) {
  const key = useId();
  const kept = useKeptTexts().get(name);
  const failed = kept !== undefined;
  /** What the field holds while nobody is working in it. */
  const shown = kept?.text ?? value;
  const [draft, setDraft] = useState(shown);
  const [adopted, setAdopted] = useState(shown);
  const [focused, setFocused] = useState(false);
  const [saving, setSaving] = useState(false);
  /** The last text sent, unless that save failed or `value` has replaced it. */
  const sent = useRef<string | null>(null);
  /** What is really saved, once this field has sent something: `value` runs ahead of it. */
  const saved = useRef<string | null>(null);
  /** An older save that works late does not replace what a newer one saved. */
  const confirmed = useRef(0);
  /** The saved text has been changed since the refusal. */
  const moved = kept !== undefined && !saving && !kept.over.includes(value);
  /** And not to the refused text itself, so sending that by itself would undo the change. */
  const overtaken = moved && value !== kept.text;
  /** As of the last render, for the pause in `SavingText`, which calls from an older one. */
  const now = useRef({ value, saving, failed, moved, overtaken });
  useLayoutEffect(() => {
    now.current = { value, saving, failed, moved, overtaken };
  });

  useEffect(() => () => gate.forget(key), [gate, key]);
  useEffect(() => {
    sent.current = null;
  }, [adopted]);
  // A field that came on screen with a refused text holds the gate as if just refused.
  useEffect(() => {
    if (saving) return;
    if (failed) gate.track(key, Promise.resolve(false));
    else gate.forget(key);
  }, [gate, key, failed, saving]);

  if (!focused && !saving && shown !== adopted) {
    setAdopted(shown);
    setDraft(shown);
  }

  /** While a save is under way or after it failed, `value` may not be what is saved. */
  const stored = () => {
    const { value, saving, failed, moved } = now.current;
    return !moved && (saving || failed) && saved.current !== null ? saved.current : value;
  };

  // While a save is under way `value` may not be what was last sent.
  const unsaved = (text: string) => text !== sent.current && (now.current.saving || text !== stored());

  function send(text: string) {
    const before = now.current.value;
    saved.current = beginTextSave(name, stored());
    const turn = nextTurn(name);
    sent.current = text;
    setSaving(true);
    // A refusal adds a line, which must not move what a mouse button is down on.
    const save = onSave(text).then((ok) => (ok || !pressed ? ok : pressed.then(() => ok)));
    gate.track(key, save);
    void save.then((ok) => {
      endTextSave(name, ok, text, turn);
      if (ok && turn > confirmed.current) {
        confirmed.current = turn;
        saved.current = text;
      }
      if (turn !== latestTurn(name)) return;
      if (ok) dropText(name);
      else {
        sent.current = null;
        // The rollback shows one of these: an earlier save may still be on its way.
        keepText(name, text, [before, saved.current ?? before]);
      }
      setSaving(false);
    });
  }

  return {
    draft,
    failed,
    overtaken,
    setDraft,
    unsaved,
    /** The pause in `SavingText`: a save nobody asked for. */
    commit(text: string) {
      if (!now.current.overtaken) send(text);
    },
    /** "Try again". */
    retry: send,
    focus: () => setFocused(true),
    blur() {
      setFocused(false);
      // What was changed in an overtaken text is kept, not sent.
      if (kept && overtaken && draft !== value) keepText(name, draft, kept.over);
      else if (unsaved(draft)) send(draft);
      else if (failed && !saving) {
        // Back to the saved text: nothing is left to save.
        dropText(name);
        gate.forget(key);
      }
    },
    discard() {
      const back = stored();
      nextTurn(name);
      sent.current = null;
      setSaving(false);
      dropText(name);
      setDraft(back);
      setAdopted(back);
      gate.forget(key);
    },
  };
}

/** A click on these leaves the focus in the field, so it does not save again first. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

export function NotSaved({
  message,
  onRetry,
  onDiscard,
  className = "",
}: {
  message: string;
  onRetry: () => void;
  onDiscard: () => void;
  className?: string;
}) {
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-x-2 text-meta text-ink-2 ${className}`}>
      <span>{message}</span>
      {/* Shown first, so no button appears at the right, where Delete is. The reason is still read first. */}
      <span className="order-first flex shrink-0">
        <Button size="sm" onMouseDown={keepFocus} onClick={onRetry}>
          Try again
        </Button>
        <Button size="sm" onMouseDown={keepFocus} onClick={onDiscard}>
          Discard
        </Button>
      </span>
    </div>
  );
}

/** A time entry's description, saved when the field is left. Sits in a `flex-wrap` row. */
export default function DescriptionInput({
  field: name,
  lineClassName = "",
  value,
  onSave,
  gate,
  ...rest
}: Omit<InputProps, "value" | "defaultValue" | "onChange" | "onFocus" | "onBlur" | "invalid"> & {
  /** Names the record and the place, so a refused text comes back here and nowhere else. */
  field: string;
  /** Indents the line under the field, so its buttons appear where there was nothing to click. */
  lineClassName?: string;
  value: string;
  /** Resolves false when the save failed. */
  onSave: (next: string) => Promise<boolean>;
  gate: SaveGate;
}) {
  const field = useSavedText(name, value, onSave, gate);

  return (
    <>
      <Input
        {...rest}
        value={field.draft}
        invalid={field.failed}
        onFocus={field.focus}
        onChange={(e) => field.setDraft(e.target.value)}
        onBlur={field.blur}
      />
      {field.failed && (
        // Last in the row, on its own line, so no button moves under the pointer.
        <NotSaved
          className={`order-last basis-full ${lineClassName}`}
          message={notSavedMessage(tooLong(field.draft, "A description", DESCRIPTION_MAX), field.overtaken)}
          onRetry={() => field.retry(field.draft)}
          onDiscard={field.discard}
        />
      )}
    </>
  );
}
