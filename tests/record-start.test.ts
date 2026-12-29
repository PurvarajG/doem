import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestStart } from "../lib/record-start";

const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);
const span = (day: number, from: [number, number], to?: [number, number]) => ({
  startedAt: at(day, ...from).toISOString(),
  endedAt: to && at(day, ...to).toISOString(),
});
const now = at(22, 14, 10);

test("today: the slot that ends now", () => {
  assert.equal(suggestStart([], "2026-12-22", 30, now), "13:40");
});

test("it steps back over what is tracked", () => {
  const spans = [span(22, [13, 0], [14, 0]), span(22, [12, 40], [13, 0])];
  assert.equal(suggestStart(spans, "2026-12-22", 30, now), "12:10");
});

test("a running timer counts up to now", () => {
  assert.equal(suggestStart([span(22, [13, 50])], "2026-12-22", 30, now), "13:20");
});

test("another day ends at 17:00", () => {
  assert.equal(suggestStart([], "2026-12-21", 120, now), "15:00");
  assert.equal(suggestStart([span(21, [16, 0], [17, 0])], "2026-12-21", 120, now), "14:00");
});

test("a day with no room gives the first guess", () => {
  assert.equal(suggestStart([span(21, [0, 0], [24, 0])], "2026-12-21", 60, now), "16:00");
});

test("an entry that started mid-minute ends the slot at that minute", () => {
  const spans = [
    { startedAt: new Date(2026, 11, 22, 13, 0, 30).toISOString(), endedAt: at(22, 14).toISOString() },
  ];
  assert.equal(suggestStart(spans, "2026-12-22", 30, now), "12:30");
});

test("a slot longer than the day so far gives no start", () => {
  assert.equal(suggestStart([], "2026-12-22", 60, at(22, 0, 10)), "");
});

test("a date that cannot be read gives no start", () => {
  assert.equal(suggestStart([], "12026-03-01", 30, now), "");
});
