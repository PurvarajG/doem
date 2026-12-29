import assert from "node:assert/strict";
import test from "node:test";
import { undatedPlace } from "../lib/undated-place";

const projects = [
  { id: "p1", name: "Website" },
  { id: "p2", name: "Garden" },
];
const at = (projectId?: string) => ({ projectId });

test("names the place undated tasks really go", () => {
  assert.equal(undatedPlace([at(), at()], projects), "Inbox");
  assert.equal(undatedPlace([at("p1"), at("p1")], projects), "Website, no date");
  assert.equal(undatedPlace([at("p1"), at("p2")], projects), "their projects, no date");
  assert.equal(undatedPlace([at(), at("p1"), at("p2")], projects), "Inbox (1) and their projects (2)");
  assert.equal(undatedPlace([at("gone")], projects), "their projects, no date");
});
