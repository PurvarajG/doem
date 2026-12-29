import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const main = readFileSync(path.join(import.meta.dirname, "../electron/main.js"), "utf8");

function count(re: RegExp): number {
  return (main.match(re) ?? []).length;
}

test("capture shortcut registers and unregisters on will-quit", () => {
  assert.match(main, /globalShortcut\.register\(/);
  const start = main.indexOf('app.on("will-quit"');
  assert.ok(start > -1);
  const end = main.indexOf("});", start);
  assert.match(main.slice(start, end), /globalShortcut\.unregisterAll\(\)/);
  assert.match(main, /captureShortcut: "Control\+Alt\+Space"/);
});

test("capture window is a 560x64 frameless always-on-top bar loading /capture", () => {
  const start = main.indexOf("async function ensureCaptureWindow");
  const body = main.slice(start, main.indexOf("let captureBusy", start));
  assert.match(body, /width: 560/);
  assert.match(body, /height: 64/);
  assert.match(body, /frame: false/);
  assert.match(body, /alwaysOnTop: true/);
  assert.match(body, /transparent: true/);
  assert.doesNotMatch(body, /vibrancy/);
  assert.match(body, /\/capture`/);
});

test("the capture bar can grow for the project list, within limits", () => {
  const start = main.indexOf('ipcMain.on("doem:capture-resize"');
  assert.ok(start > -1);
  const body = main.slice(start, main.indexOf("});", start));
  assert.match(body, /Math\.min\(420, Math\.max\(64, /);
  assert.match(body, /Number\.isFinite\(height\)/);
});

test("desktop ipc handlers are registered once each", () => {
  for (const channel of ["doem:set-reminders", "doem:set-desktop-settings", "doem:capture-close", "doem:capture-saved"]) {
    assert.equal(count(new RegExp(`ipcMain\\.on\\("${channel}"`, "g")), 1, channel);
  }
  assert.equal(count(/ipcMain\.handle\("doem:get-capture-status"/g), 1);
  assert.equal(count(/ipcMain\.handle\("doem:get-presence"/g), 1);
});

test("presence is logged on lock, sleep, wake and unlock, timer or not", () => {
  assert.ok(main.includes('require("./presence-log")'));
  const start = main.indexOf("function startDesktopExtras");
  const body = main.slice(start, main.indexOf('app.on("will-quit"', start));
  assert.match(body, /on\("lock-screen"[\s\S]*?presenceLog\.away\(new Date\(\), "lock"\)/);
  assert.match(body, /on\("suspend"[\s\S]*?presenceLog\.away\(new Date\(\), "suspend"\)/);
  assert.match(body, /on\("resume"[\s\S]*?if \(!screenLocked\) presenceLog\.back\(new Date\(\)\)/);
  assert.match(body, /on\("unlock-screen"[\s\S]*?presenceLog\.back\(new Date\(\)\)/);
  assert.match(main, /path\.join\(userDataDir\(\), "presence-log\.json"\)/);
});

test("main uses the wave-1 modules", () => {
  for (const mod of ["./reminder-schedule", "./nudge", "./away-watcher"]) {
    assert.ok(main.includes(`require("${mod}")`), mod);
  }
});

test("reminder notification carries the three actions", () => {
  assert.match(main, /text: "Start"/);
  assert.match(main, /text: "Snooze 15m"/);
  assert.match(main, /text: "Tomorrow"/);
});

test("either tray click pops up a freshly built menu", () => {
  assert.match(main, /tray\.popUpContextMenu\(buildTrayMenu\(/);
  assert.doesNotMatch(main, /tray\.setContextMenu\(/);
  assert.match(main, /tray\.on\("click", \(\) => openTrayMenu\(\)\)/);
  assert.match(main, /tray\.on\("right-click", \(\) => openTrayMenu\(\)\)/);
  assert.match(main, /label: "Quick Add Task…"/);
  assert.match(main, /label: "Open Doem"/);
  assert.match(main, /label: "Quit Doem"/);
});

test("View menu has Inbox on CmdOrCtrl+0, and nothing else claims it", () => {
  assert.match(main, /label: "Inbox", accelerator: "CmdOrCtrl\+0"/);
  assert.equal(count(/CmdOrCtrl\+0/g), 1);
  assert.doesNotMatch(main, /resetZoom/);
});

test("power monitor lock and unlock are watched", () => {
  assert.match(main, /powerMonitor\.on\("lock-screen"/);
  assert.match(main, /powerMonitor\.on\("unlock-screen"/);
});

test("file writes stay inside the settings writer and the log", () => {
  const fnBody = (name: string) => {
    const start = main.indexOf(`function ${name}(`);
    return main.slice(start, main.indexOf("\n}\n", start));
  };
  assert.equal(count(/writeFile/g), 1);
  assert.match(fnBody("writeSettingsFile"), /writeFileSync/);
  assert.equal(count(/appendFile/g), 1);
  assert.match(fnBody("logLine"), /appendFileSync/);
});

test("attention handler stays directly before createWindow", () => {
  const start = main.indexOf('ipcMain.on("doem:attention"');
  const rest = main.slice(start);
  assert.match(rest, /^[\s\S]*?\}\);\n\nasync function createWindow/);
});

test("claude awareness is off by default and polled only while on", () => {
  assert.match(main, /require\("\.\/claude-sessions"\)/);
  assert.match(main, /let claudeAwareness = false;/);
  assert.match(main, /ipcMain\.handle\("doem:get-claude-sessions"/);
  assert.match(main, /send\("doem:claude-sessions"/);
  assert.match(main, /waitingNotification\(session\)/);
  const start = main.indexOf('ipcMain.on("doem:set-desktop-settings"');
  const end = main.indexOf("\n});", start);
  const handler = main.slice(start, end);
  assert.match(handler, /settings\.claudeAwareness === true/);
  assert.match(handler, /clearInterval\(claudeInterval\)/);
  assert.match(handler, /setInterval\(refreshClaudeSessions, 60_000\)/);
});

test("claude interval is cleared on quit", () => {
  const start = main.indexOf('app.on("before-quit"');
  const end = main.indexOf("});", start);
  assert.match(main.slice(start, end), /clearInterval\(claudeInterval\)/);
});

test("main.js never writes near the claude root", () => {
  const bad = main
    .split("\n")
    .filter((l) => /claude/i.test(l) && /writeFile|appendFile|mkdir|rm|unlink|rename|createWriteStream/.test(l));
  assert.deepEqual(bad, []);
});

test("real awareness handler cancels a pending scanner directory operation", async () => {
  const fs = await import("node:fs");
  const { mock } = await import("node:test");
  const vm = await import("node:vm");
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const scanner = require(process.env.C33_SCANNER || "../electron/claude-sessions.js");
  const source = process.env.C33_MAIN ? readFileSync(process.env.C33_MAIN, "utf8") : main;
  let release!: (value: string[]) => void;
  let entered!: () => void;
  const started = new Promise<void>((resolve) => { entered = resolve; });
  const held = new Promise<string[]>((resolve) => { release = resolve; });
  const ls = mock.method(fs.promises, "readdir", (async () => { entered(); return held; }) as never);
  const stat = mock.method(fs.promises, "lstat", (async () => { throw new Error("unexpected metadata"); }) as never);
  const handlers: Record<string, (...args: unknown[]) => unknown> = {};
  const messages: unknown[] = [];
  let timer: (() => void) | null = null;
  const context = {
    ...scanner, path, os: { homedir: () => "/synthetic" }, AbortController,
    ipcMain: { on: (name: string, fn: (...args: unknown[]) => unknown) => { handlers[name] = fn; }, handle: (name: string, fn: (...args: unknown[]) => unknown) => { handlers[name] = fn; } },
    mainWindow: { isDestroyed: () => false, webContents: { send: (...args: unknown[]) => messages.push(args) } },
    Notification: { isSupported: () => false }, nudgeCounter: { setThreshold: () => {} },
    captureStatus: { shortcut: "same" }, unregisterCaptureShortcut: () => {}, registerCaptureShortcut: () => {}, writeDesktopSettings: () => {},
    setInterval: (fn: () => void) => { timer = fn; return 1; }, clearInterval: () => {}, logLine: () => {},
  };
  const start = source.indexOf("// Claude Code awareness:");
  const presence = source.indexOf('ipcMain.handle("doem:get-presence"', start);
  const settings = source.indexOf('ipcMain.on("doem:set-desktop-settings"', presence);
  const end = source.indexOf("function showNudge", settings);
  vm.runInNewContext(source.slice(start, presence) + source.slice(settings, end), context);
  try {
    assert.deepEqual(Array.from(handlers["doem:get-claude-sessions"]() as unknown[]), []);
    assert.equal(ls.mock.callCount(), 0);
    handlers["doem:set-desktop-settings"]({}, { claudeAwareness: true });
    await started;
    const oldPoll = timer as unknown as () => void;
    handlers["doem:set-desktop-settings"]({}, { claudeAwareness: false });
    release(["project"]);
    await new Promise((resolve) => setImmediate(resolve));
    oldPoll();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(stat.mock.callCount(), 0, "off must prevent metadata after pending directory completion");
    assert.equal(ls.mock.callCount(), 1);
    assert.deepEqual(Array.from(handlers["doem:get-claude-sessions"]() as unknown[]), []);
    assert.equal(messages.length, 1);
  } finally { mock.restoreAll(); }
});

test("rapid re-enable isolates old scanner and publishes a synthetic waiting session", async () => {
  const fs = await import("node:fs");
  const { mock } = await import("node:test");
  const vm = await import("node:vm");
  const { createRequire } = await import("node:module");
  const scanner = createRequire(import.meta.url)("../electron/claude-sessions.js");
  const home = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "c33-main-"));
  const root = path.join(home, ".claude", "projects");
  fs.mkdirSync(path.join(root, "project"), { recursive: true });
  const now = new Date().toISOString();
  const lines = [
    { type: "user", timestamp: now, cwd: "/synthetic/project", message: { content: "Synthetic prompt" } },
    { type: "assistant", timestamp: now, cwd: "/synthetic/project", message: { stop_reason: "end_turn" } },
  ].map((line) => JSON.stringify(line)).join("\n") + "\n";
  fs.writeFileSync(path.join(root, "project", "one.jsonl"), lines);
  fs.writeFileSync(path.join(root, "project", "two.jsonl"), lines);
  let release!: (value: string[]) => void;
  let entered!: () => void;
  const started = new Promise<void>((resolve) => { entered = resolve; });
  const held = new Promise<string[]>((resolve) => { release = resolve; });
  const realRead = fs.promises.readdir;
  let first = true;
  const reads = mock.method(fs.promises, "readdir", ((...args: Parameters<typeof realRead>) => {
    if (first) { first = false; entered(); return held; }
    return realRead(...args);
  }) as typeof realRead);
  const io = { metadata: 0, opens: 0, streamReads: 0, chunks: 0 };
  const realLstat = fs.promises.lstat;
  const realStat = fs.promises.stat;
  const realOpen = fs.promises.open;
  mock.method(fs.promises, "lstat", ((...args: Parameters<typeof realLstat>) => { io.metadata++; return realLstat(...args); }) as typeof realLstat);
  mock.method(fs.promises, "stat", ((...args: Parameters<typeof realStat>) => { io.metadata++; return realStat(...args); }) as typeof realStat);
  mock.method(fs.promises, "open", (async (...args: Parameters<typeof realOpen>) => {
    io.opens++;
    const handle = await realOpen(...args);
    const create = handle.createReadStream.bind(handle);
    handle.createReadStream = ((options) => {
      const stream = create(options);
      const read = stream._read.bind(stream);
      stream._read = (size) => { io.streamReads++; read(size); };
      stream.on("data", () => { io.chunks++; });
      return stream;
    }) as typeof handle.createReadStream;
    return handle;
  }) as typeof realOpen);
  const snapshot = () => ({ readdir: reads.mock.callCount(), ...io });
  const handlers: Record<string, (...args: unknown[]) => unknown> = {};
  const messages: unknown[][] = [];
  const notifications: unknown[] = [];
  const timers = new Set<() => void>();
  class FakeNotification {
    constructor(options: unknown) { notifications.push(options); }
    static isSupported() { return true; }
    on() {} show() {}
  }
  const context = {
    ...scanner, path, os: { homedir: () => home }, AbortController,
    ipcMain: { on: (name: string, fn: (...args: unknown[]) => unknown) => { handlers[name] = fn; }, handle: (name: string, fn: (...args: unknown[]) => unknown) => { handlers[name] = fn; } },
    mainWindow: { isDestroyed: () => false, webContents: { send: (...args: unknown[]) => messages.push(args) } },
    Notification: FakeNotification, iconPath: "synthetic", liveNotifications: new Set(), nudgeCounter: { setThreshold: () => {} },
    captureStatus: { shortcut: "same" }, unregisterCaptureShortcut: () => {}, registerCaptureShortcut: () => {}, writeDesktopSettings: () => {},
    setInterval: (fn: () => void) => { timers.add(fn); return fn; }, clearInterval: (fn: () => void) => timers.delete(fn), logLine: () => {},
  };
  const start = main.indexOf("// Claude Code awareness:");
  const presence = main.indexOf('ipcMain.handle("doem:get-presence"', start);
  const settings = main.indexOf('ipcMain.on("doem:set-desktop-settings"', presence);
  vm.runInNewContext(main.slice(start, presence) + main.slice(settings, main.indexOf("function showNudge", settings)), context);
  try {
    const startup = snapshot();
    handlers["doem:set-desktop-settings"]({}, { claudeAwareness: true });
    await started;
    const firstScan = snapshot();
    const oldPoll = [...timers][0];
    handlers["doem:set-desktop-settings"]({}, { claudeAwareness: false });
    const off = snapshot();
    oldPoll();
    for (let elapsed = 0; elapsed < 120_000; elapsed += 60_000) for (const tick of timers) tick();
    assert.deepEqual(snapshot(), off);
    handlers["doem:set-desktop-settings"]({}, { claudeAwareness: true });
    for (let i = 0; i < 100 && messages.length < 2; i++) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(messages.length, 2);
    assert.equal((messages[1][1] as unknown[]).length, 2);
    assert.equal(notifications.length, 2);
    assert.equal(timers.size, 1);
    const positive = snapshot();
    release(["project"]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(snapshot(), positive);
    console.log("C33 phases", JSON.stringify({ startup, firstScan, off, positive, afterOld: snapshot(), notifications: notifications.length, publications: messages.map((m) => (m[1] as unknown[]).length), timers: timers.size }));
    assert.equal(messages.length, 2);
    assert.equal(notifications.length, 2);
  } finally { mock.restoreAll(); fs.rmSync(home, { recursive: true, force: true }); }
});

test("real handler closes an active stream on off and ignores old polls", async () => {
  const fs = await import("node:fs");
  const { PassThrough } = await import("node:stream");
  const { mock } = await import("node:test");
  const vm = await import("node:vm");
  const { createRequire } = await import("node:module");
  const scanner = createRequire(import.meta.url)("../electron/claude-sessions.js");
  const home = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "c33-stream-"));
  const root = path.join(home, ".claude", "projects", "project");
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, "one.jsonl"), "{}\n");
  fs.writeFileSync(path.join(root, "two.jsonl"), "{}\n");
  const stream = new PassThrough();
  let entered!: () => void;
  const started = new Promise<void>((resolve) => { entered = resolve; });
  let closed = 0;
  const opens = mock.method(fs.promises, "open", (async () => ({ createReadStream: () => { entered(); return stream; }, close: async () => { closed++; } })) as never);
  const handlers: Record<string, (...args: unknown[]) => unknown> = {};
  const messages: unknown[][] = [];
  const timers = new Set<() => void>();
  let notices = 0;
  class FakeNotification { constructor() { notices++; } static isSupported() { return true; } on() {} show() {} }
  const context = {
    ...scanner, path, os: { homedir: () => home }, AbortController,
    ipcMain: { on: (name: string, fn: (...args: unknown[]) => unknown) => { handlers[name] = fn; }, handle: (name: string, fn: (...args: unknown[]) => unknown) => { handlers[name] = fn; } },
    mainWindow: { isDestroyed: () => false, webContents: { send: (...args: unknown[]) => messages.push(args) } },
    Notification: FakeNotification, iconPath: "synthetic", liveNotifications: new Set(), nudgeCounter: { setThreshold: () => {} },
    captureStatus: { shortcut: "same" }, unregisterCaptureShortcut: () => {}, registerCaptureShortcut: () => {}, writeDesktopSettings: () => {},
    setInterval: (fn: () => void) => { timers.add(fn); return fn; }, clearInterval: (fn: () => void) => timers.delete(fn), logLine: () => {},
  };
  const start = main.indexOf("// Claude Code awareness:");
  const presence = main.indexOf('ipcMain.handle("doem:get-presence"', start);
  const settings = main.indexOf('ipcMain.on("doem:set-desktop-settings"', presence);
  vm.runInNewContext(main.slice(start, presence) + main.slice(settings, main.indexOf("function showNudge", settings)), context);
  try {
    handlers["doem:set-desktop-settings"]({}, { claudeAwareness: true });
    await started;
    stream.write('{"type":"user"');
    const oldPoll = [...timers][0];
    handlers["doem:set-desktop-settings"]({}, { claudeAwareness: false });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(stream.destroyed, true);
    assert.equal(closed, 1);
    assert.equal(opens.mock.callCount(), 1);
    oldPoll();
    for (let elapsed = 0; elapsed < 120_000; elapsed += 60_000) for (const tick of timers) tick();
    assert.equal(timers.size, 0);
    assert.equal(opens.mock.callCount(), 1);
    assert.deepEqual(Array.from(handlers["doem:get-claude-sessions"]() as unknown[]), []);
    assert.equal(messages.length, 1);
    assert.equal(notices, 0);
    console.log("C33 stream off", JSON.stringify({ opens: opens.mock.callCount(), closed, destroyed: stream.destroyed, timers: timers.size, publications: messages.length, notifications: notices }));
  } finally { mock.restoreAll(); fs.rmSync(home, { recursive: true, force: true }); }
});
