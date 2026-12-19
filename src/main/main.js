import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import { ConfigStore } from "./configStore.js";
import { CsvStorage } from "./csvStorage.js";
import { validarTotalPass, validarWellhub } from "./partnerValidators.js";
import { enviarNotificacaoCheckinTelegram, enviarTesteTelegram } from "./telegramNotifier.js";
import { CloudflarePoller } from "./cloudflarePoller.js";
import { CheckinProcessor, formatLocalDateTime } from "./checkinProcessor.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Define a pasta base onde config.json e checkins_validados.csv ficam salvos.
 * Em modo empacotado portátil, salva ao lado do executável (.exe / AppImage).
 */
function resolveDataDirectory() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return process.env.PORTABLE_EXECUTABLE_DIR;
  }
  if (app.isPackaged) {
    return path.dirname(app.getPath("exe"));
  }
  return process.cwd();
}

const NOMES_EXEMPLO = [
  "Lucas Ferreira",
  "Mariana Costa",
  "Rafael Almeida",
  "Camila Souza",
  "Bruno Oliveira",
  "Fernanda Lima",
  "Gabriel Santos",
  "Juliana Martins",
  "Thiago Ribeiro",
  "Beatriz Rocha",
];

const MODALIDADES_EXEMPLO = [
  "Musculação / Livre",
  "Cross Training",
  "Pilates Studio",
  "Spinning / Bike",
  "Natação",
  "Funcional",
];

/** @type {BrowserWindow | null} */
let mainWindow = null;

async function bootstrap() {
  const dataDir = resolveDataDirectory();
  const configStore = new ConfigStore(dataDir);
  const csvStorage = new CsvStorage(configStore.getCsvPath());

  const processor = new CheckinProcessor(configStore, csvStorage, (record) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("checkin:new", record);
    }
  });
  const cloudflarePoller = new CloudflarePoller(configStore, processor, (status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("worker:status", status);
    }
  });
  cloudflarePoller.start();

  // IPC Handlers
  ipcMain.handle("app:get-initial-state", () => ({
    config: configStore.get(),
    csvPath: configStore.getCsvPath(),
    workerStatus: cloudflarePoller.getStatus(),
    records: csvStorage.getAll(),
  }));

  ipcMain.handle("config:update", (_event, partial) => {
    const updated = configStore.update(partial);
    return {
      config: updated,
      csvPath: configStore.getCsvPath(),
    };
  });

  ipcMain.handle("telegram:test", async (_event, { botToken, chatId }) => {
    return enviarTesteTelegram(botToken, chatId);
  });

  ipcMain.handle("checkin:simulate", async (_event, plataforma) => {
    const nome = NOMES_EXEMPLO[Math.floor(Math.random() * NOMES_EXEMPLO.length)];
    const modalidade =
      MODALIDADES_EXEMPLO[Math.floor(Math.random() * MODALIDADES_EXEMPLO.length)];
    const code = crypto.randomBytes(4).toString("hex").toUpperCase();

    if (plataforma === "Wellhub") {
      return processor.processWellhub({
        event_type: "checkin",
        event_data: {
          checkin_id: `WH-${code}`,
          user: { name: nome, unique_token: `USR-${code}` },
          product_name: modalidade,
          timestamp: formatLocalDateTime(),
        },
      });
    }

    return processor.processTotalPass({
      checkin_id: `TP-${code}`,
      endpoint: `https://api.totalpass.com/webhook_confirmations/TP-${code}`,
      user: { name: nome, cpf: `***.${Math.floor(100 + Math.random() * 899)}.***-**` },
      activity: modalidade,
      created_at: formatLocalDateTime(),
    });
  });

  ipcMain.handle("checkin:revalidate", async (_event, { plataforma, checkinId }) => {
    const cfg = configStore.get();
    const existing = csvStorage
      .getAll()
      .find((r) => r.plataforma === plataforma && r.checkin_id === checkinId);

    if (!existing) {
      return { ok: false, message: "Registro não encontrado" };
    }

    const res =
      plataforma === "Wellhub"
        ? await validarWellhub(checkinId, cfg)
        : await validarTotalPass(existing.endpoint_confirmacao || "", cfg);

    const updated = await csvStorage.updateRecord(
      plataforma,
      checkinId,
      res.ok ? "VALIDADO" : "ERRO",
      res.detalhe,
      formatLocalDateTime()
    );

    if (res.ok && updated) {
      enviarNotificacaoCheckinTelegram(updated, cfg).catch((err) => {
        console.error("[Telegram] Erro ao notificar após revalidação:", err);
      });
    }

    return { ok: res.ok, record: updated };
  });

  ipcMain.handle("csv:open", async () => {
    const csvPath = configStore.getCsvPath();
    await shell.openPath(csvPath);
    return csvPath;
  });

  ipcMain.handle("csv:export-filtered", async (_event, filteredRecords) => {
    if (!mainWindow) return { canceled: true };
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: "Exportar Check-ins Filtrados (CSV)",
      defaultPath: `checkins_filtrados_${formatLocalDateTime().slice(0, 10)}.csv`,
      filters: [{ name: "Planilha CSV", extensions: ["csv"] }],
    });

    if (canceled || !filePath) {
      return { canceled: true };
    }

    await csvStorage.exportFiltered(filePath, filteredRecords);
    return { canceled: false, filePath };
  });

  /** @type {import("electron").BrowserWindowConstructorOptions} */
  const windowOptions = {
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 720,
    title: "Validador Automático de Check-in — Wellhub & TotalPass",
    backgroundColor: "#0b1120",
    titleBarStyle: "hidden",
    ...(process.platform === "win32"
      ? {
          titleBarOverlay: {
            color: "#f4f1ed",
            symbolColor: "#2a2623",
            height: 72,
          },
        }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  };

  mainWindow = new BrowserWindow(windowOptions);

  mainWindow.setMenuBarVisibility(false);
  await mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));

  app.on("before-quit", () => {
    cloudflarePoller.stop();
  });
}

app.whenReady().then(bootstrap);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
