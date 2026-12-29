"use strict";

/**
 * Bringing back a daily backup (made by lib/backup.ts) when the database won't
 * open. No Electron in here, so it can be tested; main.js shows the dialog and
 * makes sure no server is running before restoreBackup is called.
 */

const { execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");

const BACKUP_FILE = /^doem-(\d{4}-\d{2}-\d{2})\.tar\.gz$/;

/** Finished backups, newest first. */
function listBackups(dir) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    // No folder yet means no backups.
  }
  return names
    .filter((name) => BACKUP_FILE.test(name))
    .sort()
    .reverse()
    .map((name) => ({ day: BACKUP_FILE.exec(name)[1], file: path.join(dir, name) }));
}

/**
 * Puts the backup where the database was and returns where the old one went.
 * The backup is unpacked and checked beside it first, so a bad one changes
 * nothing. Nothing of the user's is ever deleted.
 */
async function restoreBackup({ dataDir, file, now = new Date() }) {
  const fresh = `${dataDir}-restoring`;
  fs.rmSync(fresh, { recursive: true, force: true }); // left by an interrupted restore
  fs.mkdirSync(fresh, { mode: 0o700 });
  try {
    await promisify(execFile)("/usr/bin/tar", ["-xzf", file, "-C", fresh]);
    for (const needed of ["PG_VERSION", "global/pg_control"]) {
      if (!fs.existsSync(path.join(fresh, needed))) throw new Error(`${path.basename(file)} is not a complete backup`);
    }
    const two = (n) => String(n).padStart(2, "0");
    const day = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join("-");
    const kept = `${dataDir}-broken-${day}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
    fs.renameSync(dataDir, kept);
    try {
      fs.renameSync(fresh, dataDir);
    } catch (err) {
      fs.renameSync(kept, dataDir);
      throw err;
    }
    return kept;
  } catch (err) {
    fs.rmSync(fresh, { recursive: true, force: true });
    throw err;
  }
}

/** Options for dialog.showMessageBox, and what each button means. `day` is null when there is no backup to offer. */
function recoveryDialog({ day, logFile }) {
  const date = day && new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const buttons = [
    ...(date ? [["restore", `Restore the backup from ${date}`]] : []),
    ["show", "Show the files"],
    ["quit", "Quit Doem"],
  ];
  return {
    choices: buttons.map(([choice]) => choice),
    options: {
      type: "error",
      message: "Doem couldn't open your data",
      detail: [
        "The files that hold your tasks, time and notes are on this Mac, but Doem can't read them.",
        date
          ? `Restoring brings back everything as it was in the backup from ${date}. Anything added since then will be missing. The files that won't open are moved to a folder beside it, never deleted.`
          : "There is no backup to restore.",
        `Log: ${logFile}`,
      ].join("\n\n"),
      buttons: buttons.map(([, label]) => label),
      defaultId: 0,
      cancelId: buttons.length - 1,
    },
  };
}

module.exports = { listBackups, restoreBackup, recoveryDialog };
