"use client";

import { useState } from "react";
import SettingRow from "@/components/settings/SettingRow";
import Button from "@/components/ui/Button";
import { fmtDate } from "@/lib/format";

/** `backups` is null outside the desktop app, which is the only place they are made. */
export default function DataSection({ backups }: { backups: { dir: string; last: string | null } | null }) {
  const [state, setState] = useState<"idle" | "saving" | "failed">("idle");

  // Fetched first, then saved: a plain link would fail without a word.
  async function exportEverything() {
    setState("saving");
    try {
      const res = await fetch("/api/export");
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = /filename="(.+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "doem-export.json";
      link.click();
      // The browser reads the blob after the click returns.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  return (
    <ul className="task-list px-2 pb-2">
      <SettingRow
        label="Export everything"
        description={
          <>
            One JSON file with your projects, tasks, time, notes and reviews, Trash included.
            {state === "failed" && (
              <span role="alert" className="mt-1 block text-hi">
                The export didn&apos;t work. Try again.
              </span>
            )}
          </>
        }
        control={
          <Button variant="chip" size="sm" loading={state === "saving"} onClick={exportEverything}>
            Export
          </Button>
        }
      />
      {backups && (
        <SettingRow
          label="Daily backups"
          description={
            <>
              Doem copies your data once a day and keeps the last 7 copies on this Mac. If your data
              can&apos;t be opened, Doem offers to restore one.{" "}
              <span className="mt-1 block break-all font-mono">{backups.dir}</span>
            </>
          }
          control={
            <span className="text-meta text-ink-3">
              {backups.last ? `Last backup: ${fmtDate(backups.last)}` : "No backup yet"}
            </span>
          }
        />
      )}
    </ul>
  );
}
