# Validador Automático de Check-in — Electron + Node.js (com Bot do Telegram)

Aplicação desktop moderna desenvolvida com **Electron** e **Node.js (ES2024+ ESM)** para receber webhooks em tempo real do **Wellhub** e da **TotalPass**, confirmar os check-ins automaticamente via API oficial, armazenar todo o histórico em CSV (`checkins_validados.csv`) e enviar **notificações instantâneas no celular via Bot do Telegram** sempre que um check-in for validado com sucesso.

## Novidades desta Versão
- **Notificações no Celular (Bot do Telegram):** Sempre que um check-in for concluído com sucesso (`VALIDADO`), o aplicativo dispara automaticamente uma mensagem formatada para o Telegram da dona da academia (ou grupo da recepção) com nome do aluno, plataforma, modalidade, horário e ID do check-in.
- **Configuração Visual + Botão de Teste:** Ative/desative o bot, informe o `Bot Token` e o `Chat ID` e clique em **Testar Notificação** diretamente na tela de configurações.

## Como Configurar o Bot do Telegram (Passo a Passo)
1. Abra o Telegram no celular ou computador e procure por **`@BotFather`**.
2. Envie o comando `/newbot`, escolha um nome (ex.: `Check-in Academia`) e um usuário terminado em `bot` (ex.: `checkin_academia_bot`).
3. Copie o **Token** gerado (ex.: `7123456789:AAH...`).
4. Abra uma conversa com o bot que você acabou de criar e clique em **Começar** (`/start`).
5. Procure por **`@userinfobot`** no Telegram, envie `/start` e copie o número exibido em **`Id`**.
6. No aplicativo **Validador Automático de Check-in**, clique em **⚙ Configurar APIs & Bot**, marque **Ativar notificações no Telegram**, cole o **Token** e o **Chat ID**, clique em **📨 Testar Notificação** e depois em **Salvar Configurações**.

## Como Executar em Desenvolvimento
```bash
npm install
npm start
```

## Como Gerar o Executável Autocontido (`.exe` / `.AppImage` / `.dmg`)
- **Windows (`.exe` portátil autocontido):** Dê duplo clique em `build-windows-exe.bat` ou rode `npm run build:win`. O executável será criado em `dist/Validador Check-in Wellhub e TotalPass.exe`.
- **Linux / macOS:** Execute `./build-linux-mac.sh` ou `npm run build:linux` / `npm run build:mac`.
