import fs from "node:fs";
import path from "node:path";

/**
 * @typedef {Object} AppConfig
 * @property {number} portaServidor
 * @property {boolean} autoValidar
 * @property {boolean} modoSimulacao
 * @property {string} arquivoCsv
 * @property {string} wellhubUrlValidacao
 * @property {string} wellhubToken
 * @property {string} wellhubGymId
 * @property {string} wellhubWebhookSecret
 * @property {string} totalpassPartnerKey
 * @property {string} totalpassPlaceKey
 * @property {boolean} telegramAtivo
 * @property {string} telegramBotToken
 * @property {string} telegramChatId
 * @property {boolean} telegramNotificarSimulacao
 */

/** @type {AppConfig} */
export const DEFAULT_CONFIG = {
  portaServidor: 8080,
  autoValidar: true,
  modoSimulacao: true,
  arquivoCsv: "checkins_validados.csv",
  wellhubUrlValidacao: "https://api.partners.gympass.com/access/v1/validate",
  wellhubToken: "",
  wellhubGymId: "",
  wellhubWebhookSecret: "",
  totalpassPartnerKey: "",
  totalpassPlaceKey: "",
  telegramAtivo: false,
  telegramBotToken: "",
  telegramChatId: "",
  telegramNotificarSimulacao: true,
};

export class ConfigStore {
  /**
   * @param {string} baseDir Diretório onde config.json e o CSV serão salvos
   */
  constructor(baseDir) {
    this.baseDir = baseDir;
    this.configPath = path.join(baseDir, "config.json");
    /** @type {AppConfig} */
    this.config = this.#load();
  }

  /** @returns {AppConfig} */
  #load() {
    fs.mkdirSync(this.baseDir, { recursive: true });
    if (!fs.existsSync(this.configPath)) {
      this.#write(DEFAULT_CONFIG);
      return { ...DEFAULT_CONFIG };
    }
    try {
      const raw = fs.readFileSync(this.configPath, "utf-8");
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_CONFIG, ...parsed };
    } catch {
      this.#write(DEFAULT_CONFIG);
      return { ...DEFAULT_CONFIG };
    }
  }

  /** @param {AppConfig} cfg */
  #write(cfg) {
    fs.writeFileSync(this.configPath, JSON.stringify(cfg, null, 2), "utf-8");
  }

  /** @returns {AppConfig} */
  get() {
    return { ...this.config };
  }

  /**
   * @param {Partial<AppConfig>} partial
   * @returns {AppConfig}
   */
  update(partial) {
    this.config = { ...this.config, ...partial };
    this.#write(this.config);
    return this.get();
  }

  /** @returns {string} */
  getCsvPath() {
    const csvName = this.config.arquivoCsv || "checkins_validados.csv";
    return path.isAbsolute(csvName) ? csvName : path.join(this.baseDir, csvName);
  }
}
