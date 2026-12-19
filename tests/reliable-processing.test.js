import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { CsvStorage } from "../src/main/csvStorage.js";
import { DEFAULT_CONFIG } from "../src/main/configStore.js";
import { CheckinProcessor } from "../src/main/checkinProcessor.js";
import { validarTotalPass } from "../src/main/partnerValidators.js";

test("poll retries reuse the queue event ID when provider IDs are missing", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "checkin-processor-test-"));
  const storage = new CsvStorage(path.join(tempDir, "history.csv"));
  const processed = [];
  const processor = new CheckinProcessor(
    { get: () => ({ ...DEFAULT_CONFIG, modoSimulacao: true }) },
    storage,
    (record) => processed.push(record)
  );
  const eventId = "1800000000000-00000000-0000-4000-8000-000000000001";

  try {
    const wellhubPayload = { event_type: "checkin", event_data: { user: { name: "Teste" } } };
    const totalPassPayload = { user: { name: "Teste" } };
    await processor.process("Wellhub", wellhubPayload, eventId);
    await processor.process("Wellhub", wellhubPayload, eventId);
    await processor.process("TotalPass", totalPassPayload, eventId);
    await processor.process("TotalPass", totalPassPayload, eventId);

    assert.deepEqual(
      storage.getAll().map(({ plataforma, checkin_id }) => `${plataforma}:${checkin_id}`),
      [`TotalPass:TP-${eventId}`, `Wellhub:WH-${eventId}`]
    );
    assert.equal(processed.length, 2);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("CSV write failures do not mark a check-in processed and the queue recovers", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "checkin-storage-test-"));
  const csvPath = path.join(tempDir, "history.csv");
  const storage = new CsvStorage(csvPath);
  const backupPath = path.join(tempDir, "history-backup.csv");
  const record = {
    data_hora_checkin: "2026-12-15 12:00:00",
    data_hora_validacao: "2026-12-15 12:00:01",
    plataforma: "Wellhub",
    checkin_id: "WH-RETRY-001",
    nome_aluno: "Teste",
    usuario_id: "USR-1",
    modalidade: "Teste",
    status: "VALIDADO",
    detalhe: "Teste",
    endpoint_confirmacao: "",
  };

  try {
    fs.renameSync(csvPath, backupPath);
    fs.mkdirSync(csvPath);

    await assert.rejects(storage.append(record));
    assert.equal(storage.hasProcessed("Wellhub", record.checkin_id), false);
    assert.equal(storage.getAll().length, 0);

    fs.rmdirSync(csvPath);
    fs.renameSync(backupPath, csvPath);
    assert.equal(await storage.append(record), true);
    assert.equal(storage.hasProcessed("Wellhub", record.checkin_id), true);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("TotalPass confirmation rejects non-partner URLs without making a request", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("Fetch should not run for an untrusted URL");
  };

  try {
    const result = await validarTotalPass(
      "http://127.0.0.1:8080/webhook_confirmations/test",
      {
        modoSimulacao: false,
        totalpassPartnerKey: "test-partner-key",
        totalpassPlaceKey: "test-place-key",
      }
    );
    assert.equal(result.ok, false);
    assert.match(result.detalhe, /URL de confirmação TotalPass não permitida/);
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
