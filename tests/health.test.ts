import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { GET } from "../app/api/health/route";
import { resetDriverForTests } from "../lib/db";

const main = readFileSync(path.join(import.meta.dirname, "../electron/main.js"), "utf8");
const from = main.indexOf("async function openData(");
const openData = main.slice(from, main.indexOf("\n}\n", from));

test("health says whether the database opens", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "doem-health-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = new PGlite(dir);
  await db.query("select 1");
  await db.close();

  process.env.PGLITE_DIR = dir;
  resetDriverForTests();
  assert.equal((await GET()).status, 200);

  const broken = path.join(dir, "broken");
  const other = new PGlite(broken);
  await other.query("select 1");
  await other.close();
  writeFileSync(path.join(broken, "global", "pg_control"), "");
  process.env.PGLITE_DIR = broken;
  resetDriverForTests();
  t.mock.method(console, "error", () => {});
  assert.equal((await GET()).status, 500);
  process.exitCode = 0; // PGlite sets it to 1 when it gives up, which fails the file.
});

test("the window opens the app only once the database has opened", () => {
  const create = main.slice(main.indexOf("async function createWindow"), main.indexOf("function activateOrCreateWindow"));
  assert.match(create, /await openData\(\)/);
  assert.match(openData, /recoveryDialog\(/);
  assert.match(openData, /showItemInFolder\(/);
});

test("the server is gone before a restore, and can't start during one", () => {
  assert.ok(openData.indexOf("await stopServer()") > -1);
  assert.ok(openData.indexOf("await stopServer()") < openData.indexOf("await restoreBackup("));
  assert.match(main, /createServerLifecycle\(async \(\) => \{\n(?:\s*\/\/.*\n)*\s*await restoring;/);
});
