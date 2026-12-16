/**
 * Camada de visualização e motor de filtros em tempo real (Electron Renderer).
 */

const state = {
  config: null,
  csvPath: "",
  records: [],
  filteredRecords: [],
  selectedRecord: null,
  activeHourFilter: null,
};

const el = {
  serverDot: document.getElementById("serverDot"),
  serverStatusText: document.getElementById("serverStatusText"),
  telegramBadge: document.getElementById("telegramBadge"),
  modeBadge: document.getElementById("modeBadge"),
  toggleAutoValidar: document.getElementById("toggleAutoValidar"),
  btnSimWellhub: document.getElementById("btnSimWellhub"),
  btnSimTotalPass: document.getElementById("btnSimTotalPass"),

  homeTokenCount: document.getElementById("homeTokenCount"),
  homeCheckinCount: document.getElementById("homeCheckinCount"),
  homeServerStatus: document.getElementById("homeServerStatus"),
  homeMode: document.getElementById("homeMode"),

  kpiFiltrado: document.getElementById("kpiFiltrado"),
  kpiTotalAcumulado: document.getElementById("kpiTotalAcumulado"),
  kpiResumoTexto: document.getElementById("kpiResumoTexto"),
  kpiWellhub: document.getElementById("kpiWellhub"),
  kpiWellhubPct: document.getElementById("kpiWellhubPct"),
  barWellhub: document.getElementById("barWellhub"),
  kpiTotalPass: document.getElementById("kpiTotalPass"),
  kpiTotalPassPct: document.getElementById("kpiTotalPassPct"),
  barTotalPass: document.getElementById("barTotalPass"),
  kpiPicoHora: document.getElementById("kpiPicoHora"),
  kpiPicoDetalhe: document.getElementById("kpiPicoDetalhe"),
  kpiTaxaSucesso: document.getElementById("kpiTaxaSucesso"),

  hourlyChart: document.getElementById("hourlyChart"),

  filterPessoa: document.getElementById("filterPessoa"),
  filterDataInicio: document.getElementById("filterDataInicio"),
  filterDataFim: document.getElementById("filterDataFim"),
  filterHoraInicio: document.getElementById("filterHoraInicio"),
  filterHoraFim: document.getElementById("filterHoraFim"),
  filterPlataforma: document.getElementById("filterPlataforma"),
  filterStatus: document.getElementById("filterStatus"),
  filterModalidade: document.getElementById("filterModalidade"),
  btnLimparFiltros: document.getElementById("btnLimparFiltros"),
  btnExportarFiltrado: document.getElementById("btnExportarFiltrado"),
  btnAbrirCsv: document.getElementById("btnAbrirCsv"),
  csvPathLabel: document.getElementById("csvPathLabel"),

  checkinTableBody: document.getElementById("checkinTableBody"),
  emptyState: document.getElementById("emptyState"),

  detailDrawer: document.getElementById("detailDrawer"),
  drawerBackdrop: document.getElementById("drawerBackdrop"),
  drawerContent: document.getElementById("drawerContent"),
  btnCloseDrawer: document.getElementById("btnCloseDrawer"),
  btnCloseDrawerBottom: document.getElementById("btnCloseDrawerBottom"),
  btnRevalidate: document.getElementById("btnRevalidate"),

  settingsModal: document.getElementById("settingsModal"),
  settingsForm: document.getElementById("settingsForm"),
  btnCloseSettings: document.getElementById("btnCloseSettings"),
  btnCancelSettings: document.getElementById("btnCancelSettings"),
  urlWebhookWellhub: document.getElementById("urlWebhookWellhub"),
  urlWebhookTotalPass: document.getElementById("urlWebhookTotalPass"),
  cfgModoSimulacao: document.getElementById("cfgModoSimulacao"),
  cfgPorta: document.getElementById("cfgPorta"),
  cfgArquivoCsv: document.getElementById("cfgArquivoCsv"),
  cfgTelegramAtivo: document.getElementById("cfgTelegramAtivo"),
  cfgTelegramToken: document.getElementById("cfgTelegramToken"),
  cfgTelegramChatId: document.getElementById("cfgTelegramChatId"),
  cfgTelegramSimulacao: document.getElementById("cfgTelegramSimulacao"),
  btnTestTelegram: document.getElementById("btnTestTelegram"),
  cfgWellhubToken: document.getElementById("cfgWellhubToken"),
  cfgWellhubGymId: document.getElementById("cfgWellhubGymId"),
  cfgWellhubSecret: document.getElementById("cfgWellhubSecret"),
  cfgTotalPassPartner: document.getElementById("cfgTotalPassPartner"),
  cfgTotalPassPlace: document.getElementById("cfgTotalPassPlace"),

  toastContainer: document.getElementById("toastContainer"),
};

function todayIsoDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(message, variant = "") {
  const toast = document.createElement("div");
  toast.className = `toast ${variant}`.trim();
  toast.textContent = message;
  el.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4000);
}

function syncHeaderConfig() {
  const cfg = state.config;
  if (!cfg) return;
  el.toggleAutoValidar.checked = Boolean(cfg.autoValidar);
  el.modeBadge.textContent = cfg.modoSimulacao ? "MODO SIMULAÇÃO" : "MODO PRODUÇÃO";
  el.modeBadge.classList.toggle("production", !cfg.modoSimulacao);

  const telegramOk = Boolean(cfg.telegramAtivo && cfg.telegramBotToken && cfg.telegramChatId);
  el.telegramBadge.textContent = telegramOk ? "✈ Telegram Ativo" : "✈ Telegram Off";
  el.telegramBadge.classList.toggle("on", telegramOk);

  el.csvPathLabel.textContent = state.csvPath;
  el.homeMode.textContent = cfg.modoSimulacao ? "Simulação" : "Produção";
  el.urlWebhookWellhub.textContent = `http://localhost:${cfg.portaServidor}/webhook/wellhub`;
  el.urlWebhookTotalPass.textContent = `http://localhost:${cfg.portaServidor}/webhook/totalpass`;
}

function refreshModalidadesOptions() {
  const current = el.filterModalidade.value;
  const modalidades = Array.from(
    new Set(state.records.map((r) => r.modalidade).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, "pt-BR"));

  el.filterModalidade.innerHTML = `<option value="ALL">Todas (${modalidades.length})</option>`;
  for (const mod of modalidades) {
    const opt = document.createElement("option");
    opt.value = mod;
    opt.textContent = mod;
    el.filterModalidade.appendChild(opt);
  }
  if (modalidades.includes(current)) {
    el.filterModalidade.value = current;
  }
}

/**
 * Extrai data (YYYY-MM-DD) e hora (HH:mm) de um timestamp "YYYY-MM-DD HH:mm:ss".
 */
function parseRecordDateTime(record) {
  const raw = record.data_hora_validacao || record.data_hora_checkin || "";
  const [datePart = "", timePart = "00:00:00"] = raw.split(" ");
  return {
    date: datePart,
    timeHHMM: timePart.slice(0, 5),
    hourInt: Number.parseInt(timePart.slice(0, 2), 10) || 0,
  };
}

function applyFilters() {
  const query = el.filterPessoa.value.trim().toLowerCase();
  const dataInicio = el.filterDataInicio.value;
  const dataFim = el.filterDataFim.value;
  const horaInicio = el.filterHoraInicio.value;
  const horaFim = el.filterHoraFim.value;
  const plataforma = el.filterPlataforma.value;
  const status = el.filterStatus.value;
  const modalidade = el.filterModalidade.value;

  state.filteredRecords = state.records.filter((rec) => {
    const { date, timeHHMM } = parseRecordDateTime(rec);

    if (query) {
      const alvo = `${rec.nome_aluno} ${rec.usuario_id} ${rec.checkin_id}`.toLowerCase();
      if (!alvo.includes(query)) return false;
    }

    if (dataInicio && date && date < dataInicio) return false;
    if (dataFim && date && date > dataFim) return false;

    if (horaInicio && timeHHMM && timeHHMM < horaInicio) return false;
    if (horaFim && timeHHMM && timeHHMM > horaFim) return false;

    if (plataforma !== "ALL" && rec.plataforma !== plataforma) return false;
    if (status !== "ALL" && rec.status !== status) return false;
    if (modalidade !== "ALL" && rec.modalidade !== modalidade) return false;

    return true;
  });

  renderKpis();
  renderHourlyChart();
  renderTable();
}

