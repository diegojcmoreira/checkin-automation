# Configuração completa — aplicativo, Cloudflare e parceiros

Este documento descreve como configurar o Validador Automático de Check-in de ponta a ponta.

> **Importante:** os nomes de telas, menus e opções dos portais de parceiros podem mudar. Sempre use a documentação ou o suporte fornecido ao seu cadastro. Não invente credenciais ou rotinas não confirmadas pelo portal. Os procedimentos abaixo distinguem claramente credenciais geradas por você, credenciais fornecidas pelos parceiros e valores que precisam ser confirmados na conta oficial de integração.

## 1. Visão geral

O fluxo atual é:

```text
Portal/plataforma dos parceiros
  -> webhook público
  -> Cloudflare Worker
  -> fila persistente Durable Object
  -> polling HTTPS do aplicativo Electron
  -> validação na API do parceiro
  -> gravação no CSV
  -> confirmação da fila
```

O aplicativo não recebe webhooks diretamente. Ele inicia chamadas HTTPS ao Worker a cada 5 segundos. Para o Worker operar, são necessários:

| Valor | Quem gera/fornece | Onde é usado |
| --- | --- | --- |
| `APP_API_TOKEN` | Você | Secret do Worker e campo “Token de acesso” no aplicativo |
| `TOTALPASS_WEBHOOK_PATH_SECRET` | Você | Secret do Worker, campo do aplicativo e segmento da URL do webhook TotalPass |
| `WELLHUB_WEBHOOK_SECRET` | O portal/documentação oficial Wellhub, se fornecer assinatura de webhook | Secret do Worker |
| Bearer Token e Gym ID Wellhub | Wellhub/pessoa responsável pela integração | Campos da tela do aplicativo |
| Partner API Key e Place API Key TotalPass | TotalPass/pessoa responsável pela integração | Campos da tela do aplicativo |
| Bot Token e Chat ID Telegram | Telegram | Campos da tela do aplicativo |

## 2. Pré-requisitos

### No computador

- Windows 10/11 para o fluxo documentado;
- Node.js 20 ou superior;
- npm;
- acesso ao terminal na pasta do projeto;
- conta Cloudflare com acesso a Workers e Durable Objects;
- conta ativa nos portais Wellhub e/ou TotalPass;
- credenciais oficiais de integração fornecidas pelos parceiros.

Na pasta do projeto:

```powershell
npm ci
```

### Na Cloudflare

- conta Cloudflare;
- acesso à conta de billing/plano com Workers/Durable Objects habilitados;
- autorização para criar ou alterar Workers;
- acesso ao terminal com Wrangler.

## 3. Instalar e autenticar o Wrangler

Na pasta do projeto:

```powershell
npx wrangler login
npx wrangler whoami
```

O primeiro comando abre o navegador para autorização. Confirme no terminal que o usuário e a conta exibidos são os corretos.

## 4. Configurar o projeto Worker

Revise [wrangler.toml](../wrangler.toml). O projeto usa um binding chamado `CHECKIN_QUEUE` e um Durable Object SQLite chamado `CheckinQueue`.

Não remova esses elementos:

- `durable_objects.bindings`;
- `name = "CHECKIN_QUEUE"`;
- `class_name = "CheckinQueue"`;
- a migração do Durable Object;
- `main = "worker/index.js"`.

O nome do Worker pode ser alterado no campo `name`, por exemplo:

```toml
name = "checkin-automacao-lume"
```

Use um nome exclusivo e permitido pela Cloudflare.

Valide o bundle sem publicar:

```powershell
npx wrangler deploy --dry-run
```

## 5. Criar o subdomínio workers.dev

Ao executar Wrangler pela primeira vez, a Cloudflare pode solicitar:

```text
What would you like your workers.dev subdomain to be?
```

Exemplo:

```text
lume-checkin-academia
```

Regras:

- letras minúsculas;
- números e hífens são normalmente aceitos;
- não use espaços;
- não use dados pessoais ou informações confidenciais;
- confirme a disponibilidade no Wrangler.

URL resultante exemplo:

```text
https://lume-checkin-academia.workers.dev
```

