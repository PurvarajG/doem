import { handle, json } from "@/lib/api";
import { store } from "@/lib/store";
import * as v from "@/lib/validate";

export async function PATCH(request: Request, ctx: RouteContext<"/api/folders/[id]">) {
  const { id } = await ctx.params;
  return handle(async () => {
    const b = v.body(await json(request));
    return store.renameFolder(v.uuid(id, "folder id"), v.nonEmpty(b.name, "Folder name", 120));
  });
}

/** Puts a folder that was just deleted back as it was, for Undo. */
export async function PUT(request: Request, ctx: RouteContext<"/api/folders/[id]">) {
  const { id } = await ctx.params;
  return handle(async () => {
    const b = v.body(await json(request));
    return store.restoreFolder(v.uuid(id, "folder id"), {
      name: v.nonEmpty(b.name, "Folder name", 120),
      sortOrder: v.index(b.sortOrder, "sortOrder"),
      projectIds: v.uuidList(b.projectIds, "projectIds"),
    });
  });
}

/** Removes the folder only. Its projects move back to the top level. */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/folders/[id]">) {
  const { id } = await ctx.params;
  return handle(async () => {
    const removed = await store.deleteFolder(v.uuid(id, "folder id"));
    return removed ? { ok: true } : null;
  });
}