function renderKpis() {
  const totalGeral = state.records.length;
  const list = state.filteredRecords;
  const total = list.length;

  const whCount = list.filter((r) => r.plataforma === "Wellhub").length;
  const tpCount = list.filter((r) => r.plataforma === "TotalPass").length;
  const validadosCount = list.filter((r) => r.status === "VALIDADO").length;

  const whPct = total > 0 ? Math.round((whCount / total) * 100) : 0;
  const tpPct = total > 0 ? Math.round((tpCount / total) * 100) : 0;
  const sucessoPct = total > 0 ? Math.round((validadosCount / total) * 100) : 100;

  el.kpiFiltrado.textContent = String(total);
  el.homeCheckinCount.textContent = String(totalGeral);
  el.homeTokenCount.textContent = String(
    new Set(state.records.map((record) => record.usuario_id).filter(Boolean)).size
  );
  el.kpiTotalAcumulado.textContent = `Total geral: ${totalGeral}`;
  el.kpiResumoTexto.textContent =
    total === totalGeral
      ? "Exibindo todos os registros"
      : `Filtrado de ${totalGeral} check-ins salvos`;

  el.kpiWellhub.textContent = String(whCount);
  el.kpiWellhubPct.textContent = `${whPct}%`;
  el.barWellhub.style.width = `${whPct}%`;

  el.kpiTotalPass.textContent = String(tpCount);
  el.kpiTotalPassPct.textContent = `${tpPct}%`;
  el.barTotalPass.style.width = `${tpPct}%`;

  el.kpiTaxaSucesso.textContent = `${sucessoPct}% validados`;

  const byHour = new Array(24).fill(0);
  for (const r of list) {
    const { hourInt } = parseRecordDateTime(r);
    if (hourInt >= 0 && hourInt < 24) byHour[hourInt] += 1;
  }
  const maxVal = Math.max(...byHour);
  if (maxVal > 0) {
    const peakHour = byHour.indexOf(maxVal);
    const hh = String(peakHour).padStart(2, "0");
    el.kpiPicoHora.textContent = `${hh}:00 – ${hh}:59`;
    el.kpiPicoDetalhe.textContent = `${maxVal} check-in(s) nessa faixa`;
  } else {
    el.kpiPicoHora.textContent = "--:--";
    el.kpiPicoDetalhe.textContent = "Sem movimento no filtro";
  }
}

function renderHourlyChart() {
  const buckets = Array.from({ length: 24 }, () => ({ wellhub: 0, totalpass: 0 }));

  for (const rec of state.filteredRecords) {
    const { hourInt } = parseRecordDateTime(rec);
    if (hourInt < 0 || hourInt > 23) continue;
    if (rec.plataforma === "Wellhub") buckets[hourInt].wellhub += 1;
    else buckets[hourInt].totalpass += 1;
  }

  const maxTotal = Math.max(1, ...buckets.map((b) => b.wellhub + b.totalpass));
  el.hourlyChart.innerHTML = "";

  buckets.forEach((b, hour) => {
    const sum = b.wellhub + b.totalpass;
    const whHeight = Math.round((b.wellhub / maxTotal) * 72);
    const tpHeight = Math.round((b.totalpass / maxTotal) * 72);
    const hh = String(hour).padStart(2, "0");

    const col = document.createElement("div");
    col.className = "hour-col";
    if (state.activeHourFilter === hour) {
      col.classList.add("active-hour");
    }
    col.title = `${hh}:00 — Total: ${sum} (Wellhub: ${b.wellhub}, TotalPass: ${b.totalpass})`;

    col.innerHTML = `
      <span class="hour-count">${sum > 0 ? sum : ""}</span>
      <div class="hour-stack">
        <div class="seg-wellhub" style="height:${whHeight}px"></div>
        <div class="seg-totalpass" style="height:${tpHeight}px"></div>
      </div>
      <span class="hour-label">${hh}h</span>
    `;

    col.addEventListener("click", () => {
      if (state.activeHourFilter === hour) {
        state.activeHourFilter = null;
        el.filterHoraInicio.value = "";
        el.filterHoraFim.value = "";
      } else {
        state.activeHourFilter = hour;
        el.filterHoraInicio.value = `${hh}:00`;
        el.filterHoraFim.value = `${hh}:59`;
      }
      clearActiveChips("[data-hour-preset]");
      applyFilters();
    });

    el.hourlyChart.appendChild(col);
  });
}

