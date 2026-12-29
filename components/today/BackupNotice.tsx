"use client";

import { useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Icon from "@/components/ui/Icon";
import { fmtDate } from "@/lib/format";
import { useTasks } from "@/lib/store-context";
import { request } from "@/lib/store-context/request";

type Status = { late: boolean; last: string | null };

const HOUR = 60 * 60 * 1000;

/** Says when the last backup is too old. The server decides what that is. */
export default function BackupNotice({ todayISO }: { todayISO: string }) {
  const { announce } = useTasks();
  /** Null unless the server last said late. `failed` stays until it says otherwise. */
  const [notice, setNotice] = useState<{ last: string | null; failed: boolean } | null>(null);
  const [trying, setTrying] = useState(false);
  // Answers can come out of order, so each question is numbered and an older one is dropped.
  const questions = useRef({ asked: 0, heard: 0, busy: false });

  useEffect(() => {
    const q = questions.current;
    const check = () => {
      if (q.busy) return; // The try under way answers the same question.
      const mine = ++q.asked;
      void request<Status>("/api/backup").then(
        ({ late, last }) => {
          if (mine <= q.heard) return;
          q.heard = mine;
          setNotice((shown) => (late ? { last, failed: shown?.failed ?? false } : null));
        },
        () => {}, // No answer changes nothing.
      );
    };
    check();
    const hourly = setInterval(check, HOUR);
    window.addEventListener("focus", check);
    return () => {
      q.heard = ++q.asked; // Nothing still on its way counts.
      clearInterval(hourly);
      window.removeEventListener("focus", check);
    };
  }, []);

  if (!notice) return null;

  async function tryAgain() {
    const q = questions.current;
    const mine = (q.heard = ++q.asked);
    q.busy = true;
    setTrying(true);
    const answer = await request<Status>("/api/backup", { method: "POST" }).catch(() => null);
    q.busy = false;
    if (mine !== q.heard) return; // The notice has gone from the page.
    setTrying(false);
    if (answer && !answer.late) {
      setNotice(null);
      announce("Backed up.");
    } else {
      setNotice((shown) => shown && { last: answer ? answer.last : shown.last, failed: true });
    }
  }

  return (
    <Card>
      <div role="status" className="flex items-center gap-3 px-4 py-3">
        <Icon name="folder" size={14} className="shrink-0 text-ink-3" />
        <div className="min-w-0 flex-1">
          <p className="text-body text-ink-2">
            {notice.last ? `No backup since ${fmtDate(notice.last, todayISO)}.` : "Doem hasn't backed up your data yet."}
          </p>
          <p className="text-meta text-ink-3">
            {notice.failed
              ? "That didn't work. The reason is in doem.log, in Doem's data folder."
              : "Your tasks are safe, but there is no recent copy if your data won't open. Check that this Mac has free space, then try again."}
          </p>
        </div>
        <Button variant="ghost" size="sm" loading={trying} onClick={() => void tryAgain()}>
          Try again
        </Button>
      </div>
    </Card>
  );
}
