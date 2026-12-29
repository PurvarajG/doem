import { mkdirSync } from "node:fs";
import path from "node:path";
import { BACKUP_LATE_DAYS, createDailyBackup, lastBackupDay, readEveryRow } from "./backup";
import { runMigrations } from "./migrate";
import { daysBetween, toISODate } from "./parse";

/**
 * The desktop app always uses PGlite, a local Postgres engine compiled to
 * WASM. It persists to a folder without requiring a remote service or Docker.
 */

export type Row = Record<string, unknown>;

/** The subset of a driver available inside a transaction. */
export interface Tx {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
}

export interface Driver extends Tx {
  exec(text: string): Promise<void>;
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  /**
   * Runs `fn` with a cluster-wide lock held, so only one process at a time can
   * be inside it. PGlite has a single writer already, so there it is a no-op.
   */
  withMigrationLock<T>(fn: () => Promise<T>): Promise<T>;
  /** Rejects if a table can't be read. Reads them all once per process. */
  checkData?(): Promise<void>;
  /** Makes today's copy if there isn't one. Never rejects; see lib/backup.ts. */
  backUp?(): Promise<void>;
  /** Tries today's copy again if it is not on disk. Never rejects. */
  retryBackUp?(): Promise<void>;
  /** Resolves when the copy under way is on disk, or has failed. */
  backUpFinished?(): Promise<void>;
}

async function createDriver(): Promise<Driver> {
  const { PGlite } = await import("@electric-sql/pglite");
  // Tests point PGLITE_DIR at a throwaway directory (or "memory://") so they
  // never touch the developer's real local database.
  const dir = process.env.PGLITE_DIR || path.join(process.cwd(), ".data", "pglite");
  if (dir !== "memory://") mkdirSync(dir, { recursive: true });
  const db = new PGlite(dir);
  // Only the desktop shell sets this, so development and tests make no copies.
  const backupDir = process.env.DOEM_BACKUP_DIR;
  // Each day's copy reads the tables afresh; the health check reuses the first read.
  let firstRead: Promise<void> | null = null;
  const read = () => {
    const reading = readEveryRow(db);
    firstRead ??= reading;
    return reading;
  };
  const backup = backupDir ? createDailyBackup(db, backupDir, undefined, read) : null;
  return {
    checkData: () => firstRead ?? read(),
    async query(text, params = []) {
      return (await db.query(text, params)).rows as never;
    },
    async exec(text) {
      await db.exec(text);
    },
    async transaction(fn) {
      const result = await db.transaction(async (t) =>
        fn({
          async query(text, params = []) {
            return (await t.query(text, params)).rows as never;
          },
        }),
      );
      return result as never;
    },
    async withMigrationLock(fn) {
      return fn();
    },
    backUp: backup?.run,
    retryBackUp: backup?.retry,
    backUpFinished: backup?.finished,
  };
}

let driverPromise: Promise<Driver> | null = null;
let migratePromise: Promise<void> | null = null;

/** Test-only: forget the cached driver so the next query builds a fresh one. */
export function resetDriverForTests(): void {
  driverPromise = null;
  migratePromise = null;
}

async function ready(): Promise<Driver> {
  if (!driverPromise) driverPromise = createDriver();
  const driver = await driverPromise;
  if (!migratePromise) {
    // A failed migration must not be cached as "done" — clear it so the next
    // request retries instead of every later query inheriting the rejection.
    // Back up first, so the copy is the data as the last version left it.
    migratePromise = Promise.resolve(driver.backUp?.())
      .then(() => runMigrations(driver))
      .catch((err) => {
        migratePromise = null;
        throw err;
      });
  }
  await migratePromise;
  // The app can stay open for days: this is what makes the copy after midnight.
  void driver.backUp?.();
  return driver;
}

/** Rejects if any table can't be read; see readEveryRow. */
export async function checkData(): Promise<void> {
  await (await ready()).checkData?.();
}

export async function query<T extends Row = Row>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  return (await ready()).query<T>(text, params);
}

/**
 * Runs `fn` against a single connection inside BEGIN/COMMIT, rolling back if it
 * throws. Compound mutations (project + default stages, stage removal + task
 * reassignment, quick-todo conversion, timer stop-and-start, completion +
 * stage transition + recurrence) must go through here.
 */
export async function withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (await ready()).transaction(fn);
}

/** Whether the newest copy is too old, and its day. `retry` tries today's again first. */
export async function backupStatus(options: { retry?: boolean } = {}): Promise<{ late: boolean; last: string | null }> {
  const dir = process.env.DOEM_BACKUP_DIR;
  if (!dir) return { late: false, last: null };
  const driver = await ready();
  if (options.retry) await driver.retryBackUp?.();
  // A copy still being written counts: without this, every start after a week away would warn.
  await driver.backUpFinished?.();
  const last = await lastBackupDay(dir);
  let since = last;
  if (!since) {
    // Categories are made at the first start, so the oldest one is the install's age.
    const [row] = await driver.query<{ first: Date }>("select min(created_at) as first from categories");
    since = toISODate(new Date(row.first));
  }
  return { late: daysBetween(since, toISODate(new Date())) > BACKUP_LATE_DAYS, last };
}
