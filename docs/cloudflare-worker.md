# Configuração completa do Cloudflare Worker

Este guia publica o endpoint de webhooks e a fila que o Validador consulta por polling. Os comandos abaixo funcionam no PowerShell do Windows.

## 1. Como a integração funciona

```text
Wellhub ──webhook assinado──┐
                            ├─> Cloudflare Worker ─> Durable Object (fila persistente)
TotalPass ──webhook─────────┘                               │
                                                           │ polling HTTPS (5 s)
                                                           v
                                                     Aplicativo Electron
                                                     ├─ valida o check-in
                                                     ├─ grava no CSV
                                                     └─ confirma o evento
```

- O Worker é o endpoint público que deve ser cadastrado nos provedores.
- O aplicativo inicia as chamadas HTTPS para consultar a fila; não recebe conexões externas.
- O Worker mantém cada evento até o aplicativo confirmar o processamento.
- A entrega é *at-least-once*: se o app cair depois de gravar o CSV e antes da confirmação, o evento pode ser entregue novamente. O app deduplica pelo par plataforma/ID do check-in.
- O app consulta até 10 eventos por ciclo, a cada 5 segundos. Cada lote fica reservado por 5 minutos. Falhas de processamento liberam o evento com espera progressiva para nova tentativa.
- Use uma única instalação ativa do aplicativo por token. Instalações simultâneas compartilham a fila, e um evento reservado por uma delas não é distribuído como cópia para as outras.

## 2. Pré-requisitos

1. Conta Cloudflare com acesso a Workers e Durable Objects. Confira limites e preços vigentes do plano antes de publicar.
2. Node.js 20 ou superior e npm instalados.
3. Acesso à conta de parceiros Wellhub e TotalPass para cadastrar os respectivos webhooks e obter credenciais de API.
4. No terminal, na pasta do projeto:

   ```powershell
   npm ci
   ```

O projeto já inclui Wrangler como dependência de desenvolvimento e a configuração do Durable Object em `wrangler.toml`.

## 3. Autenticar o Wrangler e revisar a configuração

Autentique-se na conta Cloudflare:

```powershell
npx wrangler login
npx wrangler whoami
```

Revise `wrangler.toml`. O nome padrão é `checkin-automation-worker`; se já existir um Worker com esse nome na conta, escolha um nome exclusivo. A migração `v1` cria o Durable Object SQLite `CheckinQueue`; não remova nem reutilize essa migração com outra classe.

## 4. Gerar e cadastrar os segredos

São necessários três valores:

| Segredo | Uso |
| --- | --- |
| `APP_API_TOKEN` | Autentica o aplicativo nas rotas de polling/acknowledgment do Worker; deve ter ao menos 32 caracteres. |
| `WELLHUB_WEBHOOK_SECRET` | Confere o HMAC-SHA1 do header `x-gympass-signature` enviado pelo Wellhub. |
| `TOTALPASS_WEBHOOK_PATH_SECRET` | Protege o endpoint TotalPass com um caminho longo e imprevisível. |

Gere valores diferentes, aleatórios e fortes para `APP_API_TOKEN` e `TOTALPASS_WEBHOOK_PATH_SECRET`. No PowerShell, execute o comando abaixo duas vezes e copie cada saída para um local seguro:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Para `WELLHUB_WEBHOOK_SECRET`, use o segredo de webhook gerado/configurado no portal do Wellhub e cadastre o mesmo valor no Worker.

Publique o Worker uma vez para criar o serviço e a migração do Durable Object:

```powershell
npm run worker:deploy
```

Cadastre cada segredo. O Wrangler solicitará seu valor sem que ele seja incluído no comando:

```powershell
npx wrangler secret put APP_API_TOKEN
npx wrangler secret put WELLHUB_WEBHOOK_SECRET
npx wrangler secret put TOTALPASS_WEBHOOK_PATH_SECRET
```

Cada `secret put` publica a configuração atualizada. Não coloque esses valores em `wrangler.toml`, no Git, em tickets ou em capturas de tela.