Esse subdomínio pertence à conta Cloudflare e pode ser diferente do nome definido em `wrangler.toml`.

## 6. Publicar o Worker

Na pasta do projeto:

```powershell
npm run worker:deploy
```

Ou:

```powershell
npx wrangler deploy
```

Guarde a URL final exibida pelo Wrangler. Não inclui `/` no final ao configurar o aplicativo.

Exemplo:

```text
https://checkin-automacao-lume.SEU-SUBDOMINIO.workers.dev
```

## 7. Gerar valores criados por você

### 7.1 APP_API_TOKEN

Gere um token aleatório forte no Windows:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Guarde o resultado imediatamente em um gerenciador de senhas ou cofre protegido da organização.

Esse token:

- não precisa ser fornecido pela Cloudflare;
- é criado por você;
- precisa ter pelo menos 32 caracteres;
- será cadastrado no Worker como Secret;
- deve ser digitado também no aplicativo;
- não deve ser enviado ao Git, tickets ou capturas.

### 7.2 TOTALPASS_WEBHOOK_PATH_SECRET

Gere outro valor aleatório forte, diferente do anterior:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Esse valor é específico deste projeto. Ele não é conhecido como segredo oficial público da TotalPass e não substitui chaves fornecidas pelo parceiro.

Use-o para:

- Secret do Worker;
- campo do aplicativo;
- segmento da URL de webhook que será cadastrada no TotalPass.

Não confunda com `Partner API Key` ou `Place API Key`.

### 7.3 WELLHUB_WEBHOOK_SECRET

Não gere este valor por conta própria se o portal/documentação oficial não indicar que você deve fazê-lo.

Para este projeto, o Worker espera um segredo usado para verificar uma assinatura. Antes de configurar:

1. confirme na documentação privada ou com o suporte Wellhub se o webhook oferece assinatura;
2. confirme o nome do header;
3. confirme o algoritmo;
4. confirme a mensagem/corpo usado no cálculo;
5. obtenha ou defina o segredo pelo processo oficial.

O projeto atual espera:

- header `x-gympass-signature`;
- cálculo compatível com HMAC-SHA1 do corpo bruto;
- Secret chamado `WELLHUB_WEBHOOK_SECRET`.

Essa implementação não deve ser considerada confirmada apenas por fontes públicas. Não use um Bearer Token ou Gym ID como substituto deste segredo sem orientação oficial.

## 8. Cadastrar os Secrets no Cloudflare

Cadastre os três nomes pelo Wrangler:

```powershell
npx wrangler secret put APP_API_TOKEN
npx wrangler secret put TOTALPASS_WEBHOOK_PATH_SECRET
npx wrangler secret put WELLHUB_WEBHOOK_SECRET
```

Cada comando solicita o valor sem incluí-lo no histórico de comando. Repita os valores exatamente.

Se o Wellhub não fornecer um mecanismo oficial de assinatura para seu cadastro, não coloque um valor fictício e não espere que o webhook Wellhub do projeto atual funcione; confirme a integração antes de ativar essa validação.

Alternativa no painel:

1. abra **Workers & Pages**;
2. selecione o Worker;
3. abra **Settings**;
4. procure **Variables and Secrets**;
5. adicione os três nomes como Secrets criptografados;
6. publique/redeploy o Worker se solicitado.

O Wrangler pode ocultar os valores. Não tente usar `secret list` para recuperá-los; ele normalmente mostra apenas nomes.

## 9. Configurar o aplicativo

Abra o executável ou execute em desenvolvimento:

```powershell
npm start
```

Vá em **Configurações**.

### 9.1 Worker

Preencha:

- **URL base do Worker:** URL `workers.dev` ou domínio próprio, sem barra no final;
- **Token de acesso do aplicativo:** o mesmo valor usado em `APP_API_TOKEN`;
- **Segredo do endpoint webhook TotalPass:** o mesmo valor usado em `TOTALPASS_WEBHOOK_PATH_SECRET`.

O app calcula e mostra os endpoints dos parceiros. Salve a configuração.

### 9.2 Arquivo CSV

Configure o nome do arquivo:

