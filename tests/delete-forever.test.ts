import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { DELETE as deleteForever } from "../app/api/tasks/[id]/forever/route";
import { freshDb, type TestDb } from "./helpers/db";

let db: TestDb;

before(async () => {
  db = await freshDb();
});
after(async () => db.close());

const DAY = ["2026-04-05T00:00:00.000Z", "2026-04-06T00:00:00.000Z"] as const;

function call(id: string) {
  return deleteForever(new Request(`https://app.test/api/tasks/${id}/forever`, { method: "DELETE" }), {
    params: Promise.resolve({ id }),
  });
}

test("deleting a task forever keeps its tracked time, named after the task", async () => {
  const t = await db.store.addTask({ title: "Quarterly report", scheduled: null, minutes: 30, priority: 0 });
  const plain = await db.store.addManualEntry({ taskId: t.id, startedAt: "2026-04-05T09:00:00.000Z", minutes: 45 });
  const noted = await db.store.addManualEntry({
    taskId: t.id,
    startedAt: "2026-04-05T11:00:00.000Z",
    minutes: 15,
    note: "charts",
  });
  await db.store.trashTask(t.id);

  assert.equal((await call(t.id)).status, 204);

  assert.equal(await db.store.getTask(t.id), null);
  const kept = await db.store.listSegments(...DAY);
  assert.deepEqual(
    kept.map((s) => [s.id, s.taskId, s.note]),
    [
      [plain.id, undefined, "Quarterly report"],
      [noted.id, undefined, "Quarterly report: charts"],
    ],
  );
});

test("a timer still running on the task is stopped, not left without one", async () => {
  const t = await db.store.addTask({ title: "Still running", scheduled: null, minutes: 30, priority: 0 });
  await db.store.startTimer(t.id);
  await call(t.id);
  assert.equal(await db.store.runningSegment(), null);
});
