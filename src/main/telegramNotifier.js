/**
 * Cliente nativo para envio de notificações via Telegram Bot API (fetch nativo).
 * Não requer bibliotecas externas.
 */

/**
 * Escapa caracteres especiais para parse_mode HTML do Telegram.
 * @param {unknown} value
 * @returns {string}
 */
function escapeTelegramHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Dispara uma requisição sendMessage para a Bot API oficial do Telegram.
 * @param {string} botToken
 * @param {string} chatId
 * @param {string} htmlText
 * @returns {Promise<{ ok: boolean, detalhe: string }>}
 */
async function sendTelegramMessage(botToken, chatId, htmlText) {
  const token = String(botToken || "").trim();
  const targetChat = String(chatId || "").trim();

  if (!token || !targetChat) {
    return { ok: false, detalhe: "Bot Token ou Chat ID do Telegram não configurado" };
  }

  const url = `https://api.telegram.org/bot${token}/sendMessage`;

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        chat_id: targetChat,
        text: htmlText,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(8_000),
    });

    const data = await response.json().catch(() => ({}));

    if (response.ok && data.ok) {
      return { ok: true, detalhe: "Notificação enviada no Telegram" };
    }

    const desc = data.description || `HTTP ${response.status}`;
    return { ok: false, detalhe: `Erro Telegram: ${desc}` };
  } catch (err) {
    return { ok: false, detalhe: `Falha de rede Telegram: ${err.message}` };
  }
}

/**
 * Envia alerta de check-in validado com sucesso para o Telegram configurado.
 * @param {import("./csvStorage.js").CheckinRecord} record
 * @param {import("./configStore.js").AppConfig} cfg
 * @returns {Promise<{ ok: boolean, detalhe: string }>}
 */
export async function enviarNotificacaoCheckinTelegram(record, cfg) {
  if (!cfg.telegramAtivo) {
    return { ok: false, detalhe: "Notificações no Telegram desativadas" };
  }

  if (record.status !== "VALIDADO") {
    return { ok: false, detalhe: "Apenas check-ins com status VALIDADO geram notificação" };
  }

  if (cfg.modoSimulacao && !cfg.telegramNotificarSimulacao) {
    return { ok: false, detalhe: "Notificação em modo simulação desativada" };
  }

  const badgeSimulacao = cfg.modoSimulacao ? "\n🧪 <i>(Ambiente de Simulação)</i>" : "";

  const mensagem = [
    "✅ <b>Novo Check-in Validado!</b>",
    "",
    `👤 <b>Aluno:</b> ${escapeTelegramHtml(record.nome_aluno)}`,
    `🏋️ <b>Plataforma:</b> ${escapeTelegramHtml(record.plataforma)}`,
    `🎯 <b>Modalidade:</b> ${escapeTelegramHtml(record.modalidade)}`,
    `🕒 <b>Horário:</b> ${escapeTelegramHtml(record.data_hora_validacao)}`,
    `🆔 <b>ID Check-in:</b> <code>${escapeTelegramHtml(record.checkin_id)}</code>`,
    badgeSimulacao,
  ]
    .filter(Boolean)
    .join("\n");

  return sendTelegramMessage(cfg.telegramBotToken, cfg.telegramChatId, mensagem);
}

/**
 * Envia uma mensagem de teste imediata para validar Token e Chat ID.
 * @param {string} botToken
 * @param {string} chatId
 * @returns {Promise<{ ok: boolean, detalhe: string }>}
 */
export async function enviarTesteTelegram(botToken, chatId) {
  const mensagem = [
    "🔔 <b>Teste de Conexão — Validador de Check-in</b>",
    "",
    "✅ Seu bot do Telegram está conectado com sucesso!",
    "Você receberá uma notificação instantânea aqui toda vez que um check-in do <b>Wellhub</b> ou <b>TotalPass</b> for concluído com sucesso.",
  ].join("\n");

  return sendTelegramMessage(botToken, chatId, mensagem);
}
