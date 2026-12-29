import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const BACKUP = /^doem-\d{4}-\d{2}-\d{2}\.tar\.gz$/;

/** A data folder as an older version left it: tasks, but none of the newer tables. */
async function olderData(t: test.TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), "doem-start-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, "pglite");
  const db = new PGlite(dir);
  await db.exec(readFileSync("lib/schema.sql", "utf8"));
  await db.exec("drop table board_templates");
  await db.close();
  return { root, dir };
}

async function waitFor(done: () => boolean) {
  for (let i = 0; i < 100 && !done(); i += 1) await new Promise((r) => setTimeout(r, 50));
}

test("the server backs up before it migrates, once the shell says where", async (t) => {
  const { root, dir } = await olderData(t);
  const backups = path.join(root, "backups");
  process.env.PGLITE_DIR = dir;
  process.env.DOEM_BACKUP_DIR = backups;
  t.after(() => delete process.env.DOEM_BACKUP_DIR);
  const { query, resetDriverForTests } = await import("../lib/db");
  resetDriverForTests();

  assert.equal((await query("select to_regclass('board_templates') is not null as there"))[0].there, true);
  const written = () => existsSync(backups) && readdirSync(backups).some((f) => BACKUP.test(f));
  await waitFor(written);
  assert.ok(written(), "a backup was written");

  const file = readFileSync(path.join(backups, readdirSync(backups).find((f) => BACKUP.test(f))!));
  const copy = new PGlite({ loadDataDir: new Blob([file], { type: "application/x-gzip" }) });
  t.after(() => copy.close());
  const inCopy = await copy.query<{ there: boolean }>("select to_regclass('board_templates') is not null as there");
  assert.equal(inCopy.rows[0].there, false, "the copy is from before the migration");
});

test("development and tests make no backups", async (t) => {
  const { root, dir } = await olderData(t);
  process.env.PGLITE_DIR = dir;
  delete process.env.DOEM_BACKUP_DIR;
  const { query, resetDriverForTests } = await import("../lib/db");
  resetDriverForTests();
  await query("select 1");
  assert.deepEqual(readdirSync(root), ["pglite"]);
});

test("the shell keeps backups beside the data folder", () => {
  const main = readFileSync(path.join(import.meta.dirname, "../electron/main.js"), "utf8");
  assert.match(main, /PGLITE_DIR: path\.join\(userDataDir\(\), "pglite"\)/);
  assert.match(main, /DOEM_BACKUP_DIR: path\.join\(userDataDir\(\), "backups"\)/);
});
