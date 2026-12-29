import { mkdir, open, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { toISODate } from "./parse";

/** The part of PGlite a backup needs. */
export interface BackupSource {
  exec(sql: string): Promise<unknown>;
  query<T>(sql: string): Promise<{ rows: T[] }>;
  dumpDataDir(compression: "none"): Promise<Blob>;
}

/**
 * Reads every row of every table, long values too, and throws on one that
 * can't be read. The database does the work, so only a count comes back.
 */
export async function readEveryRow(source: Pick<BackupSource, "query">): Promise<void> {
  const { rows } = await source.query<{ tablename: string }>(
    "select tablename from pg_tables where schemaname = 'public'",
  );
  for (const { tablename } of rows) {
    await source.query(`select count(md5(t::text)) from public."${tablename.replaceAll('"', '""')}" t`);
  }
}

const KEEP = 7;
/** A newest copy more than this many days old is late. */
export const BACKUP_LATE_DAYS = 2;
// electron/recovery.js reads the same names when it offers a restore.
const BACKUP_FILE = /^doem-\d{4}-\d{2}-\d{2}\.tar\.gz$/;
const UNFINISHED = /^doem-\d{4}-\d{2}-\d{2}\.tar\.gz\.tmp$/;

/**
 * One copy of the whole database a day, in `dir`. Must be given the PGlite
 * that owns the data folder: a second one opening the same folder corrupts it.
 *
 * `run` is cheap once the day's copy exists, so it can be called before every
 * query. It resolves when the copy is in memory (about 0.1s for 40 MB);
 * compressing and writing carry on behind it. It never throws, because a
 * backup must not be able to stop the app. Nothing is copied or pruned unless
 * `check` passes, so damaged copies can't push out the good ones.
 */
export function createDailyBackup(
  source: BackupSource,
  dir: string,
  now: () => Date = () => new Date(),
  check: () => Promise<void> = () => readEveryRow(source),
) {
  let lastDay = "";
  let reading: Promise<void> = Promise.resolve();
  let writing: Promise<void> = Promise.resolve();
  const failed = (error: unknown) =>
    console.error(`[doem] backup failed: ${error instanceof Error ? error.message : String(error)}`);
  /** Resolves when the file is on disk, or the copy has failed. */
  async function finished(): Promise<void> {
    await reading;
    await writing;
  }
  /** One copy at a time: the next starts once the one before it is on disk. */
  function start(day: string): Promise<void> {
    lastDay = day;
    reading = finished().then(() => copy(day)).catch(failed);
    return reading;
  }

  async function copy(day: string): Promise<void> {
    const name = `doem-${day}.tar.gz`;
    const existing = await readdir(dir).catch(() => [] as string[]);
    if (existing.includes(name)) return;
    const { rows } = await source.query<{ found: boolean }>("select to_regclass('tasks') is not null as found");
    if (!rows[0].found) return; // a new install, nothing to keep yet

    await check();
    // The files are read in one go with no query in between, so the copy is
    // one moment in time. The checkpoint first puts recent changes in them.
    await source.exec("checkpoint");
    const tar = await source.dumpDataDir("none");
    writing = write(dir, name, tar).catch(failed);
  }

  return {
    run(): Promise<void> {
      const day = toISODate(now());
      return day === lastDay ? reading : start(day);
    },
    finished,
    /** Tries today's copy again if its file is not there. Never rejects. */
    retry(): Promise<void> {
      void start(toISODate(now()));
      return finished();
    },
  };
}

/** The day of the newest finished backup, or null when there is none. */
export async function lastBackupDay(dir: string): Promise<string | null> {
  const names = await readdir(dir).catch(() => [] as string[]);
  return names.filter((n) => BACKUP_FILE.test(n)).sort().at(-1)?.slice(5, 15) ?? null;
}

async function write(dir: string, name: string, tar: Blob): Promise<void> {
  const data = await promisify(gzip)(Buffer.from(await tar.arrayBuffer()));
  // Only this user can read it: the copy holds everything the database does.
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const target = path.join(dir, name);
  const file = await open(`${target}.tmp`, "w", 0o600);
  try {
    await file.writeFile(data);
    await file.sync();
  } finally {
    await file.close();
  }
  await rename(`${target}.tmp`, target);

  const names = await readdir(dir);
  const old = names.filter((n) => BACKUP_FILE.test(n)).sort().slice(0, -KEEP);
  for (const n of [...old, ...names.filter((n) => UNFINISHED.test(n))]) await rm(path.join(dir, n), { force: true });
}
