import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { api } from "../client/api.ts";

test("timed reads report a timeout rather than remaining in a loading state", async () => {
  const fetch = mock.method(globalThis, "fetch", (_path, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener("abort", () => reject(new Error("aborted")));
  }));
  try {
    await assert.rejects(api("/api/campus/terms", { timeoutMs: 5 }), /server took too long/i);
    assert.equal(fetch.mock.callCount(), 1);
  } finally {
    fetch.mock.restore();
  }
});
