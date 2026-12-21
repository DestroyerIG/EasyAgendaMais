# Deploy — EasyAgenda+

Guia de produção. Stack: Node.js 24 + Express + Prisma + PostgreSQL 17, tudo numa VPS com EasyPanel (backend, site e banco). O login (senha e Google) e as fotos são do próprio backend. Produção: site em https://www.easyagendamais.com.br e API em `api.easyagendamais.com.br`. A migração de Vercel + Render + Supabase para a VPS, com o passo a passo da virada, está em `docs/deploy-easypanel.md`.

> **Regra de ouro:** a migração do banco vai **antes** do deploy do código que depende dela, e só com autorização do dono. Rode `npx prisma migrate status` antes e depois.

---

## Pré-requisitos

- Node.js 24+
- PostgreSQL 17 (serviço `db` no EasyPanel)
- Volume para as fotos, montado em `/data/uploads` no backend e incluído no backup

---

## Variáveis de Ambiente — Backend

### Obrigatórias

```env
DATABASE_URL=postgresql://<usuário>:<senha>@<host-interno-do-db>:5432/easyagenda
DIRECT_URL=<o mesmo do DATABASE_URL>
JWT_SECRET=chave_forte_32_chars_minimo
NODE_ENV=production
PORT=5000
FRONTEND_URL=https://www.easyagendamais.com.br
APP_URL=https://www.easyagendamais.com.br
BACKEND_URL=https://api.easyagendamais.com.br
BFF_SHARED_SECRET=<32+ caracteres, o mesmo do site>
UPLOAD_DIR=/data/uploads
RESEND_API_KEY=<chave do Resend>
RESEND_FROM=EasyAgenda+ <no-reply@easyagendamais.com.br>
```

`BACKEND_URL` monta os links das fotos e é exigida em produção. O e-mail (Resend) manda a confirmação do cadastro e o "esqueci a senha": sem ele, ninguém novo consegue entrar. Login com Google: `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`, com `https://www.easyagendamais.com.br/api/auth/google/callback` cadastrada no Google Cloud (`docs/google-configuracao.md`).

`BUSINESS_TIMEZONE` define o fuso usado pelo cron de lembretes. O servidor roda em UTC, mas os agendamentos gravam o relógio local do negócio; sem essa variável o alvo dos lembretes pode sair errado. Padrão: `America/Sao_Paulo`.

### Asaas (assinatura do sistema, cartão e Pix)

O Asaas é o único meio de cobrança da assinatura (o Stripe foi removido). Habilite a **tokenização** na conta de produção (cartão cadastrado no teste, reativar e trocar de plano no cartão dependem dela). Roteiro e conferência: `docs/design/deploy-asaas-unico.md` e `docs/design/asaas-sandbox-conferencia.md`.

```env
ASAAS_API_KEY=<api-key>
ASAAS_BASE_URL=https://api.asaas.com/v3
ASAAS_WEBHOOK_TOKEN=<token>
```

### Recebimentos do negócio (Mercado Pago e InfinitePay)

Opcionais. Sem as variáveis, "Recebimentos" não aparece e o sinal segue pela chave Pix do negócio com confirmação manual.

```env
MERCADOPAGO_CLIENT_ID=<id-da-aplicacao>
MERCADOPAGO_CLIENT_SECRET=<chave-secreta>
MERCADOPAGO_REDIRECT_URI=https://api.easyagendamais.com.br/api/v1/recebimentos/mercadopago/callback
RECEBIMENTOS_TOKEN_KEY=<32 bytes em base64>
BACKEND_URL=https://api.easyagendamais.com.br
```

`RECEBIMENTOS_TOKEN_KEY` cifra os acessos dos negócios e não pode ser trocada depois. `BACKEND_URL` (sem barra final) é obrigatória para a InfinitePay, que avisa os pagamentos nele. Passo a passo em `docs/mercado-pago-configuracao.md` e `docs/infinitepay-configuracao.md`.

### WhatsApp Evolution API (opcional)

```env
EVOLUTION_API_URL=https://sua-evolution.com
EVOLUTION_API_KEY=<api-key>
BACKEND_WEBHOOK_BASE_URL=https://api.easyagendamais.com.br/api/v1/whatsapp/webhook
```

