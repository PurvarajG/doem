import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { request, RequestFailed } from "../lib/store-context/request";

test("a server that doesn't answer is not called being offline: Doem never needs the internet", async (t) => {
  t.mock.method(globalThis, "fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  await assert.rejects(request("/api/tasks"), (err: RequestFailed) => {
    assert.equal(err.status, 0);
    assert.equal(err.message, "Doem isn't responding. Try again in a moment.");
    return true;
  });
  assert.doesNotMatch(readFileSync("lib/store-context/use-tasks.ts", "utf8"), /offline/);
});
