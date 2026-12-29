import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

const require = createRequire(import.meta.url);
const main = readFileSync(path.join(import.meta.dirname, "../electron/main.js"), "utf8");
const server = "http://127.0.0.1:39847";

test("only the server's own origin stays in the window", () => {
  const { isOwnPage } = require("../electron/navigation.js");
  assert.equal(isOwnPage(`${server}/calendar?d=1`, server), true);
  for (const url of [
    "http://127.0.0.1:1@other.host/",
    "http://127.0.0.1:39847@other.host/",
    "http://127.0.0.1:39848/",
    "https://127.0.0.1:39847/",
    "not an address",
  ]) {
    assert.equal(isOwnPage(url, server), false, url);
  }
  assert.equal(isOwnPage(`${server}/`, null), false);
});

test("only web and mail links are handed to the system", () => {
  const { opensOutside } = require("../electron/navigation.js");
  for (const url of ["http://a.test/", "https://a.test/", "mailto:a@a.test"]) assert.equal(opensOutside(url), true, url);
  for (const url of ["file:///etc/hosts", "javascript:alert(1)", "smb://a.test/x", "nonsense"]) {
    assert.equal(opensOutside(url), false, url);
  }
});

test("both windows use the checks", () => {
  assert.equal(main.match(/isOwnPage\(targetUrl, serverUrl\)/g)?.length, 2);
  assert.equal(main.match(/shell\.openExternal\(/g)?.length, 1);
  assert.doesNotMatch(main, /targetUrl\.startsWith/);
});
