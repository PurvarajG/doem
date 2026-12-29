import { handle } from "@/lib/api";
import { checkData } from "@/lib/db";

/** The desktop shell asks this before it shows the app: a 500 means the database won't open or a table can't be read. */
export async function GET(): Promise<Response> {
  return handle(async () => {
    await checkData();
    return { ok: true };
  });
}
