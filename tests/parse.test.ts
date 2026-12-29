import { test } from "node:test";
import assert from "node:assert/strict";
import { nextOccurrence, nextRepeat, parseDateToken, parseQuickAdd } from "../lib/parse";
import type { Recurrence } from "../lib/types";

// Thursday 12 November 2026.
const NOW = new Date(2026, 10, 12, 9, 0);
const TODAY = "2026-11-12";
const p = (s: string, opts?: Parameters<typeof parseQuickAdd>[2]) => parseQuickAdd(s, NOW, opts);

test("no day token leaves scheduled undefined", () => {
  const r = p("call dentist");
  assert.equal(r.scheduled, undefined);
  assert.equal(r.title, "call dentist");
  assert.equal(r.minutes, 30);
});

test("nodate gives null", () => {
  assert.equal(p("idea nodate").scheduled, null);
  assert.equal(p("idea NODATE").title, "idea");
});

test("tom, tod and inbox are ordinary words", () => {
  for (const line of ["Email Tom about rent", "Call Tod", "Lunch with Tom", "Clear inbox zero", "Empty my inbox"]) {
    assert.equal(p(line).title, line);
    assert.equal(p(line).scheduled, undefined, line);
  }
});

test("everyday words inside a title stay in it", () => {
  for (const line of [
    "Buy sun cream",
    "They sat down with legal",
    "Print 3d model for Sam",
    "Render in 3d software",
    "Write weekly report",
    "Email Jan about May",
  ]) {
    const r = p(line);
    assert.equal(r.title, line);
    assert.equal(r.scheduled, undefined, line);
    assert.equal(r.recurrence, undefined, line);
    assert.equal(r.minutes, 30, line);
  }
});

test("the same words count at the end of the line, among other details", () => {
  const gym = p("Gym sat 3pm #health");
  assert.equal(gym.title, "Gym");
  assert.equal(gym.scheduled, "2026-11-14");
  assert.equal(p("Buy sun cream sun").title, "Buy sun cream");
  assert.equal(p("Buy sun cream sun").scheduled, "2026-11-15");
  assert.equal(p("Rebuild the shed 3d p1").minutes, 3 * 24 * 60);
  assert.equal(p("Chase invoice in 3d").scheduled, "2026-11-15");
  assert.deepEqual(p("Weekly report weekly 1h").recurrence, { freq: "weekly", interval: 1 });
  assert.equal(p("Weekly report weekly 1h").title, "Weekly report");
});

test("a full weekday name still counts anywhere", () => {
  const r = p("call dentist friday about the crown");
  assert.equal(r.scheduled, "2026-11-13");
  assert.equal(r.title, "call dentist about the crown");
});

test("wed counts anywhere, like thu", () => {
  const r = p("Lunch wed with Sam");
  assert.equal(r.title, "Lunch with Sam");
  assert.equal(r.scheduled, "2026-11-18");
  assert.equal(p("Lunch wed").scheduled, "2026-11-18");
  assert.equal(p("They sat down with legal").scheduled, undefined);
});

test("simple day tokens", () => {
  assert.equal(p("a today").scheduled, TODAY);
  assert.equal(p("a tomorrow").scheduled, "2026-11-13");
  assert.equal(p("a tmrw").scheduled, "2026-11-13");
  assert.equal(p("a thu").scheduled, "2026-11-19"); // never today
  assert.equal(p("a mon").scheduled, "2026-11-16");
  assert.equal(p("a monkey").scheduled, undefined);
  assert.equal(p("a monkey").title, "a monkey");
});

test("relative tokens", () => {
  assert.equal(p("a +3d").scheduled, "2026-11-15");
  assert.equal(p("a +2w").scheduled, "2026-11-26");
  assert.equal(p("a +1m").scheduled, "2026-12-12");
  assert.equal(p("a in 3d").scheduled, "2026-11-15");
  assert.equal(p("a in 2w").scheduled, "2026-11-26");
  assert.equal(p("a in 1m").scheduled, "2026-12-12");
  assert.equal(p("a in 3d").title, "a");
});

test("month and day forms", () => {
  assert.equal(p("a nov12").scheduled, "2026-11-12");
  assert.equal(p("a 12nov").scheduled, "2026-11-12");
  assert.equal(p("a nov 20").scheduled, "2026-11-20");
  assert.equal(p("a 20 nov").scheduled, "2026-11-20");
  assert.equal(p("a dec 3").title, "a");
  assert.equal(p("a dec 3").scheduled, "2026-12-03");
});

test("next-year wrap", () => {
  assert.equal(p("a jan 3").scheduled, "2027-01-03");
  assert.equal(p("a jan3").scheduled, "2027-01-03");
  assert.equal(p("a nov11").scheduled, "2027-11-11");
});

