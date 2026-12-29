"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import BrainDumpCard from "@/components/wrap/BrainDumpCard";
import DayCheck from "@/components/wrap/DayCheck";
import EstimateMisses from "@/components/wrap/EstimateMisses";
import ExpiredNotice from "@/components/wrap/ExpiredNotice";
import GoneQuiet from "@/components/wrap/GoneQuiet";
import InboxTriage from "@/components/wrap/InboxTriage";
import TomorrowCard from "@/components/wrap/TomorrowCard";
import WeekAhead from "@/components/wrap/WeekAhead";
import WeekNumbers from "@/components/wrap/WeekNumbers";
import WrapDone from "@/components/wrap/WrapDone";
import Button from "@/components/ui/Button";
import PageHead from "@/components/ui/PageHead";
import { trackedMinutes } from "@/lib/day-numbers";
import { fmtDayLong, fmtWeekday } from "@/lib/format";
import { toISODate } from "@/lib/parse";
import { useTasks } from "@/lib/store-context";
import { useNow } from "@/lib/useNow";
import { useWindowTitle } from "@/lib/useWindowTitle";
import { useShowsReset, useWeeklyReset } from "@/lib/useWeeklyReset";
import {
  calmLine,
  doneOn,
  estimateMisses,
  goneQuiet,
  tomorrowTasks,
  weekNumbers,
} from "@/lib/wrap";

export default function WrapPage() {
  return (
    <Suspense fallback={null}>
      <Wrap />
    </Suspense>
  );
}

function Wrap() {
  const router = useRouter();
  const params = useSearchParams();
  const { tasks, timeEntries, recentSegments, ready, finishReset, offerUndo } = useTasks();
  const now = useNow();
  const showsReset = useShowsReset();
  // Finishing would turn this back into the daily wrap before Today has loaded.
  const [finishing, setFinishing] = useState(false);
  const reset = finishing || showsReset;
  const { day: resetDay, done: resetDone } = useWeeklyReset();

  // Not before the data is in: on a first load Next writes the layout's title after this page mounts.
  useWindowTitle(!ready || reset === null ? undefined : reset ? "Weekly reset" : "Wrap up", params);

  if (!now || !ready || reset === null) return null;

  const todayISO = toISODate(now);

  async function finish(day: string) {
    setFinishing(true);
    if (!(await finishReset(day, true))) {
      setFinishing(false);
      return;
    }
    offerUndo("Weekly reset finished", async () => {
      await finishReset(day, false);
    });
    router.push("/");
  }

  const done = doneOn(tasks, todayISO);
  const tracked = trackedMinutes(recentSegments, todayISO, now);
  const { planned, carried } = tomorrowTasks(tasks, todayISO);
  const dateDim = `${fmtWeekday(todayISO)} ${fmtDayLong(todayISO)}`;

  return (
    <PageHead
      title={reset ? "Weekly reset" : "Wrap up"}
      dim={dateDim}
      subtitle={calmLine(done.length, tracked)}
      actions={
        reset && resetDay && resetDone === false ? (
          <Button variant="primary" loading={finishing} onClick={() => void finish(resetDay)}>
            Finish the reset
          </Button>
        ) : undefined
      }
      headerExtra={reset ? <WeekNumbers numbers={weekNumbers(tasks, timeEntries, recentSegments, todayISO, now)} /> : undefined}
      rail={
        <>
          {reset && <WeekAhead now={now} />}
          <EstimateMisses misses={estimateMisses(tasks, timeEntries, todayISO, now)} />
          <DayCheck dayISO={todayISO} />
          {reset && <BrainDumpCard />}
        </>
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <ExpiredNotice todayISO={todayISO} />
        <WrapDone tasks={done} trackedMinutes={tracked} />
        <TomorrowCard planned={planned} carried={carried} todayISO={todayISO} />
        {reset && <InboxTriage todayISO={todayISO} />}
        {reset && <GoneQuiet tasks={goneQuiet(tasks, timeEntries, todayISO)} todayISO={todayISO} />}
      </div>
    </PageHead>
  );
}
