"use client";

import { useRef, useState } from "react";
import PlanHours from "@/components/PlanHours";
import QuickAdd from "@/components/QuickAdd";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import { useTasks } from "@/lib/store-context";
import { startTour } from "@/lib/tour";
import { PLAN_MINUTES_DEFAULT } from "@/lib/types";
import { isNewInstall } from "@/lib/welcome";
import { markWhatsNewSeen } from "@/lib/whats-new";

type Stage = "hours" | "task" | "tour";

/**
 * The first thing a new install shows: what Doem does, the hours question, a
 * first task, and the tour. Release notes would mean nothing here, so leaving
 * the first card marks them as seen.
 */
export default function Welcome() {
  const api = useTasks();
  const [stage, setStage] = useState<Stage | "closed" | null>(null);
  const [minutes, setMinutes] = useState(PLAN_MINUTES_DEFAULT);
  const [added, setAdded] = useState(false);
  const continueRef = useRef<HTMLButtonElement>(null);

  // Held from here on: the first answer or task would make the install look used.
  if (stage === null && isNewInstall(api)) setStage("hours");

  function close() {
    markWhatsNewSeen();
    setStage("closed");
  }

  if (stage === null || stage === "closed") return null;

  if (stage === "hours") {
    return (
      <Dialog
        open
        onClose={close}
        dismissible={false}
        initialFocusRef={continueRef}
        title="Welcome to Doem"
        description="Doem helps you plan a day that fits, then shows you where the time went."
        actions={
          <Button
            ref={continueRef}
            variant="primary"
            onClick={() => {
              markWhatsNewSeen();
              void api.patchSettings({ planMinutes: minutes });
              setStage("task");
            }}
          >
            Continue
          </Button>
        }
      >
        <PlanHours value={minutes} onChange={setMinutes} />
      </Dialog>
    );
  }

  if (stage === "task") {
    return (
      <Dialog
        key="task"
        open
        onClose={close}
        dismissible={false}
        title="What's one thing to do today?"
        description="Type it and press Return. Add 20m for how long it takes, or a day such as friday."
        actions={<Button onClick={() => setStage("tour")}>Skip</Button>}
      >
        <QuickAdd
          placeholder="Call the printer 20m"
          onSaved={() => {
            setAdded(true);
            setStage("tour");
          }}
        />
      </Dialog>
    );
  }

  return (
    <Dialog
      key="tour"
      open
      onClose={close}
      title={added ? "Your first task is in" : "You're ready"}
      description="The tour walks through a day in Doem on your own pages. You can also start it later from the menu at the bottom of the sidebar."
      actions={
        <>
          <Button onClick={close}>Not now</Button>
          <Button
            variant="primary"
            onClick={() => {
              close();
              startTour();
            }}
          >
            Take the tour
          </Button>
        </>
      }
    />
  );
}
