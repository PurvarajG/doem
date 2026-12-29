"use client";

import Segmented from "@/components/ui/Segmented";
import { fmt } from "@/lib/format";

const OPTIONS = [4, 5, 6, 7, 8, 10].map((h) => ({ value: String(h * 60), label: fmt(h * 60) }));

/** The one planning question, asked in the welcome and once in What's new. */
export default function PlanHours({
  value,
  onChange,
}: {
  /** Null shows no choice made. */
  value: number | null;
  onChange: (minutes: number) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body font-medium text-ink">How many hours can you plan in a day?</p>
      <Segmented
        ariaLabel="Hours you can plan in a day"
        value={value === null ? "" : String(value)}
        onChange={(v) => onChange(Number(v))}
        options={OPTIONS}
        className="self-start"
      />
      <p className="text-meta text-ink-3">
        Tasks and events together. Doem warns you past this. Change it any time in Settings.
      </p>
    </div>
  );
}
