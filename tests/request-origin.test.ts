import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";

const APP = "127.0.0.1:39847";

function call(method: string, headers: Record<string, string>, path = "/api/tasks"): number {
  return proxy(new NextRequest(`http://${APP}${path}`, { method, headers })).status;
}

test("another page in a browser cannot change anything", () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    assert.equal(call(method, { host: APP, origin: "https://example.com" }), 403, method);
  }
  // Another local port is another site too: that is how the audit got in.
  assert.equal(call("POST", { host: APP, origin: "http://127.0.0.1:8123" }), 403);
  assert.equal(call("POST", { host: APP, origin: "null" }), 403);
  assert.equal(call("POST", { host: APP, "sec-fetch-site": "cross-site" }), 403);
  assert.equal(call("POST", { host: APP, "sec-fetch-site": "same-site" }), 403);
});

test("the app's own window can change things", () => {
  assert.equal(call("POST", { host: APP, origin: `http://${APP}`, "sec-fetch-site": "same-origin" }), 200);
  assert.equal(call("PATCH", { host: "localhost:4700", origin: "http://localhost:4700" }), 200);
});

test("callers that are not browsers send no Origin and still work", () => {
  assert.equal(call("POST", { host: APP }), 200);
  assert.equal(call("POST", { host: APP, "sec-fetch-mode": "cors" }), 200);
  assert.equal(call("GET", { host: APP }, "/api/calendar-feed?token=x"), 200);
});

test("a name that is not this Mac is refused, reading included", () => {
  for (const host of ["evil.example:39847", "127.0.0.1.evil.example:39847", "localhost.evil.example", ""]) {
    assert.equal(call("GET", { host }), 403, host);
    assert.equal(call("GET", { host }, "/settings"), 403, host);
  }
  for (const host of [APP, "localhost:4700", "LOCALHOST:4700", "[::1]:4700", "127.0.0.1"]) {
    assert.equal(call("GET", { host }), 200, host);
  }
});
