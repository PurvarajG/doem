import type { Project, Task } from "./types";

/**
 * Where tasks without a day end up, in words that finish "Moved to ...". Only a
 * task with no project goes to the Inbox; the rest wait on their project's board.
 */
export function undatedPlace(tasks: Pick<Task, "projectId">[], projects: Pick<Project, "id" | "name">[]): string {
  const filed = tasks.filter((t) => t.projectId);
  const loose = tasks.length - filed.length;
  if (filed.length === 0) return "Inbox";
  if (loose > 0) return `Inbox (${loose}) and their projects (${filed.length})`;
  const ids = new Set(filed.map((t) => t.projectId));
  const only = ids.size === 1 ? projects.find((p) => ids.has(p.id)) : undefined;
  return `${only?.name ?? "their projects"}, no date`;
}
