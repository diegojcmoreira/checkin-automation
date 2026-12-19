const POLL_INTERVAL_MS = 5_000;
const REQUEST_TIMEOUT_MS = 15_000;

export class CloudflarePoller {
  /**
   * @param {import("./configStore.js").ConfigStore} configStore
   * @param {import("./checkinProcessor.js").CheckinProcessor} processor
   * @param {(status: { online: boolean, text: string }) => void} onStatusChange
   */
  constructor(configStore, processor, onStatusChange) {
    this.configStore = configStore;
    this.processor = processor;
    this.onStatusChange = onStatusChange;
    this.isOnline = false;
    this.statusText = "Aguardando configuração do Worker";
    this.interval = null;
    this.isPolling = false;
  }

  start() {
    if (this.interval) return;
    this.interval = setInterval(() => {
      this.#poll().catch((error) => {
        this.#setStatus(false, `Erro no polling: ${error.message}`);
      });
    }, POLL_INTERVAL_MS);
    this.#poll().catch((error) => {
      this.#setStatus(false, `Erro no polling: ${error.message}`);
    });
  }

  stop() {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
  }

  getStatus() {
    return { online: this.isOnline, text: this.statusText };
  }

  #setStatus(online, text) {
    if (this.isOnline === online && this.statusText === text) return;
    this.isOnline = online;
    this.statusText = text;
    this.onStatusChange(this.getStatus());
  }

  async #request(baseUrl, token, endpoint, payload) {
    const response = await fetch(`${baseUrl.replace(/\/+$/, "")}${endpoint}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const text = await response.text();
    let result = {};
    try {
      result = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`Resposta inválida do Worker (HTTP ${response.status})`);
    }
    if (!response.ok) {
      throw new Error(result.error || `Worker respondeu HTTP ${response.status}`);
    }
    return result;
  }

  async #poll() {
    if (this.isPolling) return;
    this.isPolling = true;

    try {
      const cfg = this.configStore.get();
      const baseUrl = String(cfg.cloudflareWorkerUrl || "").trim();
      const token = String(cfg.cloudflareWorkerToken || "").trim();
      if (!baseUrl || !token) {
        this.#setStatus(false, "Configure a URL e o token do Cloudflare Worker");
        return;
      }

      const parsedUrl = new URL(baseUrl);
      if (
        parsedUrl.protocol !== "https:" &&
        !["localhost", "127.0.0.1"].includes(parsedUrl.hostname)
      ) {
        throw new Error("A URL do Worker deve usar HTTPS");
      }

      const result = await this.#request(baseUrl, token, "/api/poll", { limit: 10 });
      if (!Array.isArray(result.events)) {
        throw new Error("Resposta do Worker não contém uma lista de eventos");
      }

      this.#setStatus(true, "Cloudflare Worker online");
      for (const event of result.events) {
        try {
          await this.processor.process(event.platform, event.payload, event.id);
          await this.#request(baseUrl, token, "/api/ack", { id: event.id });
        } catch (error) {
          console.error(`[Cloudflare Worker] Erro ao processar evento ${event.id}:`, error);
          try {
            await this.#request(baseUrl, token, "/api/release", { id: event.id });
          } catch (releaseError) {
            console.error(
              `[Cloudflare Worker] Não foi possível liberar evento ${event.id}:`,
              releaseError
            );
          }
        }
      }
    } catch (error) {
      this.#setStatus(false, `Cloudflare Worker offline: ${error.message}`);
    } finally {
      this.isPolling = false;
    }
  }
}
