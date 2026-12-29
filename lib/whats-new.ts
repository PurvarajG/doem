import type { IconName } from "@/components/ui/Icon";

/** Bump when the list below changes, so the sheet opens once more for everyone. */
export const WHATS_NEW_VERSION = "1.2.0";
export const WHATS_NEW_SEEN_KEY = "doem.whatsNewSeen";
/** Dispatched on window to open the sheet from anywhere (the profile menu). */
export const WHATS_NEW_OPEN_EVENT = "doem:whats-new";

/** Where "Show me" goes. `project` means the first active project's board. */
export type WhatsNewTarget = "project" | "inbox" | "upcoming" | "archived" | "tracking" | "data" | "reset";

export type WhatsNewItem = {
  icon: IconName;
  title: string;
  body: string;
  target?: WhatsNewTarget;
};

export const WHATS_NEW: { title: string; items: WhatsNewItem[] }[] = [
  {
    title: "Your day",
    items: [
      {
        icon: "target",
        title: "A day holds 8 hours",
        body: "Doem now warns you when tasks and meetings pass 8 hours, not after your whole waking day. Set your own number in Settings.",
      },
      {
        icon: "chart",
        title: "Totals that agree",
        body: "Meetings come off your free time, long tasks are shared over their days, and tracked time is the same on every page.",
        target: "upcoming",
      },
    ],
  },
  {
    title: "Getting things in",
    items: [
      {
        icon: "plus",
        title: "Quick add keeps your words",
        body: "Names like Tom stay in the title, and words that will leave it are marked before you press Return. Type # to pick a project.",
        target: "inbox",
      },
      {
        icon: "repeat",
        title: "Repeats that carry on",
        body: "The next copy keeps its checklist, monthly tasks stay on the 31st, and you can type every monday.",
      },
    ],
  },
  {
    title: "Weekly reset",
    items: [
      {
        icon: "cal",
        title: "The weekly reset waits for you",
        body: "Today offers it from your reset day until you finish it, and it shows whether the week ahead fits.",
        target: "reset",
      },
      {
        icon: "paper",
        title: "Readable Gone quiet titles",
        body: "Task titles in Gone quiet stay readable at the default window width in Comfortable density.",
      },
    ],
  },
  {
    title: "Nothing lost",
    items: [
      {
        icon: "check",
        title: "What you type is saved",
        body: "Notes save as you type. Undo brings back a deleted time entry. Finishing or trashing a task stops its timer.",
      },
      {
        icon: "folder",
        title: "A backup every day",
        body: "Doem keeps the last 7 daily copies on this Mac, and offers to put one back if your data ever won't open.",
      },
      {
        icon: "list",
        title: "Export everything",
        body: "Settings saves all your data as one JSON file.",
        target: "data",
      },
    ],
  },
  {
    title: "Desktop",
    items: [
      {
        icon: "monitor",
        title: "Claude Code awareness stays off",
        body: "When Claude Code awareness is off, Doem reads no Claude Code files, including at launch.",
      },
    ],
  },
];

export function hasSeenWhatsNew(): boolean {
  try {
    return localStorage.getItem(WHATS_NEW_SEEN_KEY) === WHATS_NEW_VERSION;
  } catch {
    // Storage unavailable: treat as seen so the sheet never nags on every load.
    return true;
  }
}

export function markWhatsNewSeen(): void {
  try {
    localStorage.setItem(WHATS_NEW_SEEN_KEY, WHATS_NEW_VERSION);
  } catch {
    // Not remembered; harmless.
  }
}

export function openWhatsNew(): void {
  window.dispatchEvent(new Event(WHATS_NEW_OPEN_EVENT));
}
