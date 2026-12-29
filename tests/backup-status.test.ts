import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { backupStatus, query, resetDriverForTests } from "../lib/db";
import { addDays, toISODate } from "../lib/parse";

const today = () => toISODate(new Date());
const daysAgo = (n: number) => addDays(today(), -n);

/** A data folder as an older version left it: tasks, but none of the newer tables. */
async function olderData(t: test.TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), "doem-status-"));
  t.after(() => {
    // A folder a case made unwritable can't be emptied until it is writable again.
    if (existsSync(path.join(root, "backups"))) chmodSync(path.join(root, "backups"), 0o700);
    rmSync(root, { recursive: true, force: true });
  });
  const dir = path.join(root, "pglite");
  const db = new PGlite(dir);
  await db.exec(readFileSync("lib/schema.sql", "utf8"));
  await db.exec("drop table board_templates");
  await db.close();
  return { root, dir };
}

/** A start of the app, with a backup folder holding copies from `copies` days ago. */
async function start(t: test.TestContext, { copies = [] as number[], writable = true } = {}) {
  const { root, dir } = await olderData(t);
  const backups = path.join(root, "backups");
  mkdirSync(backups);
  for (const ago of copies) writeFileSync(path.join(backups, `doem-${daysAgo(ago)}.tar.gz`), "");
  if (!writable) chmodSync(backups, 0o500);
  process.env.PGLITE_DIR = dir;
  process.env.DOEM_BACKUP_DIR = backups;
  t.after(() => delete process.env.DOEM_BACKUP_DIR);
  resetDriverForTests();
  return backups;
}

test("with no backup folder nothing is late", async (t) => {
  const { dir } = await olderData(t);
  process.env.PGLITE_DIR = dir;
  delete process.env.DOEM_BACKUP_DIR;
  resetDriverForTests();
  assert.deepEqual(await backupStatus(), { late: false, last: null });
  assert.deepEqual(await backupStatus({ retry: true }), { late: false, last: null });
});

test("an app opened after a week away is not late: the start-up copy is waited for", async (t) => {
  await start(t, { copies: [7] });
  assert.deepEqual(await backupStatus(), { late: false, last: today() });
});

test("a copy that fails is late on the third day, not the second", async (t) => {
  t.mock.method(console, "error", () => {});
  await start(t, { copies: [2], writable: false });
  assert.deepEqual(await backupStatus(), { late: false, last: daysAgo(2) });
  await start(t, { copies: [3], writable: false });
  assert.deepEqual(await backupStatus(), { late: true, last: daysAgo(3) });
});

test("never backed up: late only once the data is more than two days old", async (t) => {
  t.mock.method(console, "error", () => {});
  await start(t, { writable: false });
  assert.deepEqual(await backupStatus(), { late: false, last: null });
  await query("update categories set created_at = now() - interval '5 days'");
  assert.deepEqual(await backupStatus(), { late: true, last: null });
});

test("POST tries again and clears it", async (t) => {
  t.mock.method(console, "error", () => {});
  const { GET, POST } = await import("../app/api/backup/route");
  const backups = await start(t, { copies: [3], writable: false });
  assert.deepEqual(await (await GET()).json(), { late: true, last: daysAgo(3) });
  chmodSync(backups, 0o700);
  assert.deepEqual(await (await POST()).json(), { late: false, last: today() });
});
