import type { Project } from "./types";

type Named = Pick<Project, "id" | "name" | "archived">;

const MAX = 8;
const plain = (s: string) => s.trim().toLowerCase();

/** The project name being typed at the caret: from its `#` on, spaces included. Null when there is none. */
export function projectQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(?:^|\s)#([^#"]*)$/.exec(before);
  if (!m) return null;
  const start = caret - m[1].length - 1;
  // Only the first #name in a line is used.
  if (/(?:^|\s)#\S/.test(text.slice(0, start))) return null;
  return { start, query: m[1] };
}

/**
 * Active projects whose name contains the query: the exact name, then names that
 * start with it, then the rest. Empty once a name is typed out in full.
 */
export function suggestProjects<T extends Named>(query: string, projects: T[]): T[] {
  const q = plain(query);
  const hits = projects.filter((p) => !p.archived && p.name.toLowerCase().includes(query.trimStart().toLowerCase()));
  const exact = projects.some((p) => !p.archived && plain(p.name) === q);
  if (exact && (query.endsWith(" ") || hits.length === 1)) return [];
  const rank = (p: T) => (plain(p.name) === q ? 0 : plain(p.name).startsWith(q) ? 1 : 2);
  return hits.sort((a, b) => rank(a) - rank(b)).slice(0, MAX);
}

/** What choosing a project types. Quoted when the next words could turn it into a longer name. */
export function projectTag(project: Named, projects: Named[]): string {
  const longer = projects.some((p) => !p.archived && p.name.toLowerCase().startsWith(`${plain(project.name)} `));
  return longer ? `#"${project.name}"` : `#${project.name}`;
}