test("slash dates follow dateOrder", () => {
  assert.equal(p("a 11/12").scheduled, "2026-12-11");
  assert.equal(p("a 11/12", { dateOrder: "dmy" }).scheduled, "2026-12-11");
  assert.equal(p("a 11/12", { dateOrder: "mdy" }).scheduled, "2026-11-12");
});

test("ISO date", () => {
  assert.equal(p("a 2026-11-20").scheduled, "2026-11-20");
  assert.equal(p("a 2026-02-30").scheduled, undefined);
});

test("invalid dates stay in the title", () => {
  for (const bad of ["31/02", "nov31", "nov 31", "31 nov", "30/13"]) {
    const r = p(`a ${bad}`);
    assert.equal(r.scheduled, undefined, bad);
    assert.equal(r.title, `a ${bad}`, bad);
  }
});

test("next week, eow, wknd", () => {
  assert.equal(p("a next week").scheduled, "2026-11-16");
  assert.equal(p("a next week").title, "a");
  assert.equal(p("a nextweek").scheduled, "2026-11-16");
  assert.equal(p("a eow").scheduled, "2026-11-13");
  assert.equal(p("a wknd").scheduled, "2026-11-14");
  // today on the target day
  assert.equal(parseDateToken("eow", "2026-11-13"), "2026-11-13");
  assert.equal(parseDateToken("wknd", "2026-11-14"), "2026-11-14");
  assert.equal(parseDateToken("nextweek", "2026-11-16"), "2026-11-23");
});

test("11:12 is a time, not a date", () => {
  const r = p("a 11:12");
  assert.equal(r.dueTime, "11:12");
  assert.equal(r.scheduled, undefined);
});

test("from: and until:", () => {
  const r = p("a from:nov20 until:2026-12-01");
  assert.equal(r.startOn, "2026-11-20");
  assert.equal(r.expiresOn, "2026-12-01");
  assert.equal(r.title, "a");
  assert.equal(r.scheduled, undefined);
  assert.equal(p("a from:mon").startOn, "2026-11-16");
  assert.equal(p("a from:bogus").title, "a from:bogus");
});

test("reminder lead time does not collide with estimate", () => {
  const r = p("a !10m 30m");
  assert.equal(r.reminderMinutes, 10);
  assert.equal(r.minutes, 30);
  assert.equal(p("a !1h").reminderMinutes, 60);
  assert.equal(p("a 30m").reminderMinutes, undefined);
});

test("hours and minutes next to each other add up", () => {
  assert.equal(p("Fix the api 1h 30m").minutes, 90);
  assert.equal(p("Fix the api 1h 30m").title, "Fix the api");
  assert.equal(p("Fix the api 1h30m p1").minutes, 90);
  // Apart, the last one wins, as before.
  assert.equal(p("a 1h p1 30m").minutes, 30);
});

test("taken marks the words that leave the title, by position in the typed line", () => {
  const typed = (line: string) => p(line).taken.map((t) => line.slice(t.start, t.end));
  assert.deepEqual(typed("Email Tom  tomorrow 1h 30m p1 #rent"), ["tomorrow", "1h 30m", "p1", "#rent"]);
  assert.deepEqual(typed("Buy sun cream"), []);
  assert.deepEqual(typed("  Gym sat"), ["sat"]);
  assert.equal(p("Fix it #ops #web").taken.length, 1, "only the first #name is used");
});

const PROJECTS = [
  { name: "Pricing" },
  { name: "Pricing Page" },
  { name: "Mobile App" },
  { name: "Old Site", archived: true },
  { name: "12" },
];
const inProjects = (line: string) => p(line, { projects: PROJECTS });

test("#name reaches a project with spaces, taking the longest name that fits", () => {
  const r = inProjects("Draft FAQ 30m #pricing page tomorrow");
  assert.equal(r.projectName, "Pricing Page");
  assert.equal(r.title, "Draft FAQ");
  assert.equal(r.minutes, 30);
  assert.equal(r.scheduled, "2026-11-13");
  assert.equal(inProjects("#Mobile App fix login").title, "fix login");
  assert.equal(inProjects("Draft #Pricing copy").projectName, "Pricing");
  assert.equal(inProjects("Draft #Pricing copy").title, "Draft copy");
  assert.equal(inProjects("Tidy #Old Site").projectName, "Old", "an archived project never matches");
});

