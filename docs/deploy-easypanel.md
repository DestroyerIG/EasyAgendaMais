# Migração para VPS com EasyPanel (Vercel + Render + Supabase → VPS)

Roteiro para levar o EasyAgenda+ inteiro para a VPS com EasyPanel: site, API e banco. O Supabase sai de vez: o banco vira um Postgres comum, o login é do próprio backend e as fotos ficam no disco do servidor. O desenho e as decisões estão em `docs/design/auth-proprio-postgres.md`.

Os domínios de produção continuam os mesmos (`www.easyagendamais.com.br` e `api.easyagendamais.com.br`), então os webhooks do Asaas, Mercado Pago, InfinitePay e Evolution não mudam.

> **Regra de ouro:** migração de banco e virada só com autorização do dono. Tudo abaixo é ensaiado antes, num banco de teste na VPS, até sair limpo. O Supabase cloud fica **pausado, não apagado**, por pelo menos 2 semanas depois da virada, como volta atrás.

---

## 1. Serviços no EasyPanel (projeto `easyagenda`)

| Serviço | Tipo | O que é |
|---|---|---|
| `db` | Postgres (template do EasyPanel), versão **17** | O banco. Sem porta pública. |
| `backend` | App, Dockerfile em `backend/` | API, porta 5000. **1 réplica só** (o cron roda a cada minuto; com 2, as mensagens saem em dobro). |
| `frontend` | App, Dockerfile em `frontend/` | Site (Next), porta 3000. |

- **Volume das fotos:** no `backend`, em Mounts, um volume montado em `/data/uploads`. Sem ele, as fotos somem no próximo deploy. A imagem já cria a pasta com permissão para o backend gravar.
- A versão do Postgres da VPS tem de ser **igual ou mais nova** que a do Supabase cloud (`show server_version;` lá). O `copiar-banco.sh` confere e para se não for.
- O backend usa, no `DATABASE_URL`, o **mesmo usuário** que fez a cópia do banco: ele vira o dono das tabelas, e as políticas de RLS antigas não o barram.

## 2. Variáveis

### backend

Copie **todas** as do Render e ajuste estas:

```env
DATABASE_URL=postgresql://<usuário>:<senha>@<host-interno-do-db>:5432/easyagenda
DIRECT_URL=<o mesmo>
BACKEND_URL=https://api.easyagendamais.com.br      # obrigatória: monta os links das fotos
FRONTEND_URL=https://www.easyagendamais.com.br
BFF_SHARED_SECRET=<novo, 32+ caracteres, igual ao do frontend>
UPLOAD_DIR=/data/uploads                           # a imagem já define; deixe explícito
```

- O host interno do `db` aparece no EasyPanel. Sem `sslmode=require`: o tráfego não sai da VPS.
- `JWT_SECRET`, `RECEBIMENTOS_TOKEN_KEY`, `GOOGLE_TOKEN_KEY` e as chaves `VAPID_*` **têm de ser as mesmas do Render**. Trocar qualquer uma derruba conexões, links assinados e inscrições existentes.
- Saem: `SUPABASE_ANON_KEY`, `AUTH_SUPABASE_REDIRECT_TO`, `SUPABASE_AUTH_TIMEOUT_MS`. `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` só servem para o `migrar-fotos.js` no dia da virada; depois, saem também.
- Login com Google: `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` (os mesmos). O retorno do Google passa a ser `https://www.easyagendamais.com.br/api/auth/google/callback`: **cadastre essa URI** no Google Cloud Console (Credenciais → cliente OAuth → URIs de redirecionamento autorizados), sem tirar as antigas até a virada.
- E-mail (confirmação, esqueci a senha): `RESEND_API_KEY` e `RESEND_FROM`, os mesmos de hoje. Agora quem manda esses e-mails é o backend, não o Supabase.
- Plano anual: `PLANO_ANUAL_ATIVO=true` libera a primeira compra. Vazia ou `false` só bloqueia a compra nova: quem já tem o anual continua renovando.

### frontend

As `NEXT_PUBLIC_*` e o `BACKEND_ORIGIN` entram no bundle **durante o build**: mudar qualquer uma exige rebuild. Confira no log do primeiro build se chegaram.