### Push (notificações no navegador)

```env
VAPID_PUBLIC_KEY=<chave-publica>
VAPID_PRIVATE_KEY=<chave-privada>
VAPID_SUBJECT=mailto:contato@seudominio.com
```

Gere uma vez com `npx web-push generate-vapid-keys` e não troque depois: trocar invalida as inscrições existentes. Sem as três, o botão "Ativar notificações" não aparece.

### Google Agenda

```env
GOOGLE_CLIENT_ID=<id-do-cliente>
GOOGLE_CLIENT_SECRET=<chave-secreta>
GOOGLE_AGENDA_REDIRECT_URI=https://api.easyagendamais.com.br/api/v1/google-agenda/callback
GOOGLE_TOKEN_KEY=<32 bytes em base64>
```

`GOOGLE_TOKEN_KEY` cifra o acesso guardado. Não troque depois, porque trocar invalida as conexões. Passo a passo completo em `docs/google-configuracao.md`.

### E-mail (login, convite da profissional)

Obrigatório: a confirmação do cadastro e o "esqueci a senha" saem por aqui. Sem e-mail, só o convite da profissional tem alternativa (a dona copia o link).

Use o Resend pela API (é ele que manda os e-mails do login):

```env
RESEND_API_KEY=re_...
RESEND_FROM="EasyAgenda+ <no-reply@seudominio.com>"
```

Ou, em outra hospedagem, SMTP:

```env
SMTP_HOST=smtp.seuprovedor.com
SMTP_PORT=587
SMTP_USER=<usuario>
SMTP_PASS=<senha>
SMTP_FROM="EasyAgenda+ <no-reply@seudominio.com>"
```

### Opcionais

```env
LOG_LEVEL=info
API_JSON_BODY_LIMIT=1mb
WHATSAPP_WEBHOOK_BODY_LIMIT=6mb
BUSINESS_TIMEZONE=America/Sao_Paulo
OTEL_ENABLED=false
```

`BUSINESS_TIMEZONE` define o fuso usado pelo cron de lembretes. O servidor roda em UTC, mas os agendamentos gravam o relógio local do negócio; sem essa variável o alvo dos lembretes pode sair errado. Padrão: `America/Sao_Paulo`.

---

## Variáveis de Ambiente — Frontend

As `NEXT_PUBLIC_*` e o `BACKEND_ORIGIN` entram no bundle **durante o build**: mudar qualquer uma exige rebuild.

```env
BACKEND_API_URL=http://<host-interno-do-backend>:5000/api/v1
NEXT_PUBLIC_API_URL=https://api.easyagendamais.com.br/api/v1
NEXT_PUBLIC_APP_URL=https://www.easyagendamais.com.br
BACKEND_ORIGIN=https://api.easyagendamais.com.br
FRONTEND_URL=https://www.easyagendamais.com.br
BFF_SHARED_SECRET=<o mesmo do backend>
NEXT_PUBLIC_GOOGLE_LOGIN_ATIVO=1
NEXT_PUBLIC_SUPPORT_WHATSAPP=5583999999999
NEXT_PUBLIC_WHATSAPP_CONTACT_URL=https://wa.me/55...
NEXT_PUBLIC_META_PIXEL_ID=2166081767603206
```

`NEXT_PUBLIC_META_PIXEL_ID` é o pixel da Meta (conjunto de dados "EasyAgenda+ Site"). Ausente ou vazia, o build de produção usa esse mesmo ID; `off` desliga o pixel. Para conferir depois do deploy, procure o número do ID no JS do layout (`/_next/static/chunks/app/layout-*.js`): se ele não aparecer, o pixel saiu desligado. Ele só dispara nas páginas públicas e no cadastro, depois do aceite no aviso de cookies.

`NEXT_PUBLIC_GOOGLE_LOGIN_ATIVO=1` mostra "Continuar com Google" no login e no cadastro. `NEXT_PUBLIC_SUPPORT_WHATSAPP` (só dígitos, com DDI) mostra os botões do financeiro em Plano e cobrança. `NEXT_PUBLIC_APP_URL` é para onde o Google devolve quem entrou. `BACKEND_ORIGIN` é a origem do backend liberada no CSP (`connect-src` e `img-src`, para as fotos) em `next.config.js`.

