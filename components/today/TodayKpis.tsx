"use client";

import Kpi from "@/components/ui/Kpi";
import Spark from "@/components/ui/Spark";
import { fmt, fmtHours } from "@/lib/format";
import { overBy, type Capacity } from "@/lib/today";

export default function TodayKpis({
  cap,
  planned,
  tracked,
  weekTracked,
  carriedCount,
}: {
  cap: Capacity;
  /** The whole plan of the last 12 days, today last. */
  planned: number[];
  /** Tracked time of the last 12 days, today last. */
  tracked: number[];
  weekTracked: number;
  carriedCount: number;
}) {
  return (
    <div data-tour="today-kpis" className="grid grid-cols-2 gap-4 rail:grid-cols-4">
      <Kpi
        label="Left to do"
        value={<span className="whitespace-nowrap">{fmt(cap.plannedMinutes)}</span>}
        visual={<Spark values={planned} label="Planned time, last 12 days" />}
        foot={{
          label: <span className="whitespace-nowrap">Planned</span>,
          value: <span className="whitespace-nowrap">{fmt(planned.at(-1) ?? 0)}</span>,
        }}
      />
      <Kpi
        label="Tracked"
        value={<span className="whitespace-nowrap">{fmt(tracked.at(-1) ?? 0)}</span>}
        visual={<Spark values={tracked} label="Tracked time, last 12 days" />}
        foot={{
          label: <span className="whitespace-nowrap">Week so far</span>,
          value: <span className="whitespace-nowrap">{fmtHours(weekTracked)}</span>,
        }}
      />
      <Kpi
        label="Free today"
        value={
          <span
            className={`whitespace-nowrap${cap.over && !cap.dayDone ? " text-hi" : ""}`}
          >
            {cap.dayDone ? (
              "Day's done"
            ) : cap.over ? (
              <>
                <small className="font-sans text-secondary font-normal tracking-normal">Over by</small>{" "}
                {fmt(overBy(cap))}
              </>
            ) : (
              fmt(cap.freeMinutes)
            )}
          </span>
        }
        foot={{
          label: <span className="whitespace-nowrap">{cap.limitMinutes === null ? "Until" : "Daily limit"}</span>,
          value: (
            <span className="whitespace-nowrap">
              {cap.limitMinutes === null ? cap.endLabel : fmt(cap.limitMinutes)}
            </span>
          ),
        }}
      />
      <Kpi
        label="Carried over"
        value={carriedCount}
        unit={carriedCount === 1 ? "task" : "tasks"}
        foot={{
          label: (
            <a
              href="#carried-over"
              className="font-medium text-ink-2 hover:text-ink"
            >
              Reschedule
            </a>
          ),
          value: "",
        }}
      />
    </div>
  );
}
