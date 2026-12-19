const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;
const MAX_POLL_BATCH_SIZE = 10;

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function constantTimeEqual(left, right) {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);

  for (let index = 0; index < length; index += 1) {
    difference |= (a[index] || 0) ^ (b[index] || 0);
  }

  return difference === 0;
}

async function readLimitedBody(request) {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_WEBHOOK_BODY_BYTES) return null;
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_WEBHOOK_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function verifyWellhubSignature(rawBody, signature, secret) {
  if (!secret || !signature) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(rawBody)
  );
  const expected = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  const supplied = signature.trim().toLowerCase().replace(/^sha1=/, "");
  return constantTimeEqual(expected, supplied);
}

async function callQueue(env, path, payload) {
  const id = env.CHECKIN_QUEUE.idFromName("checkin-events");
  const stub = env.CHECKIN_QUEUE.get(id);
  return stub.fetch(`https://checkin-queue.internal${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

async function handleWebhook(request, env, platform) {
  const rawBody = await readLimitedBody(request);
  if (rawBody === null) {
    return jsonResponse({ error: "Payload excede o limite de 64 KiB" }, 413);
  }

  let payload;
  try {
    payload = JSON.parse(rawBody || "{}");
  } catch {
    return jsonResponse({ error: "JSON inválido" }, 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return jsonResponse({ error: "O payload deve ser um objeto JSON" }, 400);
  }

  if (platform === "Wellhub") {
    if (!env.WELLHUB_WEBHOOK_SECRET) {
      return jsonResponse({ error: "WELLHUB_WEBHOOK_SECRET não configurado" }, 503);
    }
    const signature = request.headers.get("x-gympass-signature") || "";
    const valid = await verifyWellhubSignature(
      rawBody,
      signature,
      env.WELLHUB_WEBHOOK_SECRET
    );
    if (!valid) {
      return jsonResponse({ error: "Assinatura Wellhub inválida" }, 401);
    }
  }

  try {
    const queued = await callQueue(env, "/enqueue", { platform, payload });
    if (!queued.ok) {
      console.error(`Queue enqueue failed with HTTP ${queued.status}`);
      return jsonResponse({ error: "Não foi possível enfileirar o check-in" }, 503);
    }
    const result = await queued.json();
    return jsonResponse({ status: "enfileirado", id: result.id }, 202);
  } catch (error) {
    console.error("Queue enqueue failed:", error);
    return jsonResponse({ error: "Fila temporariamente indisponível" }, 503);
  }
}

async function handleAuthenticatedApi(request, env, pathname) {
  if (!env.APP_API_TOKEN || env.APP_API_TOKEN.length < 32) {
    return jsonResponse({ error: "APP_API_TOKEN não configurado ou muito curto" }, 503);
  }

  const authorization = request.headers.get("authorization") || "";
  const suppliedToken = authorization.replace(/^Bearer\s+/i, "");
  if (
    !authorization.toLowerCase().startsWith("bearer ") ||
    !constantTimeEqual(env.APP_API_TOKEN, suppliedToken)
  ) {
    return jsonResponse({ error: "Não autorizado" }, 401);
  }

  let payload = {};
  if (request.method === "POST") {
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: "JSON inválido" }, 400);
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return jsonResponse({ error: "O payload deve ser um objeto JSON" }, 400);
    }
  }

  let queuePath;
  if (pathname === "/api/poll" && request.method === "POST") {
    const requestedLimit = Number(payload.limit) || MAX_POLL_BATCH_SIZE;
    queuePath = "/poll";
    payload = {
      limit: Math.max(1, Math.min(MAX_POLL_BATCH_SIZE, Math.floor(requestedLimit))),
    };
  } else if (pathname === "/api/ack" && request.method === "POST") {
    queuePath = "/ack";
  } else if (pathname === "/api/release" && request.method === "POST") {
    queuePath = "/release";
  } else {
    return jsonResponse({ error: "Endpoint não encontrado" }, 404);
  }

  try {
    const response = await callQueue(env, queuePath, payload);
    return new Response(response.body, {
      status: response.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Queue request failed:", error);
    return jsonResponse({ error: "Fila temporariamente indisponível" }, 503);
  }
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    if (request.method === "GET" && pathname === "/health") {
      return jsonResponse({ status: "online" });
    }
    if (request.method === "POST" && pathname === "/webhook/wellhub") {
      return handleWebhook(request, env, "Wellhub");
    }
    if (
      request.method === "POST" &&
      env.TOTALPASS_WEBHOOK_PATH_SECRET &&
      env.TOTALPASS_WEBHOOK_PATH_SECRET.length >= 32 &&
      pathname === `/webhook/totalpass/${env.TOTALPASS_WEBHOOK_PATH_SECRET}`
    ) {
      return handleWebhook(request, env, "TotalPass");
    }
    if (pathname.startsWith("/webhook/totalpass")) {
      return jsonResponse(
        { error: "Endpoint TotalPass inválido ou TOTALPASS_WEBHOOK_PATH_SECRET ausente" },
        404
      );
    }
    if (pathname.startsWith("/api/")) {
      return handleAuthenticatedApi(request, env, pathname);
    }

    return jsonResponse({ error: "Endpoint não encontrado" }, 404);
  },
};

export class CheckinQueue {
  constructor(ctx) {
    this.storage = ctx.storage;
    this.operationQueue = Promise.resolve();
  }

  async fetch(request) {
    const operation = this.operationQueue.then(() => this.#handleRequest(request));
    this.operationQueue = operation.then(
      () => undefined,
      () => undefined
    );
    return operation;
  }

  async #handleRequest(request) {
    if (request.method !== "POST") {
      return jsonResponse({ error: "Método não permitido" }, 405);
    }

    const { pathname } = new URL(request.url);
    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: "JSON inválido" }, 400);
    }

    if (pathname === "/enqueue") {
      if (
        !["Wellhub", "TotalPass"].includes(payload.platform) ||
        !payload.payload ||
        typeof payload.payload !== "object" ||
        Array.isArray(payload.payload)
      ) {
        return jsonResponse({ error: "Evento inválido" }, 400);
      }

      const receivedAt = Date.now();
      const id = `${String(receivedAt).padStart(13, "0")}-${crypto.randomUUID()}`;
      await this.storage.put(`event:${id}`, {
        id,
        platform: payload.platform,
        payload: payload.payload,
        receivedAt,
        leaseExpiresAt: 0,
        attempts: 0,
      });
      return jsonResponse({ id }, 202);
    }

    if (pathname === "/poll") {
      const limit = Math.max(1, Math.min(MAX_POLL_BATCH_SIZE, Number(payload.limit) || 1));
      const now = Date.now();
      const storedEvents = await this.storage.list({ prefix: "event:", limit: 1000 });
      const events = [];

      for (const [key, event] of storedEvents) {
        if (event.leaseExpiresAt > now) continue;

        event.leaseExpiresAt = now + 5 * 60 * 1000;
        event.attempts += 1;
        await this.storage.put(key, event);
        events.push({
          id: event.id,
          platform: event.platform,
          payload: event.payload,
          receivedAt: event.receivedAt,
          attempts: event.attempts,
        });
        if (events.length >= limit) break;
      }

      return jsonResponse({ events });
    }

    if (pathname === "/ack" || pathname === "/release") {
      if (typeof payload.id !== "string" || !/^\d{13}-[0-9a-f-]{36}$/i.test(payload.id)) {
        return jsonResponse({ error: "ID de evento inválido" }, 400);
      }

      const key = `event:${payload.id}`;
      if (pathname === "/ack") {
        await this.storage.delete(key);
        return jsonResponse({ ok: true });
      }

      const event = await this.storage.get(key);
      if (!event) return jsonResponse({ ok: true });
      event.leaseExpiresAt =
        Date.now() + Math.min(5 * 60 * 1000, 30_000 * 2 ** Math.min(event.attempts - 1, 4));
      await this.storage.put(key, event);
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: "Endpoint de fila não encontrado" }, 404);
  }
}
