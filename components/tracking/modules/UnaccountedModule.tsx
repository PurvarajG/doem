"use client";

import { useState } from "react";
import { fmt, fmtClock } from "@/lib/format";
import { useTasks } from "@/lib/store-context";
import { dayWindow } from "@/lib/tracking-day";
import type { Gap, TrackingSettings } from "@/lib/types";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import ActivityPill from "../ActivityPill";
import GapFillForm from "../GapFillForm";
import { presetChips } from "../presets";

const ITEM = "inline-flex items-center gap-1 whitespace-nowrap";

/** A gap that began before this tracking day started carries over from last night. */
function edgeLabel(gap: Gap, settings: TrackingSettings, dayISO: string): string | null {
  return new Date(gap.startedAt) < dayWindow(dayISO, settings).start ? "Overnight" : null;
}

/** Gaps today: what is missing from the day, and one tap to fill it. Renders the body only. */
export default function GapsTodayModule({ dayISO }: { dayISO: string }) {
  const { gaps, categories, activities, settings, fillGap, offerFillUndo, announce } = useTasks();
  const [expanded, setExpanded] = useState<string | null>(null);

  const { pinned } = presetChips(activities, categories);

  if (gaps.length === 0) {
    return <p className="px-3 py-3 text-body text-ink-3">No gaps today.</p>;
  }

  return (
    <ul className="flex flex-col">
      {gaps.map((gap) => {
        const key = `${gap.startedAt}-${gap.endedAt}`;
        const label = settings ? edgeLabel(gap, settings, dayISO) : null;
        return (
          <li key={key} className="rounded-row border-t border-line px-3 py-3 first:border-t-0">
            <div className="text-body font-medium text-ink">
              {fmtClock(new Date(gap.startedAt))} to {fmtClock(new Date(gap.endedAt))}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-meta text-ink-3">
              <span className={ITEM}>
                <Icon name="clock" size={13} />
                {fmt(gap.minutes)}
              </span>
              <span className={ITEM}>{label ?? "Choose what you were doing"}</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {pinned.slice(0, 4).map(({ activity, category }) => (
                <ActivityPill
                  key={activity.id}
                  color={category.color}
                  name={activity.name}
                  onClick={async () => {
                    const { startedAt, endedAt } = gap;
                    const made = await fillGap({ startedAt, endedAt, categoryId: category.id, activityId: activity.id });
                    if (!made) return;
                    offerFillUndo([made]);
                    announce(`Gap filled, ${fmtClock(new Date(startedAt))} to ${fmtClock(new Date(endedAt))}.`);
                  }}
                />
              ))}
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={expanded === key}
                onClick={() => setExpanded(expanded === key ? null : key)}
              >
                Something else…
              </Button>
            </div>

            {expanded === key && <GapFillForm gap={gap} dayISO={dayISO} onFilled={() => setExpanded(null)} />}
          </li>
        );
      })}
    </ul>
  );
}