function renderTable() {
  const list = state.filteredRecords;
  if (list.length === 0) {
    el.checkinTableBody.innerHTML = "";
    el.emptyState.classList.remove("hidden");
    return;
  }

  el.emptyState.classList.add("hidden");
  el.checkinTableBody.innerHTML = list
    .map((rec, idx) => {
      const { date, timeHHMM } = parseRecordDateTime(rec);
      const exactTime = (rec.data_hora_validacao || "").split(" ")[1] || timeHHMM;
      const platClass = rec.plataforma === "Wellhub" ? "badge-wellhub" : "badge-totalpass";
      const statusClass =
        rec.status === "VALIDADO"
          ? "badge-validado"
          : rec.status === "ERRO"
            ? "badge-erro"
            : "badge-pendente";

      return `
        <tr data-row-index="${idx}">
          <td>${escapeHtml(date)}</td>
          <td><strong>${escapeHtml(exactTime)}</strong></td>
          <td><span class="badge ${platClass}">${escapeHtml(rec.plataforma)}</span></td>
          <td><strong>${escapeHtml(rec.nome_aluno)}</strong></td>
          <td>${escapeHtml(rec.usuario_id)}</td>
          <td>${escapeHtml(rec.modalidade)}</td>
          <td><code>${escapeHtml(rec.checkin_id)}</code></td>
          <td><span class="badge ${statusClass}">${escapeHtml(rec.status)}</span></td>
          <td>${escapeHtml(rec.detalhe)}</td>
        </tr>
      `;
    })
    .join("");

  el.checkinTableBody.querySelectorAll("tr").forEach((tr) => {
    tr.addEventListener("click", () => {
      const idx = Number(tr.getAttribute("data-row-index"));
      openDrawer(state.filteredRecords[idx]);
    });
  });
}

function openDrawer(record) {
  if (!record) return;
  state.selectedRecord = record;
  el.drawerContent.innerHTML = `
    <div class="detail-row"><span>Aluno</span><strong>${escapeHtml(record.nome_aluno)}</strong></div>
    <div class="detail-row"><span>Plataforma</span><strong>${escapeHtml(record.plataforma)}</strong></div>
    <div class="detail-row"><span>Status Atual</span><strong>${escapeHtml(record.status)}</strong></div>
    <div class="detail-row"><span>ID do Check-in</span><strong>${escapeHtml(record.checkin_id)}</strong></div>
    <div class="detail-row"><span>ID / Token do Usuário</span><strong>${escapeHtml(record.usuario_id)}</strong></div>
    <div class="detail-row"><span>Modalidade</span><strong>${escapeHtml(record.modalidade)}</strong></div>
    <div class="detail-row"><span>Data/Hora do Pedido</span><strong>${escapeHtml(record.data_hora_checkin)}</strong></div>
    <div class="detail-row"><span>Data/Hora da Validação</span><strong>${escapeHtml(record.data_hora_validacao)}</strong></div>
    <div class="detail-row"><span>Retorno da API</span><strong>${escapeHtml(record.detalhe)}</strong></div>
    <div class="detail-row"><span>Endpoint de Confirmação</span><strong>${escapeHtml(record.endpoint_confirmacao || "-")}</strong></div>
  `;
  el.detailDrawer.classList.remove("hidden");
}

function closeDrawer() {
  el.detailDrawer.classList.add("hidden");
  state.selectedRecord = null;
}

function clearActiveChips(selector) {
  document.querySelectorAll(selector).forEach((btn) => btn.classList.remove("active"));
}

