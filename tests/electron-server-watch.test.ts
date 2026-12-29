import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createRestartLimit, endProcess, onServerExit } from "../electron/server-watch.js";

const main = readFileSync(path.join(import.meta.dirname, "../electron/main.js"), "utf8");
const MINUTE = 60_000;

test("a server that stops while the app is open is restarted, whatever stopped it", () => {
  assert.equal(onServerExit({ expected: false, quitting: false, starting: false }), "restart");
});

test("quitting never restarts the server", () => {
  assert.equal(onServerExit({ expected: true, quitting: true, starting: false }), "ignore");
  assert.equal(onServerExit({ expected: false, quitting: true, starting: false }), "ignore");
  assert.equal(onServerExit({ expected: false, quitting: true, starting: true }), "ignore");
});

test("a server the app stopped itself is left stopped", () => {
  assert.equal(onServerExit({ expected: true, quitting: false, starting: false }), "ignore");
});

test("a server that dies while starting fails that start, which decides what happens next", () => {
  assert.equal(onServerExit({ expected: false, quitting: false, starting: true }), "fail-start");
});

test("three restarts in five minutes, each after a longer wait, then no more", () => {
  const limit = createRestartLimit();
  assert.equal(limit.next(0), 500);
  assert.equal(limit.next(1_000), 2_000);
  assert.equal(limit.next(4_000), 5_000);
  assert.equal(limit.next(10_000), null);
  assert.equal(limit.next(4 * MINUTE), null);
});

test("old restarts stop counting, and Restart starts the count again", () => {
  const limit = createRestartLimit();
  for (const at of [0, 1_000, 2_000]) limit.next(at);
  assert.equal(limit.next(5 * MINUTE + 500), 5_000, "only the first has aged out");
  assert.equal(limit.next(20 * MINUTE), 500);
  limit.next(20 * MINUTE);
  limit.next(20 * MINUTE);
  assert.equal(limit.next(20 * MINUTE), null);
  limit.clear();
  assert.equal(limit.next(20 * MINUTE), 500);
});

test("endProcess waits until the process is gone, even one that ignores the request", async () => {
  const child = spawn(process.execPath, ["-e", "process.on('SIGTERM',()=>{});console.log('up');setInterval(()=>{},1000)"]);
  await new Promise((r) => child.stdout.once("data", r));
  await endProcess(child, 200);
  assert.equal(child.signalCode, "SIGKILL");
  await endProcess(child, 200);
  await endProcess(null);
});

test("main.js asks the module, and only one server can be running", () => {
  assert.match(main, /require\("\.\/server-watch"\)/);
  const start = main.indexOf("function startServer(");
  const body = main.slice(start, main.indexOf("\n}\n", start));
  assert.match(body, /onServerExit\(\{/);
  // The exit of an old server must not clear the record of a new one.
  assert.match(body, /if \(serverProcess === child\) serverProcess = null;/);
  // A start that timed out leaves a live server, so it is stopped before anyone retries.
  const lifecycle = main.slice(main.indexOf("const serverLifecycle ="), start);
  assert.match(lifecycle, /catch \(err\) \{[\s\S]*?await stopServer\(\);\s*throw err;/);
  assert.match(main, /buttons: \["Restart", "Quit Doem"\]/);
});
