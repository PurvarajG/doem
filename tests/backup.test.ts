import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createDailyBackup, lastBackupDay } from "../lib/backup";

function scratch(t: test.TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), "doem-backup-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "backups");
}

async function withTask(t: test.TestContext, title = "Kept") {
  const db = new PGlite("memory://");
  await db.exec("create table tasks (title text)");
  await db.query("insert into tasks values ($1)", [title]);
  t.after(() => db.close());
  return db;
}

const day = (n: number, hour = 9) => new Date(2026, 11, n, hour);

test("the first call of the day writes one backup that opens with the data in it", async (t) => {
  const dir = scratch(t);
  const db = await withTask(t);
  const backup = createDailyBackup(db, dir, () => day(25));
  await backup.run();
  // Added after the copy was taken, so it must not be in it.
  await db.query("insert into tasks values ('Later')");
  await backup.finished();
  assert.deepEqual(readdirSync(dir), ["doem-2026-12-25.tar.gz"]);

  const file = readFileSync(path.join(dir, "doem-2026-12-25.tar.gz"));
  const restored = new PGlite({ loadDataDir: new Blob([file], { type: "application/x-gzip" }) });
  assert.deepEqual((await restored.query("select title from tasks")).rows, [{ title: "Kept" }]);
  await restored.close();
});

test("one backup a day: again after midnight, not before, and not after a restart", async (t) => {
  const dir = scratch(t);
  const db = await withTask(t);
  let dumps = 0;
  const counted = {
    exec: (sql: string) => db.exec(sql),
    query: <T>(sql: string) => db.query<T>(sql),
    dumpDataDir: (c: "none") => ((dumps += 1), db.dumpDataDir(c)),
  };
  let now = day(25);
  const backup = createDailyBackup(counted, dir, () => now);
  await Promise.all([backup.run(), backup.run()]);
  now = day(25, 23);
  await backup.run();
  await backup.finished();
  assert.equal(dumps, 1);

  await createDailyBackup(counted, dir, () => now).run();
  assert.equal(dumps, 1);

  now = day(26, 0);
  await backup.run();
  await backup.finished();
  assert.equal(dumps, 2);
  assert.deepEqual(readdirSync(dir).sort(), ["doem-2026-12-25.tar.gz", "doem-2026-12-26.tar.gz"]);
});

test("the last 7 are kept, half-written files are cleared, and other files are left alone", async (t) => {
  const dir = scratch(t);
  const db = await withTask(t);
  const first = createDailyBackup(db, dir, () => day(10));
  await first.run();
  await first.finished();
  for (let n = 11; n <= 18; n += 1) writeFileSync(path.join(dir, `doem-2026-12-${n}.tar.gz`), "old");
  writeFileSync(path.join(dir, "doem-2026-12-09.tar.gz.tmp"), "half");
  writeFileSync(path.join(dir, "mine.txt"), "keep");
  const backup = createDailyBackup(db, dir, () => day(19));
  await backup.run();
  await backup.finished();
  assert.deepEqual(readdirSync(dir).sort(), [
    ...[13, 14, 15, 16, 17, 18, 19].map((n) => `doem-2026-12-${n}.tar.gz`),
    "mine.txt",
  ]);
});

test("the newest finished backup is the one Settings names", async (t) => {
  const dir = scratch(t);
  assert.equal(await lastBackupDay(dir), null);
  mkdirSync(dir);
  for (const day of ["2026-12-24", "2026-12-25"]) writeFileSync(path.join(dir, `doem-${day}.tar.gz`), "");
  writeFileSync(path.join(dir, "doem-2026-12-26.tar.gz.tmp"), "");
  assert.equal(await lastBackupDay(dir), "2026-12-25");
});

test("a new, empty database is not backed up", async (t) => {
  const dir = scratch(t);
  const db = new PGlite("memory://");
  t.after(() => db.close());
  const backup = createDailyBackup(db, dir, () => day(25));
  await backup.run();
  await backup.finished();
  assert.throws(() => readdirSync(dir), /ENOENT/);
});

test("a backup that fails is logged and never thrown", async (t) => {
  const parent = path.dirname(scratch(t));
  const blocked = path.join(parent, "a-file");
  writeFileSync(blocked, "");
  const db = await withTask(t);
  const lines: string[] = [];
  const log = t.mock.method(console, "error", (line: string) => lines.push(line));
  const cannotWrite = createDailyBackup(db, path.join(blocked, "backups"), () => day(25));
  await cannotWrite.run();
  await cannotWrite.finished();
  const cannotRead = createDailyBackup(
    { exec: (s) => db.exec(s), query: (s) => db.query(s), dumpDataDir: () => Promise.reject(new Error("no")) },
    path.join(parent, "backups"),
    () => day(25),
  );
  await cannotRead.run();
  await cannotRead.finished();
  log.mock.restore();
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^\[doem\] backup failed/);
  assert.deepEqual((await db.query("select title from tasks")).rows, [{ title: "Kept" }]);
});

/** A source that counts its dumps; the first `failures` of them are rejected. */
function counted(db: PGlite, failures = 0) {
  const source = {
    dumps: 0,
    exec: (sql: string) => db.exec(sql),
    query: <T>(sql: string) => db.query<T>(sql),
    dumpDataDir: (c: "none") =>
      (source.dumps += 1) > failures ? db.dumpDataDir(c) : Promise.reject(new Error("no")),
  };
  return source;
}

test("a failed copy can be tried again the same day", async (t) => {
  const dir = scratch(t);
  const source = counted(await withTask(t), 1);
  t.mock.method(console, "error", () => {});
  const backup = createDailyBackup(source, dir, () => day(25));
  await backup.run();
  await backup.finished();
  assert.throws(() => readdirSync(dir), /ENOENT/);
  await backup.retry();
  assert.deepEqual(readdirSync(dir), ["doem-2026-12-25.tar.gz"]);
  await backup.retry();
  assert.equal(source.dumps, 2);
});

test("trying twice at once, while the copy is still being written, copies once", async (t) => {
  const dir = scratch(t);
  const source = counted(await withTask(t));
  const backup = createDailyBackup(source, dir, () => day(25));
  await backup.run(); // the copy is in memory, the file is not there yet
  await Promise.all([backup.retry(), backup.retry()]);
  assert.equal(source.dumps, 1);
  assert.deepEqual(readdirSync(dir), ["doem-2026-12-25.tar.gz"]);
});
