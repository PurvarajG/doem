"use strict";

/**
 * What to do when the local server stops, and how often to try again. No
 * Electron in here, so the rules can be tested; main.js does the work.
 */

const MAX_RESTARTS = 3;
const WINDOW_MS = 5 * 60 * 1000;
const WAITS_MS = [500, 2000, 5000];

/**
 * expected: the app stopped this server itself. starting: it never got as far
 * as answering, so whoever asked for it gets the error.
 */
function onServerExit({ expected, quitting, starting }) {
  if (expected || quitting) return "ignore";
  return starting ? "fail-start" : "restart";
}

/** next(now) is how long to wait before restarting, or null to stop trying and ask. */
function createRestartLimit() {
  let restarts = [];
  return {
    next(now) {
      restarts = restarts.filter((at) => now - at < WINDOW_MS);
      if (restarts.length >= MAX_RESTARTS) return null;
      restarts.push(now);
      return WAITS_MS[restarts.length - 1];
    },
    clear() {
      restarts = [];
    },
  };
}

/**
 * Asks a process to stop and resolves once it has gone. Two servers must never
 * have the database open together, so nothing may start before this resolves.
 */
function endProcess(child, graceMs = 5000) {
  if (!child || child.pid === undefined || child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const force = setTimeout(() => child.kill("SIGKILL"), graceMs);
    child.once("exit", () => {
      clearTimeout(force);
      resolve();
    });
    child.kill();
  });
}

module.exports = { onServerExit, createRestartLimit, endProcess };
