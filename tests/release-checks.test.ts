import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { versionProblems } from "../scripts/check-version.mjs";

const root = path.join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const good = { version: "1.2.0", lock: ["1.2.0", "1.2.0"], changelog: "# Changelog\n\n## [1.2.0] - 2026-12-25\n" };

test("a release whose versions agree has no problems", () => {
  assert.deepEqual(versionProblems({ ...good, tag: "v1.2.0" }), []);
  assert.deepEqual(versionProblems({ ...good, tag: null }), []);
});

test("each way the versions can disagree is named", () => {
  assert.match(versionProblems({ ...good, tag: "v1.2.1" }).join(), /tag is v1\.2\.1.*package\.json says 1\.2\.0/);
  assert.match(versionProblems({ ...good, lock: ["1.2.0", "1.1.0"], tag: null }).join(), /package-lock\.json says 1\.1\.0/);
  assert.match(versionProblems({ ...good, version: "1.3.0", lock: ["1.3.0"], tag: null }).join(), /CHANGELOG\.md has no entry for 1\.3\.0/);
});

test("Unreleased is fine until the version is tagged", () => {
  const changelog = "## [1.2.0] - Unreleased\n";
  assert.deepEqual(versionProblems({ ...good, changelog, tag: null }), []);
  assert.match(versionProblems({ ...good, changelog, tag: "v1.2.0" }).join(), /no date/);
});

test("nothing is built or published until every check has passed", () => {
  const checks = read(".github/workflows/check.yml");
  const runs = [...checks.matchAll(/^ +run: (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(runs, [
    "npm ci",
    "npx next typegen",
    "npm run typecheck",
    "npm run lint",
    "npm run test:unit",
    "npm run test:ui",
    "node scripts/check-version.mjs",
  ]);
  assert.doesNotMatch(checks, /continue-on-error|contents: write/);
  assert.match(checks, /^ {2}pull_request:/m);

  const release = read(".github/workflows/release.yml");
  assert.match(release, /^ {2}check:\n(?: {4}.*\n)*? {4}uses: \.\/\.github\/workflows\/check\.yml$/m);
  assert.match(release, /^ {2}release:\n(?: {4}.*\n)*? {4}needs: check$/m);
});
