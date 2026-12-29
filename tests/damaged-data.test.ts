import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync, openSync, writeSync, closeSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { GET } from "../app/api/health/route";
import { createDailyBackup } from "../lib/backup";
import { query, resetDriverForTests } from "../lib/db";

/** A scratch database whose `damaged_things` table has an unreadable first page. Startup never reads it. */
async function damaged(t: test.TestContext, longValue: boolean) {
  const root = mkdtempSync(path.join(tmpdir(), "doem-damaged-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "pglite");
  const db = new PGlite(dir);
  await db.exec("create table tasks_kept (n int); create table damaged_things (body text)");
  await db.exec("alter table damaged_things alter column body set storage external");
  await db.query("insert into damaged_things values ($1)", ["x".repeat(longValue ? 100_000 : 100)]);
  await db.exec("checkpoint");
  const sql = longValue
    ? "select pg_relation_filepath(reltoastrelid) as p from pg_class where relname = 'damaged_things'"
    : "select pg_relation_filepath('damaged_things') as p";
  const file = path.join(dir, (await db.query<{ p: string }>(sql)).rows[0].p);
  await db.close();
  const handle = openSync(file, "r+");
  writeSync(handle, Buffer.alloc(64, 0xff), 0, 64, 0);
  closeSync(handle);
  return { root, dir };
}

for (const longValue of [false, true]) {
  const what = longValue ? "a long value" : "a table";
  test(`no copy is made or pruned when ${what} can't be read`, async (t) => {
    const { root, dir } = await damaged(t, longValue);
    const backups = path.join(root, "backups");
    const db = new PGlite(dir);
    t.after(() => db.close().catch(() => {}));
    await db.exec("create table tasks (title text)");
    const errors = t.mock.method(console, "error", () => {});
    const old = Array.from({ length: 8 }, (_, n) => `doem-2026-01-0${n + 1}.tar.gz`);
    const { mkdirSync } = await import("node:fs");
    mkdirSync(backups);
    for (const name of old) writeFileSync(path.join(backups, name), "good");

    const backup = createDailyBackup(db, backups, () => new Date(2026, 11, 25));
    await backup.run();
    await backup.finished();
    assert.deepEqual(readdirSync(backups).sort(), old);
    assert.match(String(errors.mock.calls[0]?.arguments[0]), /backup failed/);
  });

  test(`health answers 500 when ${what} can't be read, and the app still starts`, async (t) => {
    const { root, dir } = await damaged(t, longValue);
    process.env.PGLITE_DIR = dir;
    process.env.DOEM_BACKUP_DIR = path.join(root, "backups");
    t.after(() => delete process.env.DOEM_BACKUP_DIR);
    t.mock.method(console, "error", () => {});
    resetDriverForTests();
    assert.deepEqual(await query("select 1 as ok"), [{ ok: 1 }]);
    assert.equal((await GET()).status, 500);
    assert.equal((await GET()).status, 500);
    assert.equal(existsSync(path.join(root, "backups")), false);
  });
}

test("health answers 200 for a new database with no backup folder", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "doem-new-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  process.env.PGLITE_DIR = path.join(root, "pglite");
  process.env.DOEM_BACKUP_DIR = path.join(root, "backups");
  t.after(() => delete process.env.DOEM_BACKUP_DIR);
  resetDriverForTests();
  assert.equal((await GET()).status, 200);
});