## 5. Obter a URL e configurar o aplicativo

Após o deploy, o Wrangler mostra uma URL semelhante a:

```text
https://checkin-automation-worker.<seu-subdominio>.workers.dev
```

No aplicativo, abra **Configurações** e informe:

1. **URL base do Worker**: a URL acima, sem `/` no final.
2. **Token de acesso do aplicativo**: o valor cadastrado como `APP_API_TOKEN`.
3. **Segredo do endpoint webhook TotalPass**: o valor cadastrado como `TOTALPASS_WEBHOOK_PATH_SECRET`.

Salve as configurações. A aplicação consulta a fila automaticamente a cada 5 segundos. O indicador superior deve mostrar **Cloudflare Worker online**. As credenciais de validação Wellhub/TotalPass e do Telegram continuam locais e são configuradas nessa mesma tela; elas não são enviadas ao Worker.

O segredo TotalPass compõe o caminho privado do webhook exibido na tela. Cadastre a URL exibida integralmente no portal da TotalPass e trate esse caminho como uma credencial. Se trocar o segredo do Worker, atualize-o também no app e no portal da TotalPass.

## 6. Cadastrar os webhooks dos provedores

### Wellhub

1. No painel de parceiros Wellhub, configure o webhook de check-in com:

   ```text
   <URL base do Worker>/webhook/wellhub
   ```

2. Configure no provedor o mesmo segredo de assinatura usado como `WELLHUB_WEBHOOK_SECRET` no Cloudflare.
3. O Worker valida `x-gympass-signature` como HMAC-SHA1 do corpo bruto da requisição. Sem assinatura válida, responde `401`; sem o segredo cadastrado, responde `503`.

### TotalPass

1. Abra as configurações de webhook no painel de parceiros TotalPass.
2. Copie do app a URL completa mostrada em **Endpoint TotalPass para cadastrar no provedor**. Ela terá o formato:

   ```text
   <URL base do Worker>/webhook/totalpass/<TOTALPASS_WEBHOOK_PATH_SECRET>
   ```

3. Cadastre essa URL para os eventos de check-in que devem ser processados.
4. O Worker aceita payloads JSON de até 64 KiB. Um evento aceito recebe resposta `202` e fica na fila até ser confirmado pelo app.

O endpoint TotalPass usa um segredo aleatório no caminho porque esta integração não valida uma assinatura TotalPass no código. Use um segredo longo e exclusivo, limite o acesso ao painel Cloudflare/provedor e não divulgue a URL completa.

## 7. Configurar as APIs e notificações no aplicativo

- **Wellhub**: informe o Bearer Token e o `Gym ID` (`X-Gym-Id`) da Access Control API.
- **TotalPass**: informe `Partner API Key` e `Place API Key`.
- **Modo Simulação**: inicialmente pode permanecer ativo para testar a gravação local sem confirmar check-ins nas APIs reais.
- **Auto-Validar**: controla se o app chama as APIs dos parceiros ao processar cada evento.
- **Telegram (opcional)**: informe Bot Token e Chat ID e use **Testar Notificação**.

Ao confirmar o funcionamento, configure a aplicação para o modo operacional desejado. As credenciais das APIs parceiras, do Telegram e o token de polling são salvos no `config.json` local; proteja o computador e faça backup desse arquivo de forma segura.

## 8. Executar o Worker localmente

Crie um arquivo `.dev.vars` na raiz do projeto. Ele é ignorado pelo Git:

```text
APP_API_TOKEN=<token local aleatório com pelo menos 32 caracteres>
WELLHUB_WEBHOOK_SECRET=<segredo local de teste>
TOTALPASS_WEBHOOK_PATH_SECRET=<segredo local aleatório com pelo menos 32 caracteres>
```

Inicie o Worker e use a URL local apresentada pelo Wrangler, normalmente `http://localhost:8787`:

```powershell
npm run worker:dev
```

