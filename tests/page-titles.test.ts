import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const APP = path.join(process.cwd(), "app");

/** Every folder under app/ that renders a page. A page that only redirects never shows a title. */
function pages(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const at = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "api" ? [] : pages(at);
    return entry.name === "page.tsx" && !readFileSync(at, "utf8").includes("redirect(") ? [dir] : [];
  });
}

/** The title a page gives itself, in page.tsx or, when that is a client component, in a layout beside it. */
function ownTitle(dir: string): string | null {
  for (const name of ["page.tsx", "layout.tsx"]) {
    const file = path.join(dir, name);
    if (name === "layout.tsx" && dir === APP) continue;
    if (!existsSync(file)) continue;
    const title = /export const metadata: Metadata = \{ title: (?:\{ absolute: )?"([^"]+)"/.exec(readFileSync(file, "utf8"));
    if (title) return title[1];
  }
  return null;
}

test("every page names itself, so VoiceOver never says the wrong place", () => {
  const titles = pages(APP).map((dir) => [path.relative(APP, dir) || "/", ownTitle(dir)] as const);
  assert.ok(titles.length > 10);
  assert.deepEqual(titles.filter(([, title]) => title === null).map(([dir]) => dir), []);
  assert.equal(new Set(titles.map(([, title]) => title)).size, titles.length);
});
