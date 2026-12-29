import { handle, json } from "@/lib/api";
import { store } from "@/lib/store";
import * as v from "@/lib/validate";

export async function PATCH(request: Request, ctx: RouteContext<"/api/segments/[id]">) {
  const { id } = await ctx.params;
  return handle(async () => {
    const b = v.body(await json(request));
    return store.updateSegment(v.uuid(id, "id"), {
      ...(b.startedAt !== undefined ? { startedAt: v.isoTimestamp(b.startedAt, "startedAt") } : {}),
      ...(b.endedAt !== undefined ? { endedAt: v.isoTimestamp(b.endedAt, "endedAt") } : {}),
      ...(b.categoryId !== undefined ? { categoryId: v.uuid(b.categoryId, "categoryId") } : {}),
      ...(b.activityId !== undefined ? { activityId: v.optionalUuid(b.activityId, "activityId") ?? "" } : {}),
      ...(b.taskId !== undefined ? { taskId: v.optionalUuid(b.taskId, "taskId") ?? "" } : {}),
      ...(b.note !== undefined ? { note: v.text(b.note, "A description", 500) } : {}),
    });
  });
}

/** Puts an entry that was just deleted back as it was, for Undo. */
export async function PUT(request: Request, ctx: RouteContext<"/api/segments/[id]">) {
  const { id } = await ctx.params;
  return handle(async () => {
    const b = v.body(await json(request));
    const startedAt = v.isoTimestamp(b.startedAt, "startedAt");
    const endedAt = v.isoTimestamp(b.endedAt, "endedAt");
    if (endedAt <= startedAt) v.fail("endedAt must be after startedAt");
    return store.restoreSegment({
      id: v.uuid(id, "id"),
      startedAt,
      endedAt,
      categoryId: v.uuid(b.categoryId, "categoryId"),
      activityId: v.optionalUuid(b.activityId, "activityId"),
      taskId: v.optionalUuid(b.taskId, "taskId"),
      // Not 500: Delete forever writes the task's title in front, and Undo must take that back.
      note: v.optionalStr(b.note, "A description", v.NOTES_MAX),
      source: v.oneOf(b.source ?? "timer", "source", ["timer", "manual", "backfill"]),
    });
  });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/segments/[id]">) {
  const { id } = await ctx.params;
  return handle(async () => {
    const deleted = await store.deleteSegment(v.uuid(id, "id"));
    return deleted ? { ok: true } : null;
  });
}