function setupEventListeners() {
  const showScreen = (screenName) => {
    document.querySelectorAll("[data-screen-panel]").forEach((panel) => {
      panel.classList.toggle("hidden", panel.dataset.screenPanel !== screenName);
      panel.classList.toggle("active", panel.dataset.screenPanel === screenName);
    });
    document.querySelectorAll("[data-screen]").forEach((button) => {
      button.classList.toggle("active", button.dataset.screen === screenName);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  document.querySelectorAll("[data-screen]").forEach((button) => {
    button.addEventListener("click", () => showScreen(button.dataset.screen));
  });

  document.querySelectorAll("[data-screen-link]").forEach((button) => {
    button.addEventListener("click", () => showScreen(button.dataset.screenLink));
  });

  el.toggleAutoValidar.addEventListener("change", async () => {
    const res = await window.checkinAPI.updateConfig({
      autoValidar: el.toggleAutoValidar.checked,
    });
    state.config = res.config;
    showToast(
      state.config.autoValidar
        ? "Validação automática ativada"
        : "Validação automática pausada"
    );
  });

  el.btnSimWellhub.addEventListener("click", async () => {
    await window.checkinAPI.simulateCheckin("Wellhub");
  });

  el.btnSimTotalPass.addEventListener("click", async () => {
    await window.checkinAPI.simulateCheckin("TotalPass");
  });

  // Filtros reativos
  [
    el.filterPessoa,
    el.filterDataInicio,
    el.filterDataFim,
    el.filterHoraInicio,
    el.filterHoraFim,
    el.filterPlataforma,
    el.filterStatus,
    el.filterModalidade,
  ].forEach((input) => {
    input.addEventListener("input", () => {
      if (input === el.filterDataInicio || input === el.filterDataFim) {
        clearActiveChips("[data-day-preset]");
      }
      if (input === el.filterHoraInicio || input === el.filterHoraFim) {
        state.activeHourFilter = null;
        clearActiveChips("[data-hour-preset]");
      }
      applyFilters();
    });
  });

  // Presets de Dia
  document.querySelectorAll("[data-day-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      clearActiveChips("[data-day-preset]");
      btn.classList.add("active");
      const preset = btn.getAttribute("data-day-preset");

      if (preset === "all") {
        el.filterDataInicio.value = "";
        el.filterDataFim.value = "";
      } else if (preset === "today") {
        const hoje = todayIsoDate(0);
        el.filterDataInicio.value = hoje;
        el.filterDataFim.value = hoje;
      } else if (preset === "yesterday") {
        const ontem = todayIsoDate(-1);
        el.filterDataInicio.value = ontem;
        el.filterDataFim.value = ontem;
      } else if (preset === "7days") {
        el.filterDataInicio.value = todayIsoDate(-6);
        el.filterDataFim.value = todayIsoDate(0);
      } else if (preset === "month") {
        const hoje = todayIsoDate(0);
        el.filterDataInicio.value = `${hoje.slice(0, 8)}01`;
        el.filterDataFim.value = hoje;
      }
      applyFilters();
    });
  });

  // Presets de Turno / Hora
  document.querySelectorAll("[data-hour-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      clearActiveChips("[data-hour-preset]");
      btn.classList.add("active");
      state.activeHourFilter = null;
      const preset = btn.getAttribute("data-hour-preset");

      if (preset === "all") {
        el.filterHoraInicio.value = "";
        el.filterHoraFim.value = "";
      } else if (preset === "morning") {
        el.filterHoraInicio.value = "06:00";
        el.filterHoraFim.value = "11:59";
      } else if (preset === "afternoon") {
        el.filterHoraInicio.value = "12:00";
        el.filterHoraFim.value = "17:59";
      } else if (preset === "night") {
        el.filterHoraInicio.value = "18:00";
        el.filterHoraFim.value = "23:59";
      }
      applyFilters();
    });
  });

  el.btnLimparFiltros.addEventListener("click", () => {
    el.filterPessoa.value = "";
    el.filterDataInicio.value = "";
    el.filterDataFim.value = "";
    el.filterHoraInicio.value = "";
    el.filterHoraFim.value = "";
    el.filterPlataforma.value = "ALL";
    el.filterStatus.value = "ALL";
    el.filterModalidade.value = "ALL";
    state.activeHourFilter = null;

    clearActiveChips("[data-day-preset]");
    document.querySelector('[data-day-preset="all"]')?.classList.add("active");
    clearActiveChips("[data-hour-preset]");
    document.querySelector('[data-hour-preset="all"]')?.classList.add("active");

    applyFilters();
  });

  el.btnAbrirCsv.addEventListener("click", async () => {
    await window.checkinAPI.openCsvFile();
  });

  el.btnExportarFiltrado.addEventListener("click", async () => {
    const res = await window.checkinAPI.exportFilteredCsv(state.filteredRecords);
    if (!res.canceled) {
      showToast(`CSV filtrado exportado com sucesso (${state.filteredRecords.length} linhas)`);
    }
  });

  // Drawer
  el.btnCloseDrawer.addEventListener("click", closeDrawer);
  el.btnCloseDrawerBottom.addEventListener("click", closeDrawer);
  el.drawerBackdrop.addEventListener("click", closeDrawer);

  el.btnRevalidate.addEventListener("click", async () => {
    if (!state.selectedRecord) return;
    const { plataforma, checkin_id } = state.selectedRecord;
    const res = await window.checkinAPI.revalidateRecord(plataforma, checkin_id);
    if (res.record) {
      const idx = state.records.findIndex(
        (r) => r.plataforma === plataforma && r.checkin_id === checkin_id
      );
      if (idx >= 0) state.records[idx] = res.record;
      applyFilters();
      openDrawer(res.record);
      showToast(
        res.ok ? "Check-in revalidado com sucesso!" : "Falha ao revalidar check-in",
        plataforma.toLowerCase()
      );
    }
  });

  const populateSettings = () => {
    const cfg = state.config;
    el.cfgModoSimulacao.checked = Boolean(cfg.modoSimulacao);
    el.cfgPorta.value = String(cfg.portaServidor || 8080);
    el.cfgArquivoCsv.value = cfg.arquivoCsv || "checkins_validados.csv";

    el.cfgTelegramAtivo.checked = Boolean(cfg.telegramAtivo);
    el.cfgTelegramToken.value = cfg.telegramBotToken || "";
    el.cfgTelegramChatId.value = cfg.telegramChatId || "";
    el.cfgTelegramSimulacao.checked = cfg.telegramNotificarSimulacao !== false;

    el.cfgWellhubToken.value = cfg.wellhubToken || "";
    el.cfgWellhubGymId.value = cfg.wellhubGymId || "";
    el.cfgWellhubSecret.value = cfg.wellhubWebhookSecret || "";
    el.cfgTotalPassPartner.value = cfg.totalpassPartnerKey || "";
    el.cfgTotalPassPlace.value = cfg.totalpassPlaceKey || "";
  };

  document.querySelector('[data-screen="settings"]').addEventListener("click", populateSettings);

  el.btnTestTelegram.addEventListener("click", async () => {
    const botToken = el.cfgTelegramToken.value.trim();
    const chatId = el.cfgTelegramChatId.value.trim();
    if (!botToken || !chatId) {
      showToast("Preencha o Bot Token e o Chat ID antes de testar.", "telegram");
      return;
    }

    el.btnTestTelegram.disabled = true;
    const textoOriginal = el.btnTestTelegram.textContent;
    el.btnTestTelegram.textContent = "Enviando...";

    try {
      const res = await window.checkinAPI.testTelegram({ botToken, chatId });
      showToast(
        res.ok ? "✅ Mensagem de teste enviada no Telegram!" : `❌ ${res.detalhe}`,
        "telegram"
      );
    } finally {
      el.btnTestTelegram.disabled = false;
      el.btnTestTelegram.textContent = textoOriginal;
    }
  });

  const closeSettings = () => {
    document.querySelector('[data-screen="overview"]').click();
  };
  el.btnCloseSettings.addEventListener("click", closeSettings);
  el.btnCancelSettings.addEventListener("click", closeSettings);

  el.settingsForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await window.checkinAPI.updateConfig({
      modoSimulacao: el.cfgModoSimulacao.checked,
      portaServidor: Number.parseInt(el.cfgPorta.value, 10) || 8080,
      arquivoCsv: el.cfgArquivoCsv.value.trim() || "checkins_validados.csv",
      telegramAtivo: el.cfgTelegramAtivo.checked,
      telegramBotToken: el.cfgTelegramToken.value.trim(),
      telegramChatId: el.cfgTelegramChatId.value.trim(),
      telegramNotificarSimulacao: el.cfgTelegramSimulacao.checked,
      wellhubToken: el.cfgWellhubToken.value.trim(),
      wellhubGymId: el.cfgWellhubGymId.value.trim(),
      wellhubWebhookSecret: el.cfgWellhubSecret.value.trim(),
      totalpassPartnerKey: el.cfgTotalPassPartner.value.trim(),
      totalpassPlaceKey: el.cfgTotalPassPlace.value.trim(),
    });
    state.config = res.config;
    state.csvPath = res.csvPath;
    syncHeaderConfig();
    closeSettings();
    showToast("Configurações salvas com sucesso!");
  });
}

async function init() {
  const initial = await window.checkinAPI.getInitialState();
  state.config = initial.config;
  state.csvPath = initial.csvPath;
  state.records = initial.records || [];

  el.serverDot.classList.add(initial.serverStatus.online ? "online" : "offline");
  el.serverStatusText.textContent = initial.serverStatus.text;
  el.homeServerStatus.textContent = initial.serverStatus.online ? "Online" : "Offline";

  syncHeaderConfig();
  refreshModalidadesOptions();
  setupEventListeners();
  applyFilters();

  window.checkinAPI.onNewCheckin((record) => {
    state.records.unshift(record);
    refreshModalidadesOptions();
    applyFilters();
    showToast(
      `${record.plataforma}: ${record.nome_aluno} (${record.status})`,
      record.plataforma.toLowerCase()
    );
  });
}

init();
