import { handle } from "@/lib/api";
import { toISODate } from "@/lib/parse";
import { store } from "@/lib/store";

/** Everything in the database as one JSON file, saved through a normal download. */
export async function GET(): Promise<Response> {
  const response = await handle(async () => store.exportAll());
  if (response.ok) {
    response.headers.set("Content-Disposition", `attachment; filename="doem-export-${toISODate(new Date())}.json"`);
    response.headers.set("Cache-Control", "no-store");
  }
  return response;
}
