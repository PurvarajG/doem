import { handle } from "@/lib/api";
import { backupStatus } from "@/lib/db";

/** Whether the last backup is too old. */
export async function GET(): Promise<Response> {
  return handle(() => backupStatus());
}

/** Tries today's copy again, then answers as GET does. */
export async function POST(): Promise<Response> {
  return handle(() => backupStatus({ retry: true }));
}
