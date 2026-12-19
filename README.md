# Validador Automático de Check-in

Aplicação desktop em Electron e Node.js para processar check-ins Wellhub e TotalPass, validar eventos nas APIs dos parceiros, registrar o histórico em CSV e enviar notificações pelo Telegram.

## Arquitetura

1. Wellhub e TotalPass enviam seus webhooks para o Cloudflare Worker.
2. O Worker autentica os eventos e os guarda em uma fila persistente usando Durable Objects.
3. O aplicativo consulta a fila a cada 5 segundos, processa os eventos e confirma cada um depois de gravá-lo localmente.
4. Se o aplicativo estiver fechado ou perder conexão, os eventos não confirmados permanecem na fila para nova entrega.

O aplicativo não precisa receber conexões externas nem abrir uma porta no computador. Ele precisa apenas de acesso HTTPS de saída ao Worker e às APIs configuradas.

## Versões da interface

O aplicativo possui duas versões dentro da mesma execução e do mesmo código:

- **Produção:** interface compacta para o uso diário na recepção.
- **Configuração:** inclui o resumo e a visão completa de check-ins, além de todos os controles de tokens, APIs, Worker, simulação e Telegram.

A troca ocorre pelo seletor **Produção / Configuração** no topo da janela. Em ambas as versões, a navegação principal fica na lateral esquerda. Na Produção aparecem Resumo e Visão completa; na Configuração aparece também Configuração.

## Executar o aplicativo

Requer Node.js 20 ou superior.

```powershell
npm ci
npm start
```

Configure a URL base e o token do Worker em **Configurações**. Configure também as credenciais Wellhub/TotalPass e, opcionalmente, o Telegram. Consulte o guia completo de publicação e configuração em [docs/cloudflare-worker.md](./docs/cloudflare-worker.md).

Para o procedimento completo de instalação, geração de tokens, cadastro no Cloudflare e configuração nos portais dos parceiros, consulte [docs/configuracao-completa.md](./docs/configuracao-completa.md).

## Desenvolver e publicar o Worker

```powershell
npm run worker:dev
npm run worker:deploy
```

O Worker está em `worker/index.js` e sua configuração, incluindo o Durable Object, está em `wrangler.toml`. Os segredos da implantação devem ser cadastrados com `npx wrangler secret put`; nunca os versione.

## Gerar os aplicativos

- Windows: `npm run build:win` ou `build-windows-exe.bat`
- Linux: `npm run build:linux` ou `build-linux-mac.sh`
- macOS: `npm run build:mac` ou `build-linux-mac.sh`

Os artefatos são gerados em `dist/`.
