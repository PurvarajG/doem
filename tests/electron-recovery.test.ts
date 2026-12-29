import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createDailyBackup } from "../lib/backup";
import { listBackups, recoveryDialog, restoreBackup } from "../electron/recovery.js";

const now = new Date(2026, 11, 25, 9, 5, 7);
const BROKEN = "pglite-broken-2026-12-25-090507";

function scratch(t: test.TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), "doem-recovery-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, dataDir: path.join(root, "pglite"), backups: path.join(root, "backups") };
}

/** A database with one task, a real backup of it, then damage that stops it opening. */
async function damaged(t: test.TestContext) {
  const at = scratch(t);
  const db = new PGlite(at.dataDir);
  await db.exec("create table tasks (title text); insert into tasks values ('Kept')");
  const backup = createDailyBackup(db, at.backups, () => new Date(2026, 11, 24));
  await backup.run();
  await backup.finished();
  await db.close();
  writeFileSync(path.join(at.dataDir, "global", "pg_control"), "");
  return at;
}

test("a damaged database opens again from the backup, and the damaged one is kept", async (t) => {
  const { root, dataDir, backups } = await damaged(t);
  await assert.rejects(async () => {
    await new PGlite(dataDir).query("select 1");
  });

  const [backup] = listBackups(backups);
  assert.equal(backup.day, "2026-12-24");
  const kept = await restoreBackup({ dataDir, file: backup.file, now });
  assert.equal(kept, path.join(root, BROKEN));
  assert.deepEqual(readdirSync(root).sort(), ["backups", "pglite", BROKEN]);
  assert.equal(readFileSync(path.join(kept, "global", "pg_control"), "utf8"), "", "moved as it was");
  assert.ok(existsSync(backup.file), "the backup is still there");

  const db = new PGlite(dataDir);
  t.after(() => db.close());
  assert.deepEqual((await db.query("select title from tasks")).rows, [{ title: "Kept" }]);
});

test("a backup that can't be unpacked changes nothing", async (t) => {
  const { root, dataDir, backups } = scratch(t);
  mkdirSync(dataDir);
  mkdirSync(backups);
  writeFileSync(path.join(dataDir, "mine"), "x");
  const file = path.join(backups, "doem-2026-12-24.tar.gz");
  writeFileSync(file, "not a backup");
  await assert.rejects(restoreBackup({ dataDir, file, now }));
  assert.deepEqual(readdirSync(root).sort(), ["backups", "pglite"]);
  assert.deepEqual(readdirSync(dataDir), ["mine"]);
});

test("a readable archive that is not a whole database is refused too", async (t) => {
  const { root, dataDir, backups } = scratch(t);
  const { execFileSync } = await import("node:child_process");
  mkdirSync(dataDir);
  mkdirSync(backups);
  const file = path.join(backups, "doem-2026-12-24.tar.gz");
  writeFileSync(path.join(root, "PG_VERSION"), "17");
  execFileSync("/usr/bin/tar", ["-czf", file, "-C", root, "PG_VERSION"]);
  rmSync(path.join(root, "PG_VERSION"));
  await assert.rejects(restoreBackup({ dataDir, file, now }), /not a complete backup/);
  assert.deepEqual(readdirSync(root).sort(), ["backups", "pglite"]);
});

test("backups are listed newest first, finished ones only", (t) => {
  const { backups } = scratch(t);
  assert.deepEqual(listBackups(backups), []);
  mkdirSync(backups);
  for (const f of ["doem-2026-12-23.tar.gz", "doem-2026-12-25.tar.gz", "doem-2026-12-26.tar.gz.tmp", "notes.txt"]) {
    writeFileSync(path.join(backups, f), "");
  }
  assert.deepEqual(listBackups(backups).map((b: { day: string }) => b.day), ["2026-12-25", "2026-12-23"]);
});

test("the dialog says what happened, what restoring loses, and that nothing is deleted", () => {
  const { options, choices } = recoveryDialog({ day: "2026-12-24", logFile: "/x/doem.log" });
  assert.equal(options.message, "Doem couldn't open your data");
  assert.deepEqual(options.buttons, ["Restore the backup from 24 December 2026", "Show the files", "Quit Doem"]);
  assert.deepEqual(choices, ["restore", "show", "quit"]);
  assert.equal(choices[options.cancelId], "quit");
  assert.match(options.detail, /Anything added since then will be missing/);
  assert.match(options.detail, /never deleted/);
  assert.match(options.detail, /\/x\/doem\.log/);
});

test("with no backup left there is no restore button to press", () => {
  const { options, choices } = recoveryDialog({ day: null, logFile: "/x/doem.log" });
  assert.deepEqual(choices, ["show", "quit"]);
  assert.match(options.detail, /There is no backup to restore/);
});