```text
checkins_validados.csv
```

O app salva o arquivo no diretório de dados definido pelo executável/aplicação.

### 9.3 Modo Simulação e Auto-Validar

- **Modo Simulação:** aprova localmente, sem chamar as APIs reais.
- **Auto-Validar:** controla se o app chama APIs ao processar eventos.

Para o primeiro teste integrado:

1. mantenha Modo Simulação ativo;
2. mantenha Auto-Validar conforme o teste;
3. use os botões de simulação;
4. confirme a gravação no CSV;
5. só desative a simulação após obter credenciais oficiais e testar em ambiente autorizado.

## 10. Configurar credenciais Wellhub no aplicativo

### Onde obter

Use o portal oficial de parceiros ou a documentação privada fornecida ao cadastro. Portal indicado pelo projeto:

- [Partner Portal Gympass/Wellhub](https://partners.gympass.com/)

Procure a área de integração/API, documentação técnica ou contato de integração. Não use o portal de consumidores.

### Credenciais esperadas pelo aplicativo

- **Bearer Token:** credencial de acesso fornecida pela integração;
- **Gym ID:** valor associado à academia/estabelecimento para o header `X-Gym-Id`.

Insira ambos em **Configurações > Credenciais Wellhub**.

Não gere um Bearer Token no Windows ou no Cloudflare a menos que o procedimento oficial fornecido pelo parceiro indique como fazê-lo. Não confunda o Bearer com `WELLHUB_WEBHOOK_SECRET`.

### Cadastre o webhook no portal Wellhub

1. Entre no portal oficial de parceiros.
2. Procure integração, webhook, notificações, callbacks ou eventos de check-in.
3. Cadastre somente o evento autorizado pela sua conta.
4. Informe:

   ```text
   <URL-base-do-Worker>/webhook/wellhub
   ```

5. Se o portal oferecer segredo de assinatura, use o mesmo valor em `WELLHUB_WEBHOOK_SECRET` no Cloudflare.
6. Salve/teste no portal.

O app atual não precisa cadastrar o Secret na tela do app, apenas o Worker precisa dele.

Se o portal não fornecer webhook ou assinatura como descrito neste projeto:

- não ative a validação HMAC como se ela estivesse oficialmente confirmada;
- peça ao suporte técnico a documentação atual;
- confirme a rota, header, algoritmo e segredo;
- peça a orientação de integração atualizada.

## 11. Configurar credenciais TotalPass no aplicativo

### Onde obter

Use o [Portal de Academias e Parceiros](https://booking.totalpass.com/br/login) ou o canal oficial de integração da TotalPass.

Solicite ao responsável técnico da integração:

- Partner API Key;
- Place API Key;
- endpoint/documentação de confirmação;
- formato oficial do webhook;
- regras de assinatura/autenticação, se houver;
- domínio oficial permitido;
- processo de homologação e produção.

O Portal/TotalPass deve fornecer os valores. Não gere `Partner API Key` ou `Place API Key` no Windows por conta própria.

### Inserir no aplicativo

Em **Configurações > Credenciais TotalPass**, preencha:

- **Partner API Key:** valor fornecido pela TotalPass;
- **Place API Key:** valor fornecido pela TotalPass.

Não confunda:

- `Partner API Key` e `Place API Key` = credenciais oficiais da API;
- `TOTALPASS_WEBHOOK_PATH_SECRET` = segredo criado neste projeto para proteger o caminho no Worker.

### Cadastrar o webhook no portal TotalPass

1. Entre no portal oficial de parceiros.
2. Procure integração, webhook, URL de callback ou notificações de check-in.
3. Se o portal permitir informar uma URL personalizada, cadastre exatamente a URL mostrada no aplicativo:

   ```text
   <URL-base-do-Worker>/webhook/totalpass/<TOTALPASS_WEBHOOK_PATH_SECRET>
   ```

4. Confirme se o parceiro aceita URL com um segmento secreto ou exige outra autenticação.
5. Use o ambiente de homologação antes da produção.
6. Teste um evento real controlado.

Se o portal não oferecer campos de webhook ou URL, confirme com o suporte técnico como os eventos chegam ao parceiro. Não presuma que o projeto pode cadastrar o webhook por API.

O Worker atual não implementa uma assinatura oficial publicada da TotalPass. O segredo no caminho é uma proteção adicional criada pelo projeto.

## 12. Configurar notificações Telegram

### Criar o bot

1. No Telegram, abra `@BotFather`.
2. Envie `/newbot`.
3. Informe o nome exibido.
4. Informe um username terminado em `bot`.
5. Copie o token fornecido.
6. Envie `/start` ao novo bot.

### Obter o Chat ID

Use `@userinfobot` ou o método oficial disponível no momento.

Envie `/start` e copie o `Id`.

Para um grupo:

1. adicione o bot ao grupo;
2. confirme permissões;
3. obtenha o ID do chat conforme o método autorizado pela sua configuração Telegram;
4. se necessário, use o prefixo exigido pelo Telegram no ID do chat.

### Inserir no aplicativo

Em **Configurações > Telegram**:

- **Bot Token:** token do @BotFather;
- **Chat ID:** seu ID ou ID do grupo;
- **Ativar notificações:** habilite;
- opcional: **Notificar em simulação**.

Use **Testar Notificação** antes de ativar a operação.

Não coloque o Bot Token em capturas, Git ou logs.

## 13. Localização do config.json

O aplicativo usa `config.json` para salvar a configuração local.

Regras gerais:

- em desenvolvimento, o diretório base pode ser o diretório atual;
- em aplicação empacotada portátil, o diretório pode ser o mesmo do executável;
- em ambiente empacotado, pode ser ao lado do executável conforme `resolveDataDirectory()`.

O arquivo contém credenciais. Proteja o computador e faça cópia segura.

Não envie `config.json`, `.dev.vars`, `package-lock.json` com segredo ou CSV para repositórios públicos.

## 14. Executar localmente

Crie `.dev.vars` na raiz do projeto:

```text
APP_API_TOKEN=<token local com pelo menos 32 caracteres>
WELLHUB_WEBHOOK_SECRET=<segredo local confirmado>
TOTALPASS_WEBHOOK_PATH_SECRET=<segredo local com pelo menos 32 caracteres>
```

O arquivo é ignorado pelo Git.

Inicie:

```powershell
npm run worker:dev
```

Use a URL local exibida pelo Wrangler, normalmente `http://localhost:8787`, no aplicativo.

Para HTTP local, o aplicativo pode usar localhost/127.0.0.1. URLs HTTPS públicas devem usar HTTPS.

Não reutilize secrets de produção no ambiente local.

## 15. Testar a integração

### 15.1 Health do Worker

```powershell
Invoke-RestMethod -Method Get -Uri "<URL-base-do-Worker>/health"
```

Resposta esperada:

```json
{"status":"online"}
```

### 15.2 Polling protegido

Use o mesmo token em `APP_API_TOKEN`:

```powershell
$worker = "<URL-base-do-Worker>"
$token = "<APP_API_TOKEN>"

Invoke-RestMethod `
  -Method Post `
  -Uri "$worker/api/poll" `
  -Headers @{ Authorization = "Bearer $token" } `
  -ContentType "application/json" `
  -Body '{"limit":10}'
```

Não mostre o token em capturas ou logs.

### 15.3 Evento sintético TotalPass

Somente em teste controlado:

```powershell
$worker = "<URL-base-do-Worker>"
$segredo = "<TOTALPASS_WEBHOOK_PATH_SECRET>"

$body = @{
  checkin_id = "TP-TESTE-001"
  user = @{
    name = "Aluno Teste"
  }
  activity = "Teste"
  created_at = "2026-12-19 09:00:00"
} | ConvertTo-Json -Depth 5

Invoke-RestMethod `
  -Method Post `
  -Uri "$worker/webhook/totalpass/$segredo" `
  -ContentType "application/json" `
  -Body $body
```

Resposta esperada do projeto:

```json
{"status":"enfileirado","id":"..."}
```

### 15.4 Evento real

Somente depois de confirmar o contrato do parceiro:

1. mantenha o app aberto;
2. valide Worker online;
3. faça o parceiro enviar um evento controlado;
4. confirme o registro no app;
5. confirme o CSV;
6. confirme a saída da fila;
7. teste retries e falha controlada;
8. revise logs sem dados pessoais.

## 16. Tokens e credenciais: resumo

| Credencial | Gerada por | Onde cadastrar |
| --- | --- | --- |
| `APP_API_TOKEN` | Você | Cloudflare Secret e app |
| `TOTALPASS_WEBHOOK_PATH_SECRET` | Você | Cloudflare Secret, app e URL do webhook |
| `WELLHUB_WEBHOOK_SECRET` | Somente pelo processo oficial de integração, se existir | Cloudflare Secret e portal Wellhub |
| Wellhub Bearer Token | Wellhub | app |
| Wellhub Gym ID | Wellhub/painel | app |
| TotalPass Partner API Key | TotalPass | app |
| TotalPass Place API Key | TotalPass | app |
| Telegram Bot Token | @BotFather | app |
| Telegram Chat ID | Telegram/método autorizado | app |

## 17. Logs e diagnóstico

Inicie:

```powershell
npm run worker:tail
```

No painel Cloudflare, revise Workers, Logs, Metrics e Durable Objects conforme disponível.

Não envie ao suporte ou cole em tickets:

- APP API Token;
- webhook secrets;
- Bearer Tokens;
- API keys;
- Bot Tokens;
- Chat IDs;
- payload completo com dados pessoais;
- CSV completo.

Use IDs mascarados e amostras mínimas.

## 18. Diagnóstico por sintoma

### Worker offline no app

- URL correta;
- `APP_API_TOKEN` igual nos dois lados;
- internet/DNS;
- HTTPS;
- conta/projeto Cloudflare correto;
- Secret publicado.

### 401 no Wellhub

- segredo portal/app Cloudflare iguais;
- header correto;
- corpo bruto não reformatado;
- algoritmo compatível;
- integração oficial confirmada.

### 503 no Wellhub

- `WELLHUB_WEBHOOK_SECRET` não configurado no ambiente usado;
- Worker publicado com a variável Secret.

### 404 no TotalPass

- URL completa exibida no app;
- segredo do caminho igual;
- parceiro chama exatamente o endpoint configurado;
- rota/produção/homologação corretas.

### 202, mas nada aparece no app

- app aberto;
- Worker/token iguais;
- app tem acesso à internet;
- CSV não apresenta erro de permissão;
- evento não está reservado por outra instalação;
- consulte logs.

### Evento reaparece

Entrega at-least-once pode ocorrer. Confirme que o app deduplica plataforma/ID e só faz acknowledgment após sucesso persistido.

## 19. Segurança e operação

- use 2FA nas contas;
- limite acesso aos portais;
- não compartilhe secrets;
- rotacione secrets periodicamente;
- mantenha backups seguros do `config.json`;
- proteja o computador;
- revise LGPD e retenção de dados;
- não apague fila/CSV com eventos pendentes;
- monitore custos e limites Cloudflare;
- use uma instalação ativa por token quando possível;
- atualize credenciais em todos os locais ao rotacionar.

## 20. Checklist de ativação

- [ ] Wrangler autenticado.
- [ ] Worker revisado e publicado.
- [ ] subdomínio Workers configurado.
- [ ] `APP_API_TOKEN` criado e guardado.
- [ ] `TOTALPASS_WEBHOOK_PATH_SECRET` criado e guardado.
- [ ] método oficial Wellhub confirmado.
- [ ] `WELLHUB_WEBHOOK_SECRET` cadastrado se aplicável.
- [ ] credenciais Wellhub inseridas no app.
- [ ] credenciais TotalPass inseridas no app.
- [ ] webhooks cadastrados nos portais aprovados.
- [ ] Telegram configurado e testado.
- [ ] `/health` responde.
- [ ] app mostra Worker online.
- [ ] evento de teste processado e gravado.
- [ ] credenciais não estão no Git.

Para a configuração Cloudflare específica, consulte também [cloudflare-worker.md](./cloudflare-worker.md).
