import crypto from "node:crypto";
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

export class CheckinProcessor {
  /**
   * @param {import("./configStore.js").ConfigStore} configStore
   * @param {import("./csvStorage.js").CsvStorage} csvStorage
   * @param {(record: import("./csvStorage.js").CheckinRecord) => void} onCheckinProcessed
   */
  constructor(configStore, csvStorage, onCheckinProcessed) {
    this.configStore = configStore;
    this.csvStorage = csvStorage;
    this.onCheckinProcessed = onCheckinProcessed;
  }

  /**
   * @param {"Wellhub"|"TotalPass"} platform
   * @param {unknown} payload
   * @param {string} [eventId]
   */
  process(platform, payload, eventId = "") {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("Payload de check-in inválido");
    }
    if (platform === "Wellhub") return this.processWellhub(payload, eventId);
    if (platform === "TotalPass") return this.processTotalPass(payload, eventId);
    throw new Error(`Plataforma não suportada: ${platform}`);
  }

  /**
   * @param {any} payload
   * @param {string} [eventId]
   */
  async processWellhub(payload, eventId = "") {
    const cfg = this.configStore.get();

    const data = payload.event_data || payload;
    const user = data.user || {};

    const checkinId = String(
      data.checkin_id ||
        data.unique_token ||
        data.gympass_id ||
      (eventId
        ? `WH-${eventId}`
        : `WH-${crypto.randomBytes(4).toString("hex").toUpperCase()}`)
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
   * @param {string} [eventId]
   */
  async processTotalPass(payload, eventId = "") {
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
      (eventId
        ? `TP-${eventId}`
        : `TP-${crypto.randomBytes(4).toString("hex").toUpperCase()}`)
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
