/**
 * Clientes REST oficiais usando fetch() nativo do Node.js 20+ / Electron.
 */

/**
 * Confirma check-in na Access Control API do Wellhub.
 * @param {string} checkinId
 * @param {import("./configStore.js").AppConfig} cfg
 * @returns {Promise<{ ok: boolean, detalhe: string }>}
 */
export async function validarWellhub(checkinId, cfg) {
  if (cfg.modoSimulacao) {
    return { ok: true, detalhe: "Confirmado em modo simulação" };
  }

  if (!cfg.wellhubToken || !cfg.wellhubGymId) {
    return { ok: false, detalhe: "Bearer Token ou X-Gym-Id do Wellhub não configurado" };
  }

  try {
    const response = await fetch(cfg.wellhubUrlValidacao, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.wellhubToken}`,
        "X-Gym-Id": cfg.wellhubGymId,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ gympass_id: checkinId }),
      signal: AbortSignal.timeout(10_000),
    });

    if (response.ok) {
      return { ok: true, detalhe: `Confirmado na API Wellhub (HTTP ${response.status})` };
    }

    const erroTexto = (await response.text()).slice(0, 140);
    return { ok: false, detalhe: `Erro Wellhub HTTP ${response.status}: ${erroTexto}` };
  } catch (err) {
    return { ok: false, detalhe: `Falha de rede Wellhub: ${err.message}` };
  }
}

/**
 * Confirma check-in na API da TotalPass disparando POST para a URL recebida no webhook.
 * @param {string} endpointUrl
 * @param {import("./configStore.js").AppConfig} cfg
 * @returns {Promise<{ ok: boolean, detalhe: string }>}
 */
export async function validarTotalPass(endpointUrl, cfg) {
  if (cfg.modoSimulacao) {
    return { ok: true, detalhe: "Confirmado em modo simulação" };
  }

  if (!endpointUrl) {
    return { ok: false, detalhe: "Webhook da TotalPass não informou o campo 'endpoint'" };
  }

  let endpoint;
  try {
    endpoint = new URL(endpointUrl);
  } catch {
    return { ok: false, detalhe: "URL de confirmação TotalPass inválida" };
  }
  if (
    endpoint.protocol !== "https:" ||
    endpoint.hostname !== "api.totalpass.com" ||
    endpoint.username ||
    endpoint.password ||
    (endpoint.port && endpoint.port !== "443") ||
    !endpoint.pathname.startsWith("/webhook_confirmations/")
  ) {
    return { ok: false, detalhe: "URL de confirmação TotalPass não permitida" };
  }

  if (!cfg.totalpassPartnerKey || !cfg.totalpassPlaceKey) {
    return { ok: false, detalhe: "Chaves partner-api-key ou place-api-key não configuradas" };
  }

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      headers: {
        "partner-api-key": cfg.totalpassPartnerKey,
        "place-api-key": cfg.totalpassPlaceKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(10_000),
    });

    if (response.ok) {
      return { ok: true, detalhe: `Confirmado na API TotalPass (HTTP ${response.status})` };
    }

    const erroTexto = (await response.text()).slice(0, 140);
    return { ok: false, detalhe: `Erro TotalPass HTTP ${response.status}: ${erroTexto}` };
  } catch (err) {
    return { ok: false, detalhe: `Falha de rede TotalPass: ${err.message}` };
  }
}
