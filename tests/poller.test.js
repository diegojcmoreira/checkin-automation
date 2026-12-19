import assert from "node:assert/strict";
import test from "node:test";
import { CloudflarePoller } from "../src/main/cloudflarePoller.js";

test("poller acknowledges an event only after the processor succeeds", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let resolveAcknowledged;
  const acknowledged = new Promise((resolve) => {
    resolveAcknowledged = resolve;
  });
  globalThis.fetch = async (url, options) => {
    const endpoint = new URL(url).pathname;
    calls.push(endpoint);
    if (endpoint === "/api/poll") {
      return new Response(
        JSON.stringify({
          events: [
            {
              id: "1800000000000-00000000-0000-4000-8000-000000000001",
              platform: "Wellhub",
              payload: { checkin_id: "WH-TEST-1" },
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (endpoint === "/api/ack") resolveAcknowledged();
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const processor = {
    async process(platform, payload) {
      calls.push(`process:${platform}:${payload.checkin_id}`);
    },
  };
  const poller = new CloudflarePoller(
    {
      get: () => ({
        cloudflareWorkerUrl: "https://worker.test",
        cloudflareWorkerToken: "test-token-at-least-32-characters-long",
      }),
    },
    processor,
    () => {}
  );
  let timeout;

  try {
    poller.start();
    await Promise.race([
      acknowledged,
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Polling timed out")), 2_000);
      }),
    ]);
    assert.deepEqual(calls, [
      "/api/poll",
      "process:Wellhub:WH-TEST-1",
      "/api/ack",
    ]);
  } finally {
    clearTimeout(timeout);
    poller.stop();
    globalThis.fetch = originalFetch;
  }
});
