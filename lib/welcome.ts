import type { Project, Task, TimeEntry, TrackingSettings } from "./types";
import { WHATS_NEW_SEEN_KEY } from "./whats-new";

/** Any version of the release notes was closed on this Mac, so it isn't new to Doem. */
function sawAnyRelease(): boolean {
  try {
    return localStorage.getItem(WHATS_NEW_SEEN_KEY) !== null;
  } catch {
    // Storage unavailable: treat as known, so the welcome never nags on every load.
    return true;
  }
}

/** Nothing made, nothing tracked, no hours chosen, and no release notes ever closed here. */
export function isNewInstall(data: {
  ready: boolean;
  tasks: Task[];
  projects: Project[];
  timeEntries: TimeEntry[];
  settings: TrackingSettings | null;
}): boolean {
  return (
    data.ready &&
    !!data.settings &&
    data.settings.planMinutes == null &&
    data.tasks.length === 0 &&
    data.projects.length === 0 &&
    data.timeEntries.length === 0 &&
    !sawAnyRelease()
  );
}