test("quotes end a #name where the user says", () => {
  const r = inProjects('Draft #"Pricing" page copy');
  assert.equal(r.projectName, "Pricing");
  assert.equal(r.title, "Draft page copy");
  const fresh = inProjects('Plan #"Summer Trip" 20m');
  assert.equal(fresh.projectName, "Summer Trip");
  assert.equal(fresh.title, "Plan");
  assert.equal(inProjects('Say #"hello there').title, "Say there", "an open quote is one word, as before");
});

test("an unknown #name is still one word, and a bare number is not a name", () => {
  assert.equal(inProjects("Plan #holiday trip").projectName, "holiday");
  assert.equal(p("Fix bug #12 in api").projectName, undefined);
  assert.equal(p("Fix bug #12 in api").title, "Fix bug #12 in api");
  assert.equal(inProjects("Fix bug #12 in api").projectName, "12", "unless a project has that name");
});

test("lone * commits", () => {
  assert.equal(p("a *").commit, true);
  assert.equal(p("a *").title, "a");
  assert.equal(p("a b*").commit, undefined);
});

test("recurrence tokens, TK-063 and TK-065 still parse", () => {
  const r = p("call dentist thu 30m p1 3pm weekly #health @calls");
  assert.deepEqual(r.recurrence, { freq: "weekly", interval: 1 });
  assert.equal(r.projectName, "health");
  assert.deepEqual(r.tags, ["calls"]);
  assert.equal(r.priority, 1);
  assert.equal(r.dueTime, "15:00");
  assert.equal(r.scheduled, "2026-11-19");
  assert.deepEqual(p("a every2w").recurrence, { freq: "weekly", interval: 2 });
});

test("weekly! and when done mean from done", () => {
  assert.deepEqual(p("a weekly!").recurrence, { freq: "weekly", interval: 1, from: "done" });
  assert.deepEqual(p("a every2w!").recurrence, { freq: "weekly", interval: 2, from: "done" });
  const r = p("water plants weekly when done");
  assert.deepEqual(r.recurrence, { freq: "weekly", interval: 1, from: "done" });
  assert.equal(r.title, "water plants");
  assert.equal(p("a weekly when").title, "a weekly when");
  assert.equal(p("a bogus!").title, "a bogus!");
});

test("every and a weekday repeats weekly from that day", () => {
  const weekly = { freq: "weekly", interval: 1 };
  const standup = p("Standup every monday 9am");
  assert.equal(standup.title, "Standup");
  assert.equal(standup.scheduled, "2026-11-16");
  assert.deepEqual(standup.recurrence, weekly);
  assert.equal(standup.dueTime, "09:00");

  const lunch = p("Every Wed team lunch");
  assert.equal(lunch.title, "team lunch");
  assert.equal(lunch.scheduled, "2026-11-18");
  assert.deepEqual(lunch.recurrence, weekly);

  const gym = p("Gym every sun");
  assert.equal(gym.title, "Gym");
  assert.equal(gym.scheduled, "2026-11-15");
  assert.deepEqual(gym.recurrence, weekly);

  // A date typed later in the line replaces the weekday's date.
  assert.equal(p("Standup every monday 20 nov").scheduled, "2026-11-20");
});

test("every day, week and month repeat at the end of the line only", () => {
  const stretch = p("Stretch every day");
  assert.equal(stretch.title, "Stretch");
  assert.equal(stretch.scheduled, undefined);
  assert.deepEqual(stretch.recurrence, { freq: "daily", interval: 1 });
  assert.deepEqual(p("Review goals every week p1").recurrence, { freq: "weekly", interval: 1 });
  assert.deepEqual(p("Pay rent every month").recurrence, { freq: "monthly", interval: 1 });

  const guide = p("Read every day carry guide");
  assert.equal(guide.title, "Read every day carry guide");
  assert.equal(guide.recurrence, undefined);
});

test("both words of every monday are marked", () => {
  assert.deepEqual(p("Standup every monday").taken, [{ start: 8, end: 20 }]);
});

test("other uses of every stay words", () => {
  assert.equal(p("every other monday").recurrence, undefined);
  assert.equal(p("Email every client").title, "Email every client");
  for (const line of ["Water plants every 2 weeks", "Check mail every weekday"]) {
    assert.equal(p(line).title, line);
    assert.equal(p(line).recurrence, undefined, line);
  }
});

test("nextOccurrence rolls forward past today", () => {
  // Weekly from 1 Oct, finished 9 Nov: lands on or after 10 Nov, on the weekly grid.
  const n = nextOccurrence("2026-10-01", { freq: "weekly", interval: 1 }, "2026-11-09");
  assert.equal(n, "2026-11-12");
  assert.ok(n >= "2026-11-10");
  // Always at least one step, even when scheduled is in the future.
  assert.equal(nextOccurrence("2026-11-20", { freq: "weekly", interval: 1 }, "2026-11-09"), "2026-11-27");
  // Strictly after today.
  assert.equal(nextOccurrence("2026-11-05", { freq: "weekly", interval: 1 }, "2026-11-12"), "2026-11-19");
});

