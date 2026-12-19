interface RendererAppConfig {
  cloudflareWorkerUrl: string;
  cloudflareWorkerToken: string;
  totalpassWebhookPathSecret: string;
  autoValidar: boolean;
  modoSimulacao: boolean;
  arquivoCsv: string;
  wellhubUrlValidacao: string;
  wellhubToken: string;
  wellhubGymId: string;
  totalpassPartnerKey: string;
  totalpassPlaceKey: string;
  telegramAtivo: boolean;
  telegramBotToken: string;
  telegramChatId: string;
  telegramNotificarSimulacao: boolean;
}

interface RendererCheckinRecord {
  data_hora_checkin: string;
  data_hora_validacao: string;
  plataforma: "Wellhub" | "TotalPass";
  checkin_id: string;
  nome_aluno: string;
  usuario_id: string;
  modalidade: string;
  status: "VALIDADO" | "ERRO" | "PENDENTE";
  detalhe: string;
  endpoint_confirmacao?: string;
}

interface Window {
  checkinAPI: {
    getInitialState(): Promise<{
      config: RendererAppConfig;
      csvPath: string;
      workerStatus: { online: boolean; text: string };
      records: RendererCheckinRecord[];
    }>;
    updateConfig(
      partial: Partial<RendererAppConfig>
    ): Promise<{ config: RendererAppConfig; csvPath: string }>;
    simulateCheckin(platform: string): Promise<unknown>;
    revalidateRecord(
      platform: string,
      checkinId: string
    ): Promise<{
      ok: boolean;
      record: RendererCheckinRecord | null;
      message?: string;
    }>;
    testTelegram(payload: {
      botToken: string;
      chatId: string;
    }): Promise<{ ok: boolean; detalhe: string }>;
    openCsvFile(): Promise<string>;
    exportFilteredCsv(
      records: RendererCheckinRecord[]
    ): Promise<{ canceled: boolean; filePath?: string }>;
    onWorkerStatus(
      callback: (status: { online: boolean; text: string }) => void
    ): () => void;
    onNewCheckin(callback: (record: RendererCheckinRecord) => void): () => void;
  };
}
