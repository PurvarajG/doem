"use client";

import { useState } from "react";
import Input, { type InputProps } from "./Input";

/** Chrome reports 0002, 0020, 0202 while a year is typed. None of them is a date anyone means. */
function unfinishedYear(value: string): boolean {
  return /^\d{4}-/.test(value) && Number(value.slice(0, 4)) < 1900;
}

/**
 * A date, time or number field that saves once, when it loses focus or on Enter,
 * so a half-typed value is never saved. Something unreadable goes back to
 * `value`, as does an empty number or one under 1. Numbers are rounded.
 */
export default function CommitInput({
  value,
  onCommit,
  ...rest
}: Omit<InputProps, "value" | "defaultValue" | "onChange" | "onFocus" | "onBlur" | "onKeyDown" | "type"> & {
  type: "date" | "time" | "number";
  value: string;
  onCommit: (next: string) => void;
}) {
  // null means "not being edited": show the saved value.
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <Input
      {...rest}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => {
        let next = e.target.value;
        let unreadable = e.target.validity.badInput || unfinishedYear(next);
        if (rest.type === "number") {
          const n = Math.round(Number(next));
          unreadable ||= !(Number.isFinite(n) && n >= 1);
          next = String(n);
        }
        setDraft(null);
        if (unreadable) {
          // Half-typed parts live in the DOM, not in state, so reset them there.
          e.target.value = value;
          return;
        }
        // A number typed again as it was still counts: it can confirm a planned default.
        if (next !== value || (rest.type === "number" && draft !== null)) onCommit(next);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}
