import assert from "node:assert/strict";
import test from "node:test";
import { parseQuickAdd } from "../lib/parse";
import { projectQuery, projectTag, suggestProjects } from "../lib/project-suggest";

const project = (id: string, name: string, archived = false) => ({ id, name, archived });
const ALL = [
  project("a", "Website"),
  project("b", "Pricing Page"),
  project("c", "Pricing"),
  project("d", "New pricing model"),
  project("e", "Old pricing", true),
];
const names = (query: string) => suggestProjects(query, ALL).map((p) => p.name);

test("the query is what follows # up to the caret, spaces included", () => {
  assert.deepEqual(projectQuery("Draft #pri", 10), { start: 6, query: "pri" });
  assert.deepEqual(projectQuery("Draft #pricing pa", 17), { start: 6, query: "pricing pa" });
  assert.deepEqual(projectQuery("#", 1), { start: 0, query: "" });
  assert.equal(projectQuery("Draft #pri", 3), null, "caret before the #");
  assert.equal(projectQuery("C# notes", 8), null, "a # inside a word is not a project");
  assert.equal(projectQuery('Draft #"Pricing" p', 18), null, "a quoted name is finished");
  assert.equal(projectQuery("a #one b #tw", 12), null, "only the first project counts");
});

test("any part of the name matches, best first, and archived projects never do", () => {
  assert.deepEqual(names("pric"), ["Pricing Page", "Pricing", "New pricing model"]);
  assert.deepEqual(names("PAGE"), ["Pricing Page"]);
  assert.deepEqual(names("pricing"), ["Pricing", "Pricing Page", "New pricing model"]);
  assert.equal(names("").length, 4);
  assert.deepEqual(names("holiday"), []);
});

test("nothing to suggest once the one matching name is typed out", () => {
  assert.deepEqual(names("website"), []);
  assert.deepEqual(names("Pricing Page "), []);
  assert.deepEqual(names("pricing "), [], "a finished name, even when a longer one starts the same way");
  assert.deepEqual(names("new "), ["New pricing model"]);
});

test("a chosen project's text always reads back as that project", () => {
  for (const chosen of ALL.filter((p) => !p.archived)) {
    const line = `Draft ${projectTag(chosen, ALL)} page model copy`;
    assert.equal(parseQuickAdd(line, new Date(), { projects: ALL }).projectName, chosen.name, line);
  }
  assert.equal(projectTag(ALL[1], ALL), "#Pricing Page");
  assert.equal(projectTag(ALL[2], ALL), '#"Pricing"');
});
