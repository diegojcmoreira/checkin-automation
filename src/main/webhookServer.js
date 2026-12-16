import crypto from "node:crypto";
import http from "node:http";
import { validarTotalPass, validarWellhub } from "./partnerValidators.js";
import { enviarNotificacaoCheckinTelegram } from "./telegramNotifier.js";

/**
 * Formata data local no padrão ISO simplificado YYYY-MM-DD HH:mm:ss
 * @param {Date} [date]
 * @returns {string}
 */
export function formatLocalDateTime(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export class WebhookServer {
  /**
   * @param {import("./configStore.js").ConfigStore} configStore
   * @param {import("./csvStorage.js").CsvStorage} csvStorage
   * @param {(record: import("./csvStorage.js").CheckinRecord) => void} onCheckinProcessed
   */
  constructor(configStore, csvStorage, onCheckinProcessed) {
    this.configStore = configStore;
    this.csvStorage = csvStorage;
    this.onCheckinProcessed = onCheckinProcessed;
    /** @type {http.Server | null} */
    this.server = null;
    this.statusText = "Parado";
    this.isOnline = false;
  }

  /** @returns {Promise<{ ok: boolean, message: string }>} */
  start() {
    const cfg = this.configStore.get();
    return new Promise((resolve) => {
      this.server = http.createServer((req, res) => {
        this.#handleRequest(req, res).catch((err) => {
          this.#sendJson(res, 500, { erro: err.message });
        });
      });

      this.server.once("error", (err) => {
        this.isOnline = false;
        this.statusText = `Erro na porta ${cfg.portaServidor}: ${err.message}`;
        resolve({ ok: false, message: this.statusText });
      });

      this.server.listen(cfg.portaServidor, "0.0.0.0", () => {
        this.isOnline = true;
        this.statusText = `Online na porta ${cfg.portaServidor}`;
        resolve({ ok: true, message: this.statusText });
      });
    });
  }

  stop() {
    if (this.server) {
      this.server.close();
      this.server = null;
      this.isOnline = false;
    }
  }

  /**
   * @param {http.ServerResponse} res
   * @param {number} status
   * @param {Record<string, unknown>} payload
   */
  #sendJson(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(body),
    });
    res.end(body);
  }

  /**
   * @param {http.IncomingMessage} req
   * @returns {Promise<Buffer>}
   */
  #readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => resolve(Buffer.concat(chunks)));
      req.on("error", reject);
    });
  }

  /**
   * @param {http.IncomingMessage} req
   * @param {http.ServerResponse} res
   */
  async #handleRequest(req, res) {
    const urlPath = (req.url || "/").split("?")[0];

    if (req.method === "GET" && urlPath === "/health") {
      return this.#sendJson(res, 200, {
        status: "online",
        timestamp: formatLocalDateTime(),
      });
    }

    if (req.method !== "POST") {
      return this.#sendJson(res, 405, { erro: "Método não permitido" });
    }

    const rawBuffer = await this.#readBody(req);
    let payload = {};
    try {
      payload = JSON.parse(rawBuffer.toString("utf-8") || "{}");
    } catch {
      return this.#sendJson(res, 400, { erro: "JSON inválido" });
    }

    if (urlPath === "/webhook/wellhub") {
      const signature = String(req.headers["x-gympass-signature"] || "");
      const result = await this.processWellhub(payload, rawBuffer, signature);
      return this.#sendJson(res, result.status, result.body);
    }

    if (urlPath === "/webhook/totalpass") {
      const result = await this.processTotalPass(payload);
      return this.#sendJson(res, result.status, result.body);
    }

    return this.#sendJson(res, 404, { erro: "Endpoint de webhook não encontrado" });
  }

  /**
   * @param {any} payload
   * @param {Buffer} rawBuffer
   * @param {string} signatureHeader
   */
  async processWellhub(payload, rawBuffer, signatureHeader) {
    const cfg = this.configStore.get();

    if (cfg.wellhubWebhookSecret && !cfg.modoSimulacao) {
      const expected = crypto
        .createHmac("sha1", cfg.wellhubWebhookSecret)
        .update(rawBuffer)
        .digest("hex");
      if (expected !== signatureHeader) {
        return { status: 401, body: { erro: "Assinatura HMAC-SHA1 inválida" } };
      }
    }

    const data = payload.event_data || payload;
    const user = data.user || {};

    const checkinId = String(
      data.checkin_id ||
        data.unique_token ||
        data.gympass_id ||
        `WH-${crypto.randomBytes(4).toString("hex").toUpperCase()}`
    );

    if (this.csvStorage.hasProcessed("Wellhub", checkinId)) {
      return { status: 200, body: { status: "ja_processado", checkin_id: checkinId } };
    }

    const nomeAluno = String(
      user.name || data.user_name || data.nome_aluno || "Aluno Wellhub"
    );
    const usuarioId = String(
      user.unique_token || user.id || data.gympass_id || "-"
    );
    const modalidade = String(
      data.product_name || data.modalidade || "Musculação / Livre"
    );
    const dataCheckin = String(data.timestamp || formatLocalDateTime());

    /** @type {"VALIDADO"|"ERRO"|"PENDENTE"} */
    let status = "PENDENTE";
    let detalhe = "Validação automática pausada";

    if (cfg.autoValidar) {
      const res = await validarWellhub(checkinId, cfg);
      status = res.ok ? "VALIDADO" : "ERRO";
      detalhe = res.detalhe;
    }

    /** @type {import("./csvStorage.js").CheckinRecord} */
    const record = {
      data_hora_checkin: dataCheckin,
      data_hora_validacao: formatLocalDateTime(),
      plataforma: "Wellhub",
      checkin_id: checkinId,
      nome_aluno: nomeAluno,
      usuario_id: usuarioId,
      modalidade,
      status,
      detalhe,
      endpoint_confirmacao: cfg.wellhubUrlValidacao,
    };

    const saved = await this.csvStorage.append(record);
    this.onCheckinProcessed(record);

    if (saved && status === "VALIDADO") {
      enviarNotificacaoCheckinTelegram(record, cfg).catch((err) => {
        console.error("[Telegram] Erro ao enviar notificação:", err);
      });
    }

    return { status: 200, body: { status, checkin_id: checkinId, detalhe } };
  }

  /**
   * @param {any} payload
   */
  async processTotalPass(payload) {
    const cfg = this.configStore.get();
    const user = payload.user || {};
    const endpointConfirmacao = String(payload.endpoint || "");

    const extractedToken = endpointConfirmacao
      ? endpointConfirmacao.replace(/\/+$/, "").split("/").pop()
      : "";

    const checkinId = String(
      payload.checkin_id ||
        payload.id ||
        extractedToken ||
        `TP-${crypto.randomBytes(4).toString("hex").toUpperCase()}`
    );

    if (this.csvStorage.hasProcessed("TotalPass", checkinId)) {
      return { status: 200, body: { status: "ja_processado", checkin_id: checkinId } };
    }

    const nomeAluno = String(
      user.name || payload.user_name || payload.nome_aluno || "Aluno TotalPass"
    );
    const usuarioId = String(user.cpf || user.id || "-");
    const modalidade = String(
      payload.activity || payload.modalidade || "Musculação / Livre"
    );
    const dataCheckin = String(payload.created_at || formatLocalDateTime());

    /** @type {"VALIDADO"|"ERRO"|"PENDENTE"} */
    let status = "PENDENTE";
    let detalhe = "Validação automática pausada";

    if (cfg.autoValidar) {
      const res = await validarTotalPass(endpointConfirmacao, cfg);
      status = res.ok ? "VALIDADO" : "ERRO";
      detalhe = res.detalhe;
    }

    /** @type {import("./csvStorage.js").CheckinRecord} */
    const record = {
      data_hora_checkin: dataCheckin,
      data_hora_validacao: formatLocalDateTime(),
      plataforma: "TotalPass",
      checkin_id: checkinId,
      nome_aluno: nomeAluno,
      usuario_id: usuarioId,
      modalidade,
      status,
      detalhe,
      endpoint_confirmacao: endpointConfirmacao,
    };

    const saved = await this.csvStorage.append(record);
    this.onCheckinProcessed(record);

    if (saved && status === "VALIDADO") {
      enviarNotificacaoCheckinTelegram(record, cfg).catch((err) => {
        console.error("[Telegram] Erro ao enviar notificação:", err);
      });
    }

    return { status: 200, body: { status, checkin_id: checkinId, detalhe } };
  }
}
