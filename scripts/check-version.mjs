#!/usr/bin/env node
// Do package.json, package-lock.json, CHANGELOG.md and the tag being released agree?
//
//   node scripts/check-version.mjs
//
// The tag comes from GitHub Actions (GITHUB_REF_TYPE and GITHUB_REF_NAME), so
// a normal run checks the files only.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** A sentence per problem; empty when everything agrees. */
export function versionProblems({ version, lock, changelog, tag }) {
  const problems = [];
  for (const other of new Set(lock)) {
    if (other !== version) problems.push(`package-lock.json says ${other}, but package.json says ${version}`);
  }
  const heading = changelog.split("\n").find((line) => line.startsWith(`## [${version}]`));
  if (!heading) problems.push(`CHANGELOG.md has no entry for ${version}`);
  if (tag) {
    if (tag !== `v${version}`) problems.push(`the tag is ${tag}, but package.json says ${version}`);
    if (heading && !/\d{4}-\d{2}-\d{2}$/.test(heading.trim())) problems.push(`the CHANGELOG.md entry for ${version} has no date`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
  const { version } = JSON.parse(read("package.json"));
  const lock = JSON.parse(read("package-lock.json"));
  const tag = process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : null;
  const problems = versionProblems({
    version,
    lock: [lock.version, lock.packages[""].version],
    changelog: read("CHANGELOG.md"),
    tag,
  });
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`Version ${version} is the same everywhere${tag ? `, tag ${tag} included` : ""}.`);
}
