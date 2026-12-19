import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import worker, { CheckinQueue } from "../worker/index.js";

class MemoryStorage {
  constructor() {
    this.values = new Map();
  }

  async put(key, value) {
    this.values.set(key, structuredClone(value));
  }

  async get(key) {
    const value = this.values.get(key);
    return value === undefined ? undefined : structuredClone(value);
  }

  async delete(key) {
    return this.values.delete(key);
  }

  async list({ prefix, limit }) {
    const entries = Array.from(this.values.entries())
      .filter(([key]) => key.startsWith(prefix))
      .sort(([left], [right]) => left.localeCompare(right))
      .slice(0, limit);
    return new Map(entries.map(([key, value]) => [key, structuredClone(value)]));
  }
}

function createEnvironment() {
  const queue = new CheckinQueue({ storage: new MemoryStorage() });
  return {
    APP_API_TOKEN: "app-test-token-that-is-at-least-32-chars",
    WELLHUB_WEBHOOK_SECRET: "wellhub-test-secret",
    TOTALPASS_WEBHOOK_PATH_SECRET: "totalpass-path-test-secret-that-is-long-enough",
    CHECKIN_QUEUE: {
      idFromName: () => "checkins",
      get: () => ({
        fetch: (input, init) => queue.fetch(new Request(input, init)),
      }),
    },
  };
}

function workerRequest(path, init = {}) {
  return new Request(`https://worker.test${path}`, init);
}

test("queue redelivers unacknowledged events and deletes acknowledged events", async () => {
  const storage = new MemoryStorage();
  const queue = new CheckinQueue({ storage });
  const originalNow = Date.now;
  let now = 1_800_000_000_000;
  Date.now = () => now;

  try {
    const enqueueResponse = await queue.fetch(
      workerRequest("/enqueue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "TotalPass",
          payload: { checkin_id: "TP-123" },
        }),
      })
    );
    const { id } = await enqueueResponse.json();

    const poll = () =>
      queue.fetch(
        workerRequest("/poll", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ limit: 10 }),
        })
      );

    const parallelPolls = await Promise.all([poll(), poll()]);
    const parallelEvents = await Promise.all(parallelPolls.map((response) => response.json()));
    assert.equal(parallelEvents[0].events.length + parallelEvents[1].events.length, 1);
    assert.equal((await (await poll()).json()).events.length, 0);

    now += 5 * 60 * 1000 + 1;
    assert.equal((await (await poll()).json()).events[0].id, id);

    await queue.fetch(
      workerRequest("/ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      })
    );
    assert.equal((await (await poll()).json()).events.length, 0);
  } finally {
    Date.now = originalNow;
  }
});

test("Worker protects polling and verifies the Wellhub signature", async () => {
  const env = createEnvironment();
  const unauthorized = await worker.fetch(
    workerRequest("/api/poll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ limit: 10 }),
    }),
    env
  );
  assert.equal(unauthorized.status, 401);

  const body = JSON.stringify({
    event_type: "checkin",
    event_data: { checkin_id: "WH-123" },
  });
  const invalidSignature = await worker.fetch(
    workerRequest("/webhook/wellhub", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-gympass-signature": "invalid",
      },
      body,
    }),
    env
  );
  assert.equal(invalidSignature.status, 401);

  const signature = createHmac("sha1", env.WELLHUB_WEBHOOK_SECRET)
    .update(body)
    .digest("hex");
  const accepted = await worker.fetch(
    workerRequest("/webhook/wellhub", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-gympass-signature": signature,
      },
      body,
    }),
    env
  );
  assert.equal(accepted.status, 202);

  const polled = await worker.fetch(
    workerRequest("/api/poll", {
      method: "POST",
      headers: {
        Authorization: "Bearer app-test-token-that-is-at-least-32-chars",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ limit: 10 }),
    }),
    env
  );
  const { events } = await polled.json();
  assert.equal(events.length, 1);
  assert.equal(events[0].platform, "Wellhub");
});

test("TotalPass webhook requires its private path secret", async () => {
  const env = createEnvironment();
  const init = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ checkin_id: "TP-456" }),
  };

  const publicPath = await worker.fetch(workerRequest("/webhook/totalpass", init), env);
  assert.equal(publicPath.status, 404);

  const privatePath = await worker.fetch(
    workerRequest(`/webhook/totalpass/${env.TOTALPASS_WEBHOOK_PATH_SECRET}`, init),
    env
  );
  assert.equal(privatePath.status, 202);
});