```env
NEXT_PUBLIC_API_URL=https://api.easyagendamais.com.br/api/v1
NEXT_PUBLIC_APP_URL=https://www.easyagendamais.com.br   # sem ela, a volta do Google cai no endereço da Vercel
BACKEND_ORIGIN=https://api.easyagendamais.com.br
BACKEND_API_URL=http://<host-interno-do-backend>:5000/api/v1
FRONTEND_URL=https://www.easyagendamais.com.br
BFF_SHARED_SECRET=<o mesmo do backend>
NEXT_PUBLIC_GOOGLE_LOGIN_ATIVO=1
NEXT_PUBLIC_PLANO_ANUAL_ATIVO=                       # "true" mostra o Anual nas telas de compra; ligue depois da do backend
NEXT_PUBLIC_SUPPORT_WHATSAPP=...
NEXT_PUBLIC_WHATSAPP_CONTACT_URL=...
NEXT_PUBLIC_META_PIXEL_ID=2166081767603206          # vazia também usa este ID; "off" desliga
```

Saem: `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

## 3. Cópia do banco e das fotos

Tudo roda no **console do serviço `backend`** no EasyPanel: a imagem tem `pg_dump`, `psql`, o CLI do Prisma e o script das fotos. As conexões vão por variáveis de ambiente do serviço (nunca digitadas no comando, para não ficarem no histórico):

- `ORIGEM_DB_URL`: Supabase cloud pelo **Session pooler** (Connect → Session pooler): `postgresql://postgres.<projeto>:<senha>@aws-1-us-east-1.pooler.supabase.com:5432/postgres`, **sem nada depois de `/postgres`**. No ensaio, dois formatos falharam: a conexão direta (`db.<projeto>.supabase.co`) é só IPv6 e dá ENETUNREACH no contêiner; o Transaction pooler (porta 6543, `?pgbouncer=true`) não serve para `pg_dump` e o `psql` recusa o parâmetro.
- `DESTINO_DB_URL`: o mesmo valor do `DATABASE_URL`.
- `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`: do projeto no cloud, para baixar as fotos.

```sh
# 1) Banco: schema public inteiro + senhas, e-mails confirmados e contas Google (para um schema à parte)
sh prisma/migracao/copiar-banco.sh                 # destino vazio
sh prisma/migracao/copiar-banco.sh --substituir    # só no ensaio: APAGA o public do destino antes

# 2) Migrações novas (users.google_sub, auth_codigos, regras de auth_provider)
npx prisma migrate deploy

# 3) Senhas, e-mails confirmados e contas Google para public.users (mostra o que mudou)
psql "$DESTINO_DB_URL" -X -f prisma/migracao/senhas-e-google.sql

# 4) Fotos: copia os buckets para /data/uploads (repetível: só copia o que falta)
node dist/scripts/migrar-fotos.js

# 5) Links das fotos no banco: primeiro a simulação, depois de verdade
node dist/scripts/migrar-fotos.js --reescrever-urls
node dist/scripts/migrar-fotos.js --reescrever-urls --aplicar
```

O que conferir em cada passo:

- **1:** a tabela de contagens no fim (origem × destino) sai toda `ok`. Com o site no ar, a origem pode mudar no meio; no ensaio, uma diferença pequena em tabelas que recebem dados o tempo todo é esperada. Na virada, com o Render suspenso, não.
- **3:** "sem senha nem Google" deve ser perto de zero (são contas que entram só criando senha em "Esqueci minha senha"). A lista de contas Google sem usuário deve vir vazia.
- **4:** nenhuma linha `ERRO` ou `FORA DO PADRÃO`.
- **5:** a simulação mostra quantas linhas mudam; depois de aplicar, nenhum aviso `AINDA no Supabase`.

## 4. Ensaio (repita até sair limpo)

> **Ensaio de 2026-12-12** (projeto `easyagenda`, domínios `*.5zcoxx.easypanel.host`): todos os passos saíram limpos depois de duas correções no código, a do stub (`$`) e a migração `20261212130000_pending_registrations_colunas` (a tabela de produção não tinha `status`, e o cadastro novo quebraria). Resultado: contagens iguais; 4 usuários com senha, 3 só Google, 3 sem nenhum dos dois (contas já apagadas no Supabase, que hoje também não entram); 9 fotos; 5 links trocados.

Com o banco copiado, usando domínios de teste (por exemplo `novo.easyagendamais.com.br` e `api-novo.easyagendamais.com.br`, ou os do sslip.io), e com `BACKEND_URL`, `FRONTEND_URL` e `NEXT_PUBLIC_APP_URL` apontando para eles.

**Antes de subir o backend do ensaio**, isole-o do mundo real. O banco é uma cópia do de produção, e qualquer ação dele cai em clientes e contas de verdade:

- `DISABLE_CRON=true`: desliga lembretes, expirações, troca de plano, recebimentos e sincronização do Google Agenda, e também impede que o backend do ensaio aponte os webhooks do WhatsApp para si.
- Sem `EVOLUTION_API_*` (WhatsApp) e sem as chaves do Asaas, Mercado Pago e InfinitePay (ou com as de sandbox).
- E-mail: o contêiner roda em modo produção, então sem `RESEND_API_KEY` nenhum e-mail sai (e as telas avisam a falha). Para testar confirmação e "esqueci a senha", use a chave do Resend e faça os testes só com os seus endereços.