test("nextOccurrence from done counts from today", () => {
  const r = { freq: "weekly", interval: 2, from: "done" } as const;
  assert.equal(nextOccurrence("2026-10-01", r, "2026-11-09"), "2026-11-23");
  assert.equal(nextOccurrence("2026-10-01", { ...r, freq: "daily", interval: 3 }, "2026-11-09"), "2026-11-12");
  assert.equal(nextOccurrence("2026-10-01", { ...r, freq: "monthly", interval: 1 }, "2026-01-31"), "2026-02-28");
});

test("nextOccurrence daily and monthly roll-forward", () => {
  assert.equal(nextOccurrence("2026-11-01", { freq: "daily", interval: 1 }, "2026-11-09"), "2026-11-10");
  assert.equal(nextOccurrence("2026-11-01", { freq: "daily", interval: 3 }, "2026-11-09"), "2026-11-10");
  assert.equal(nextOccurrence("2026-01-15", { freq: "monthly", interval: 1 }, "2026-01-15"), "2026-02-15");
  assert.equal(nextOccurrence("2026-01-15", { freq: "monthly", interval: 1 }, "2026-04-20"), "2026-05-15");
  // Clamped, and each step is computed from the original day-of-month.
  assert.equal(nextOccurrence("2026-01-31", { freq: "monthly", interval: 1 }, "2026-01-31"), "2026-02-28");
  assert.equal(nextOccurrence("2026-01-31", { freq: "monthly", interval: 1 }, "2026-03-01"), "2026-03-31");
  assert.equal(nextOccurrence("2028-01-31", { freq: "monthly", interval: 1 }, "2028-02-01"), "2028-02-29");
});

/** Finishes each copy on its own date, feeding every result into the next call. */
function chain(date: string, rule: Recurrence, steps: number) {
  const out: ReturnType<typeof nextRepeat>[] = [];
  for (let i = 0; i < steps; i++) {
    const next = nextRepeat(date, rule, date);
    out.push(next);
    date = next.scheduled;
    rule = next.recurrence;
  }
  return out;
}

const MONTHLY: Recurrence = { freq: "monthly", interval: 1 };

test("a monthly repeat on the 31st comes back to the 31st", () => {
  assert.deepEqual(chain("2027-01-31", MONTHLY, 4), [
    { scheduled: "2027-02-28", recurrence: { ...MONTHLY, day: 31 } },
    { scheduled: "2027-03-31", recurrence: MONTHLY },
    { scheduled: "2027-04-30", recurrence: { ...MONTHLY, day: 31 } },
    { scheduled: "2027-05-31", recurrence: MONTHLY },
  ]);
});

test("a leap year and the 30th", () => {
  assert.deepEqual(chain("2028-01-30", MONTHLY, 2), [
    { scheduled: "2028-02-29", recurrence: { ...MONTHLY, day: 30 } },
    { scheduled: "2028-03-30", recurrence: MONTHLY },
  ]);
});

test("a late finish skips months and still aims for the anchor", () => {
  const held = { ...MONTHLY, day: 31 };
  assert.deepEqual(nextRepeat("2027-02-28", held, "2027-06-10"), {
    scheduled: "2027-06-30",
    recurrence: held,
  });
  assert.deepEqual(nextRepeat("2027-02-28", held, "2027-07-01"), {
    scheduled: "2027-07-31",
    recurrence: MONTHLY,
  });
  assert.equal(nextOccurrence("2027-02-28", held, "2027-02-28"), "2027-03-31");
});

test("a moved copy follows its new date", () => {
  assert.deepEqual(nextRepeat("2027-02-20", { ...MONTHLY, day: 31 }, "2027-02-20"), {
    scheduled: "2027-03-20",
    recurrence: MONTHLY,
  });
});

test("day is dropped for other repeats", () => {
  const weekly: Recurrence = { freq: "weekly", interval: 1 };
  const daily: Recurrence = { freq: "daily", interval: 1 };
  const done: Recurrence = { ...MONTHLY, from: "done" };
  for (const rule of [weekly, daily, done]) {
    assert.deepEqual(nextRepeat("2027-02-28", { ...rule, day: 31 }, "2027-02-28").recurrence, rule);
  }
  // From "done" the date is one step from today, so a short month sets no day either.
  assert.deepEqual(nextRepeat("2027-01-31", done, "2027-01-31"), {
    scheduled: "2027-02-28",
    recurrence: done,
  });
});
