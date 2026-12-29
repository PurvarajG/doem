"use client";

import DayCapacity from "@/components/week/DayCapacity";
import { fmtRange, fmtWeekday } from "@/lib/format";
import { addDays, toISODate } from "@/lib/parse";
import { useTasks } from "@/lib/store-context";
import { carriedTasks, weekHeadline, weekRows } from "@/lib/week-capacity";
import Card, { CardHeader } from "../ui/Card";
import Icon from "../ui/Icon";

/** Weekly reset: the seven days from tomorrow, planned against room, so an overfull one shows before it starts. */
export default function WeekAhead({ now }: { now: Date }): React.ReactElement {
  const { tasks, settings, timeEntries, calendarEvents } = useTasks();
  const todayISO = toISODate(now);
  const data = { entries: timeEntries, events: calendarEvents };
  const rows = weekRows(tasks, todayISO, now, settings, data, addDays(todayISO, 1));

  return (
    <Card aria-labelledby="week-ahead-title">
      <CardHeader
        titleId="week-ahead-title"
        icon={<Icon name="cal" size={16} />}
        title="The week ahead"
        right={fmtRange(rows[0].date, rows[6].date)}
      />
      <p className="px-4 pb-3 text-secondary text-ink-3">{weekHeadline(rows, carriedTasks(tasks, todayISO).length)}</p>
      <ul className="flex flex-col gap-3 px-4 pb-4">
        {rows.map((row) => (
          <li key={row.date} className="grid grid-cols-[56px_minmax(0,1fr)] items-center gap-3">
            <span data-part="day" className="text-secondary text-ink">
              {fmtWeekday(row.date, "short")} {Number(row.date.split("-")[2])}
            </span>
            <DayCapacity
              plannedMinutes={row.plannedMinutes}
              ceilingMinutes={row.ceilingMinutes}
              freeMinutes={row.freeMinutes}
              overByMinutes={row.overByMinutes}
              over={row.over}
              ratio={row.ratio}
              provisional={row.provisional}
              dayLabel={fmtWeekday(row.date)}
            />
          </li>
        ))}
      </ul>
    </Card>
  );
}