---

## EasyPanel (VPS)

Projeto `easyagenda`, três serviços:

| Serviço | Fonte | Porta | Observação |
|---|---|---|---|
| `db` | Postgres 17 (template) | 5432 | Sem porta pública |
| `backend` | GitHub, Dockerfile em `backend/` | 5000 | **1 réplica** (o cron roda a cada minuto). Volume em `/data/uploads` |
| `frontend` | GitHub, Dockerfile em `frontend/` | 3000 | Rebuild a cada mudança de `NEXT_PUBLIC_*` |

A imagem do backend só sobe o servidor (`node dist/server.js`); ela traz o CLI do Prisma, o `psql` e o `pg_dump` para rodar pelo console do serviço.

O proxy reverso é o **Traefik do próprio EasyPanel**: HTTPS (Let's Encrypt), redirecionamento para HTTPS e compressão. Não ponha um nginx no host (disputaria as portas 80/443 com o Traefik). Um proxy a mais na frente das apps muda a contagem de saltos: o `trust proxy` do backend e o `x-real-ip` lido pelo BFF teriam de ser ajustados, senão os limites de tentativa passam a valer para todos os usuários juntos.

### Deploy automático

A cada push na `main`, o GitHub Actions (`.github/workflows/ci.yml`) roda os testes e o build e publica no EasyPanel com `.github/scripts/deploy.mjs` (secrets `EASYPANEL_DEPLOY_BACKEND` e `EASYPANEL_DEPLOY_FRONTEND`). Monta **um serviço por vez**, primeiro o backend, para não pesar na VPS. Cada um só conta como publicado quando a rota de saúde (`/health` e `/api/saude`) devolve em `versao` o commit do deploy, ou um mais novo que o contenha; o `GIT_SHA` vem do EasyPanel na montagem. Se não trocar em 30 min, o job falha, e com o backend falhando o site não é publicado. O deploy não roda migrações (veja abaixo).

### Migrações em produção

Pelo console do serviço `backend`, **antes** do deploy do código que depende dela e com autorização do dono:

O contêiner em produção ainda é o da versão **anterior**: `/app/prisma` não tem as migrações novas, e `npx prisma migrate deploy` puro responde "No pending migrations to apply" sem aplicar nada. Leve os arquivos junto, numa cópia em `/tmp` (o usuário do contêiner não grava em `/app`).

Na máquina local, gere o pacote a partir do git (no Windows, os arquivos da pasta têm CRLF e dariam outro checksum):

```bash
# liste aqui as migrações novas
T=$(mktemp -d)
for m in 20260101000000_exemplo; do
  mkdir "$T/$m" && git cat-file blob main:backend/prisma/migrations/$m/migration.sql > "$T/$m/migration.sql"
done
tar cz -C "$T" . | base64 -w0
```

No console do `backend`, depois de um backup do banco:

```bash
rm -rf /tmp/mig && mkdir /tmp/mig && cp -r /app/prisma/. /tmp/mig/
echo 'COLE_O_PACOTE_AQUI' | base64 -d | tar xz -C /tmp/mig/migrations
npx prisma migrate status --schema /tmp/mig/schema.prisma   # tem de listar as novas como pendentes
npx prisma migrate deploy --schema /tmp/mig/schema.prisma   # aplica
npx prisma migrate status --schema /tmp/mig/schema.prisma   # confere de novo
```

### Migrations futuras

```bash
# Local (gera o arquivo da migração):
npm run db:migrate -- --name descricao_da_mudanca
```

### Backup

Tudo vai para o Backblaze B2, fora da VPS, no bucket `easyagendamais-backup`:

| O quê | Quem faz | Quando | Pasta no bucket |
|---|---|---|---|
| `db` | backend | todo dia, a partir das 02:00 de Brasília | `easyagenda/diario/db` |
| `evolution-db` | backend | todo dia, a partir das 02:00 de Brasília | `easyagenda/diario/evolution-db` |
| Volume de fotos | EasyPanel | 02:30 do servidor, espelho sem histórico | `easyagenda/uploads` |

O agendamento de banco do EasyPanel (serviço → Cópias de segurança) exige licença paga: no plano grátis ele aparece ligado, mas não roda nem avisa. Só a **Execução Manual** funciona, e grava em `easyagenda/db` e `easyagenda/evolution-db`. Use-a antes de uma migração.

O backend confere de hora em hora se a cópia do dia já está no bucket e, se não está, faz. Uma queda ou um deploy de madrugada só atrasa a cópia. Se falhar, manda um e-mail por dia e continua tentando. Variáveis no serviço `backend`:

```env
BACKUP_B2_KEY_ID=<keyID>
BACKUP_B2_APPLICATION_KEY=<applicationKey>
BACKUP_EVOLUTION_DATABASE_URL=postgresql://<usuário>:<senha>@<host-interno-do-evolution-db>:5432/evolution
BACKUP_ALERTA_EMAIL=<quem recebe o aviso de falha>
```

A chave é criada no Backblaze (Application Keys → Add a New Application Key): só o bucket `easyagendamais-backup`, **Read and Write**, com o prefixo `easyagenda/diario/`. Não reaproveite a chave do EasyPanel, que alcança o bucket inteiro.

As cópias diárias não são apagadas sozinhas. São pequenas (perto de 0,15 MB por dia em 12/2026), mas guardam dados de clientes: apague as antigas quando não precisar mais delas.

O e-mail não sai se o backend estiver parado ou sem as variáveis. Por isso, confira de tempos em tempos se há um arquivo por dia no bucket e teste uma restauração por mês.

**Restaurar o `db` num Postgres novo:** as políticas herdadas do Supabase citam papéis que não vão na cópia, e sem eles a restauração termina com erro. Crie antes a base e os papéis:

```sql
CREATE DATABASE easyagenda;
CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role;
```

Depois use **Restaurar**, com o caminho do arquivo (`easyagenda/diario/db/<data>.sql.gz`) e a base `easyagenda`. Para testar, use um serviço temporário, nunca o `db` de produção, e apague-o no fim: ele guarda dados reais.

---

## Webhooks

### Asaas

```
POST https://api.easyagendamais.com.br/api/v1/billing/webhooks/asaas
```
Token: `ASAAS_WEBHOOK_TOKEN`

### Mercado Pago e InfinitePay (recebimentos)

```
POST https://api.easyagendamais.com.br/api/v1/recebimentos/webhook/mercadopago
POST https://api.easyagendamais.com.br/api/v1/recebimentos/webhook/infinitepay/:cobrancaId
GET  https://api.easyagendamais.com.br/api/v1/recebimentos/mercadopago/callback   (retorno da autorização)
```
O webhook do Mercado Pago é configurado na aplicação dele; o da InfinitePay é montado sozinho em cada cobrança a partir de `BACKEND_URL`. O aviso só diz onde olhar: a prova do pagamento é a consulta ao gateway com o token do negócio, e uma rotina a cada minuto cobre os avisos perdidos.

### Evolution API (WhatsApp)

```
POST https://api.easyagendamais.com.br/api/v1/whatsapp/webhook
```

Eventos recomendados: `MESSAGES_UPSERT`, `MESSAGES_UPDATE`, `CONNECTION_UPDATE` e `QRCODE_UPDATED`.

### Google Agenda (OAuth)

```
GET https://api.easyagendamais.com.br/api/v1/google-agenda/callback
```

Cadastre essa URL nos URIs de redirecionamento do cliente OAuth no Google Cloud, igual a `GOOGLE_AGENDA_REDIRECT_URI`.

---

## Rotinas agendadas

O backend roda as rotinas no próprio processo (node-cron): fila do WhatsApp, lembretes, automações, hora de atender, conferência de cobranças, clube, troca de plano, Google Agenda e limpezas. A tabela está em `docs/FUNCIONALIDADES.md` › Rotinas automáticas. Rode **uma instância só** do backend, para a mesma rotina não rodar duas vezes, e mantenha o processo acordado.
Evite `MESSAGES_SET` — payload pesado, bloqueado automaticamente.

---

## Comandos de Banco

| Comando | Uso |
|---|---|
| `npm run db:sync` | Primeiro deploy — detecta estado e sincroniza |
| `npm run db:migrate` | Criar nova migration (desenvolvimento) |
| `npm run db:migrate:deploy` | Aplicar migrations em produção |
| `npm run db:migrate:status` | Ver migrations pendentes |
| `npm run db:generate` | Regenerar Prisma Client após mudança no schema |
| `npm run db:studio` | Abrir Prisma Studio (visualizar dados) |
| `npm run typecheck` | Verificar tipagem TypeScript |

---

## Smoke Test Pós-Deploy

```bash
curl https://api.easyagendamais.com.br/health
# Espera: {"status":"ok","db":"connected","uptime":...,"versao":"<commit>"}

curl https://www.easyagendamais.com.br/api/saude
# Espera: {"status":"ok","uptime":...,"versao":"<commit>"}

curl https://api.easyagendamais.com.br/api/v1/auth/me
# Espera: 401 (sem token)
```

Validação manual:
- [ ] Cadastro + confirmação e-mail
- [ ] Login por senha e com Google
- [ ] Onboarding das 6 etapas numa conta nova
- [ ] Dashboard carrega dados
- [ ] Checkout cartão (Asaas sandbox, com o teste de 14 dias)
- [ ] Checkout Pix (Asaas sandbox)
- [ ] Webhook do Asaas recebido
- [ ] Status de assinatura atualiza
- [ ] Página pública `/agendar/<slug>` reserva com sinal Pix
- [ ] Recebimentos: conectar o Mercado Pago ou a InfinitePay e pagar um sinal de teste
- [ ] Comanda: cobrar o saldo (Pix, Point ou link) e ver a comanda fechar sozinha
- [ ] WhatsApp conecta pelo QR e o robô responde
- [ ] Google Agenda conecta em Ajustes › Integrações
- [ ] "Ativar notificações" aparece e o push chega
- [ ] App da profissional (`/bancada`) abre pelo convite

---

## Rollback

- **Aplicação**: redeploy do commit anterior no EasyPanel (Implantações)
- **Banco**: `prisma migrate resolve --rolled-back <migration_name>` (não executa SQL — apenas desfaz o registro, e só aceita migration que falhou; para desfazer uma migration aplicada com sucesso, ver `docs/PUBLICACAO-FUNDACAO.md`)
- **Schema**: restaure backup antes de reverter migration destrutiva

---

## Riscos Comuns

| Risco | Solução |
|---|---|
| `prisma migrate deploy` em banco inconsistente | Rodar `db:sync` primeiro |
| CORS sem `FRONTEND_URL` | Configurar a variável no backend |
| Fotos somem depois de um deploy | Volume não montado em `/data/uploads` |
| Links das fotos quebrados | `BACKEND_URL` ausente ou errada |
| Cadastro novo sem e-mail de confirmação | `RESEND_API_KEY`/`RESEND_FROM` ausentes ou domínio sem SPF/DKIM |
| Volta do Google cai em outro endereço | `NEXT_PUBLIC_APP_URL` errada no build do site |
| Pixel da Meta sem eventos | ID ausente no JS do layout: conferir `NEXT_PUBLIC_META_PIXEL_ID` (não pode ser `off`) e fazer rebuild do site |
| Limites por IP tratando todos como um só | `BFF_SHARED_SECRET` diferente entre site e backend |
| Webhook do Asaas recusado | Conferir `ASAAS_WEBHOOK_TOKEN` |
| InfinitePay não confirma pagamentos | `BACKEND_URL` ausente ou errada no backend |
| Troca da `RECEBIMENTOS_TOKEN_KEY` | Os negócios precisam reconectar os gateways: não troque |
| Código publicado antes da migração | Consultas quebram por coluna inexistente: aplicar a migração |
| Duas instâncias do backend | Rotinas duplicadas (envios em dobro): manter uma instância |
| `redirect_uri_mismatch` no Google | `GOOGLE_AGENDA_REDIRECT_URI` diferente do cadastrado no Google Cloud |
| Troca da `GOOGLE_TOKEN_KEY` ou das chaves VAPID | Conexões do Google e inscrições de push param: não troque |