- [ ] Login com e-mail e senha de um usuário **antigo** (prova que os hashes vieram)
- [ ] Login com Google de um usuário antigo (com a URI de teste cadastrada no Google)
- [ ] Cadastro novo, confirmação pelo link, chegada ao pagamento ou ao painel
- [ ] "Esqueci a senha", link, senha nova, login
- [ ] Página pública `/agendar/:slug` com logo, capa e galeria carregando de `api-novo.../arquivos/publico/...`
- [ ] Foto de cliente: ver, enviar e apagar
- [ ] Enviar logo nova na página pública e ver aparecer
- [ ] Painel admin
- [ ] Reiniciar o `backend` (redeploy) e conferir que as fotos continuam lá (prova que o volume está montado)

## 5. Dia da virada (janela de manutenção, ~1 a 2 h, de madrugada)

1. Avise os clientes antes: todo mundo precisa entrar de novo uma vez, e pode haver alguns minutos fora do ar.
2. **Congele as escritas:** suspenda o backend no Render.
3. Passos 1 a 5 da seção 3 num banco **limpo**. Contagens todas `ok`.
4. Troque as URLs de ensaio pelas definitivas nas variáveis. Tire o `DISABLE_CRON` e recoloque `EVOLUTION_API_*`, `RESEND_API_KEY` e as chaves de pagamento. **Rebuild do frontend.** O EasyPanel só refaz o build quando o commit muda: mudar só as variáveis e clicar em Implantar reaproveita a imagem antiga (o deploy leva 1 a 2 segundos). Para as `NEXT_PUBLIC_*` novas entrarem, mande um commit novo para a branch do serviço.
5. DNS: `www` e `api` → IP da VPS (TTL baixado para 300 s um dia antes). Espere o EasyPanel emitir o HTTPS. Se os domínios foram cadastrados no EasyPanel antes de o DNS apontar para a VPS, o primeiro pedido ao Let's Encrypt falhou e o Traefik não tenta de novo sozinho (fica o certificado provisório "Easypanel"): remova e cadastre o domínio de novo, e o certificado sai em menos de um minuto.
6. Lista da seção 4 de novo, agora nos domínios reais.
7. Confira os painéis externos: como o domínio é o mesmo, os webhooks continuam valendo, mas veja se o Asaas e o Mercado Pago entregaram os avisos (o Asaas reenvia a fila pausada).
8. Tire os domínios da Vercel e do Render. **Pause** o projeto do Supabase cloud (não apague).

**Volta atrás:** aponte o DNS de volta, reative o Render e despause o Supabase. O que entrou na VPS depois da virada fica só lá e precisa ser reconciliado à mão. Decida rápido, na primeira hora. Os links de confirmação mandados pela VPS deixam de valer na volta (eram do login novo).

## 6. Depois: o que o Supabase fazia por você

- **Backup:** bancos pelo backend e fotos pelo EasyPanel, com destino no Backblaze B2. Horários, retenção e restauração: seção "Backup" do `DEPLOY.md`.
- **Monitoramento:** um uptime externo (UptimeRobot, Better Stack) em `https://api.easyagendamais.com.br/health` e no site.
- **E-mail:** SPF e DKIM do domínio conferidos no Resend antes da virada (os e-mails de login agora saem por ele).
- **Segurança:** Postgres sem porta pública; acesso à VPS só com chave SSH.
- Limpeza (etapa 9 do plano), com a virada estável: tirar o pacote `@supabase/supabase-js` e as variáveis `SUPABASE_*`, apagar o schema `migracao_supabase` (tem os hashes copiados), atualizar o `DEPLOY.md` e o comentário do `docker-compose.yml`.

## 7. Mercado Pago: avisos do clube no cartão

O clube no cartão usa as assinaturas do Mercado Pago de cada salão. Os avisos delas chegam pelo mesmo webhook do sinal (`https://api.easyagendamais.com.br/api/v1/recebimentos/webhook/mercadopago`), mas os tópicos precisam ser ligados à mão no aplicativo do Mercado Pago (Suas integrações › aplicativo › Webhooks):

- `payment` e `order` (já usados pelo sinal);
- `subscription_preapproval` (assinatura criada, autorizada ou cancelada);
- `subscription_authorized_payment` (cada cobrança mensal da assinatura).

Sem os dois últimos, o clube no cartão continua funcionando pela rotina de hora em hora, que confere os pagamentos no Mercado Pago, mas a ativação e a renovação podem levar até uma hora.