Para testar junto ao aplicativo, informe essa URL, `APP_API_TOKEN` e `TOTALPASS_WEBHOOK_PATH_SECRET` nas configurações do app. Use **Modo Simulação** e não reutilize os segredos de produção no desenvolvimento.

## 9. Testar a implantação

### Verificar o Worker

```powershell
Invoke-RestMethod -Method Get -Uri "<URL base do Worker>/health"
```

Resposta esperada:

```json
{"status":"online"}
```

### Enfileirar um evento sintético TotalPass

Faça este teste somente com **Modo Simulação** ativo. Substitua a URL e o segredo:

```powershell
$workerUrl = "https://checkin-automation-worker.<seu-subdominio>.workers.dev"
$pathSecret = "<TOTALPASS_WEBHOOK_PATH_SECRET>"
$body = '{"checkin_id":"TP-TESTE-001","user":{"name":"Aluno de teste","cpf":"***"},"activity":"Teste","created_at":"2026-12-15 12:00:00"}'
Invoke-RestMethod -Method Post `
  -Uri "$workerUrl/webhook/totalpass/$pathSecret" `
  -ContentType "application/json" `
  -Body $body
```

A resposta deve indicar `status: enfileirado`. Com o aplicativo aberto e conectado, o registro sintético deve aparecer na tabela e no CSV. Esse teste não valida a integração real da TotalPass.

### Verificar logs

```powershell
npm run worker:tail
```

Use o painel Cloudflare para inspecionar estado/uso do Durable Object. Não registre nem compartilhe corpos de webhook, tokens, segredos ou dados pessoais ao coletar logs.

## 10. Rotas do Worker

| Método | Rota | Acesso | Função |
| --- | --- | --- | --- |
| `GET` | `/health` | Público | Verifica se o Worker responde. |
| `POST` | `/webhook/wellhub` | Público + HMAC obrigatório | Valida a assinatura Wellhub e enfileira o evento. |
| `POST` | `/webhook/totalpass/<segredo>` | URL protegida por segredo | Enfileira o webhook TotalPass. |
| `POST` | `/api/poll` | `Authorization: Bearer <APP_API_TOKEN>` | Reserva e retorna eventos pendentes. |
| `POST` | `/api/ack` | Mesmo Bearer | Remove um evento processado da fila. |
| `POST` | `/api/release` | Mesmo Bearer | Agenda nova tentativa após falha local. |

Não é necessário configurar CORS: somente o processo principal do Electron acessa a API do Worker.

## 11. Operação, privacidade e diagnóstico

- **App mostra Worker offline**: confirme a URL base, `APP_API_TOKEN`, internet, HTTPS e o deploy dos segredos. Consulte `npm run worker:tail`.
- **Webhooks Wellhub retornam `401`**: confira se o segredo no portal e `WELLHUB_WEBHOOK_SECRET` são idênticos e se o provedor envia `x-gympass-signature`.
- **Webhooks Wellhub retornam `503`**: confirme que `WELLHUB_WEBHOOK_SECRET` foi cadastrado.
- **Webhooks TotalPass retornam `404`**: use exatamente o endpoint exibido no aplicativo e confirme que segredo da URL, do app e `TOTALPASS_WEBHOOK_PATH_SECRET` coincidem.
- **Webhook retorna `202`, mas nada aparece no app**: confirme que o app está aberto e conectado ao mesmo Worker/token. O evento não será removido até ser processado e confirmado.
- **Evento reaparece depois de falha/fechamento**: comportamento esperado de entrega *at-least-once*. O CSV deduplica check-ins pelo ID da plataforma.
- **Troca de Worker ou segredos**: atualize a URL/token no app e as URLs/segredos nos dois provedores. A fila pertence ao namespace Durable Object criado pela configuração do Worker.

Os eventos pendentes permanecem armazenados até o app confirmá-los; uma instalação desligada por muito tempo pode acumular dados e consumo de armazenamento. A fila pode incluir nomes, identificadores e payloads dos check-ins. Avalie obrigações de privacidade/LGPD, controle o acesso à conta Cloudflare e não apague a fila enquanto houver eventos não processados.
