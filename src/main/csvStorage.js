import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

export const CSV_HEADERS = [
  "data_hora_checkin",
  "data_hora_validacao",
  "plataforma",
  "checkin_id",
  "nome_aluno",
  "usuario_id",
  "modalidade",
  "status",
  "detalhe",
  "endpoint_confirmacao",
];

/**
 * @typedef {Object} CheckinRecord
 * @property {string} data_hora_checkin
 * @property {string} data_hora_validacao
 * @property {"Wellhub"|"TotalPass"} plataforma
 * @property {string} checkin_id
 * @property {string} nome_aluno
 * @property {string} usuario_id
 * @property {string} modalidade
 * @property {"VALIDADO"|"ERRO"|"PENDENTE"} status
 * @property {string} detalhe
 * @property {string} [endpoint_confirmacao]
 */

/**
 * Escapa valores para CSV com delimitador ponto-e-vírgula (padrão Excel PT-BR).
 * @param {unknown} value
 * @returns {string}
 */
function escapeCsvField(value) {
  const str = String(value ?? "").replace(/\r?\n|\r/g, " ");
  if (str.includes(";") || str.includes('"')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Faz parsing seguro de uma linha CSV separada por ';'.
 * @param {string} line
 * @returns {string[]}
 */
function parseCsvLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ";") {
      result.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

export class CsvStorage {
  /** @param {string} csvPath */
  constructor(csvPath) {
    this.csvPath = csvPath;
    /** @type {Set<string>} */
    this.processedKeys = new Set();
    /** @type {CheckinRecord[]} */
    this.records = [];
    this.writeQueue = Promise.resolve();

    this.#ensureFileSync();
    this.#loadExistingSync();
  }

  #ensureFileSync() {
    fs.mkdirSync(path.dirname(this.csvPath), { recursive: true });
    if (!fs.existsSync(this.csvPath)) {
      const headerLine = `\uFEFF${CSV_HEADERS.join(";")}\n`;
      fs.writeFileSync(this.csvPath, headerLine, "utf-8");
    }
  }

  #loadExistingSync() {
    if (!fs.existsSync(this.csvPath)) return;
    const raw = fs.readFileSync(this.csvPath, "utf-8").replace(/^\uFEFF/, "");
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length <= 1) return;

    const headers = parseCsvLine(lines[0]);
    for (let i = 1; i < lines.length; i += 1) {
      const cols = parseCsvLine(lines[i]);
      /** @type {any} */
      const item = {};
      headers.forEach((h, idx) => {
        item[h] = cols[idx] ?? "";
      });
      if (!item.checkin_id) continue;
      this.records.push(item);
      this.processedKeys.add(`${item.plataforma}:${item.checkin_id}`);
    }
  }

  /**
   * @param {string} plataforma
   * @param {string} checkinId
   * @returns {boolean}
   */
  hasProcessed(plataforma, checkinId) {
    return this.processedKeys.has(`${plataforma}:${checkinId}`);
  }

  #queueWrite(operation) {
    const queuedOperation = this.writeQueue.then(operation);
    this.writeQueue = queuedOperation.then(
      () => undefined,
      () => undefined
    );
    return queuedOperation;
  }

  /**
   * Grava um novo check-in de forma atômica em fila para evitar colisão entre webhooks simultâneos.
   * @param {CheckinRecord} record
   * @returns {Promise<boolean>}
   */
  async append(record) {
    const key = `${record.plataforma}:${record.checkin_id}`;
    if (this.processedKeys.has(key)) {
      return false;
    }

    this.processedKeys.add(key);
    this.records.unshift(record);

    const row = `${CSV_HEADERS.map((h) => escapeCsvField(record[h])).join(";")}\n`;
    try {
      await this.#queueWrite(async () => {
        this.#ensureFileSync();
        await fsp.appendFile(this.csvPath, row, "utf-8");
      });
    } catch (error) {
      this.processedKeys.delete(key);
      const recordIndex = this.records.indexOf(record);
      if (recordIndex >= 0) this.records.splice(recordIndex, 1);
      throw error;
    }
    return true;
  }

  /**
   * Atualiza o status de um registro existente (ex: revalidação manual) e reescreve o CSV.
   * @param {string} plataforma
   * @param {string} checkinId
   * @param {"VALIDADO"|"ERRO"|"PENDENTE"} status
   * @param {string} detalhe
   * @param {string} dataValidacao
   * @returns {Promise<CheckinRecord|null>}
   */
  async updateRecord(plataforma, checkinId, status, detalhe, dataValidacao) {
    const target = this.records.find(
      (r) => r.plataforma === plataforma && r.checkin_id === checkinId
    );
    if (!target) return null;

    target.status = status;
    target.detalhe = detalhe;
    target.data_hora_validacao = dataValidacao;

    await this.rewriteAll();
    return { ...target };
  }

  async rewriteAll() {
    await this.#queueWrite(async () => {
      const ordered = [...this.records].reverse();
      const lines = [
        `\uFEFF${CSV_HEADERS.join(";")}`,
        ...ordered.map((rec) => CSV_HEADERS.map((h) => escapeCsvField(rec[h])).join(";")),
      ];
      await fsp.writeFile(this.csvPath, `${lines.join("\n")}\n`, "utf-8");
    });
  }

  /**
   * Exporta uma lista filtrada para um novo arquivo CSV escolhido pelo usuário.
   * @param {string} targetPath
   * @param {CheckinRecord[]} filteredRecords
   */
  async exportFiltered(targetPath, filteredRecords) {
    const ordered = [...filteredRecords].reverse();
    const lines = [
      `\uFEFF${CSV_HEADERS.join(";")}`,
      ...ordered.map((rec) => CSV_HEADERS.map((h) => escapeCsvField(rec[h])).join(";")),
    ];
    await fsp.writeFile(targetPath, `${lines.join("\n")}\n`, "utf-8");
  }

  /** @returns {CheckinRecord[]} */
  getAll() {
    return [...this.records];
  }
}
