# Plano: login e fotos sem Supabase (Postgres puro)

Objetivo: tirar o Supabase do EasyAgenda+ para rodar na VPS com um Postgres comum. O Supabase hoje faz três papéis: banco, login (Auth) e arquivos (Storage). O banco já é Postgres puro. Este plano troca o login e os arquivos por código próprio.

Status: proposta, aguardando aprovação. Branch: `feat/auth-proprio-postgres`.

---

## 1. Como é hoje

O backend **já tem sessão própria**: depois que o Supabase confere quem é a pessoa, o backend emite um JWT de 15 min (`services/authService.ts`, `generateAccessToken`) e um refresh token guardado em `refresh_tokens`, ambos em cookie. O middleware (`middleware/auth.ts`) só valida esse JWT próprio.

O Supabase é usado só para **conferir identidade e mandar e-mails**:

| Onde | Chamada ao Supabase | Para quê |
|---|---|---|
| `authService.login` | `signInWithPassword` | conferir a senha |
| `authService.register` | `signUpForEmailVerification`, `getUserByEmail`, `resendVerificationEmail` | cadastro e e-mail de confirmação |
| `authService.verifyEmail` / `confirmSignup` | `verifyEmailToken`, `getVerifiedIdentityFromAccessToken` | confirmar o e-mail |
| `authService.oauthSessao` / `oauthCompletar` | `getVerifiedIdentityFromAccessToken` | login com Google |
| `equipe.service` (convite) | `createConfirmedUser` | criar o login da profissional |
| `businessSettingsService` | `updateUserEmailById`, `updateUserPasswordById` | trocar e-mail e senha na conta |
| `adminService` (exclusão) | `deleteUserById` | apagar o login |
| Frontend: `ForgotPasswordView`, `ResetPasswordView`, `AuthConfirmView`, `OAuthCallbackView`, `BotaoGoogle`, `lib/supabase/client.ts` | `supabase.auth.*` | esqueci a senha, redefinir, confirmar, Google |
| `clientPhotos.service`, `businessPublicPage.service` | `storage.*` | fotos de clientes e imagens da página pública |

A tabela `users` já tem o que é preciso: `password_hash` (bcrypt, 60 caracteres), `email_verified`, `email_verification_token_hash`, `email_verification_expires_at`, `auth_provider`. O backend já depende de `bcryptjs` e `jsonwebtoken`.

---

## 2. Como fica

### 2.1 Senha

- Cadastro: `bcrypt.hash(senha, 12)` em `users.password_hash`.
- Login: `bcrypt.compare`. Mesma mensagem de erro para e-mail inexistente e senha errada, e o tempo de resposta não muda quando o e-mail não existe (compara com um hash fixo).
- Conta bloqueada (`users.blocked`) e e-mail não confirmado continuam barrando o login como hoje.
- Regras de senha: as mesmas do Supabase hoje (mínimo atual do formulário), validadas com zod no backend.

### 2.2 Códigos de uso único (confirmação, recuperação, troca de e-mail)

Tabela nova `auth_codigos`:

| coluna | tipo | |
|---|---|---|
| `id` | uuid | |
| `tipo` | varchar | `confirmar_email`, `redefinir_senha`, `trocar_email` |
| `user_id` | uuid → users, cascade | em `redefinir_senha` e `trocar_email`; vazio em `confirmar_email`, porque o cadastro só vira usuário depois da confirmação (até lá fica em `pending_registrations`) |
| `email` | varchar | `confirmar_email`: o e-mail do cadastro; `trocar_email`: o endereço novo |
| `token_hash` | char(64) | SHA-256 do código; o código em si nunca é gravado |
| `expira_em` | timestamptz | confirmação 24 h, senha 1 h, troca de e-mail 24 h |
| `usado_em` | timestamptz | uso único |
| `criado_em` | timestamptz | |

- O código: 32 bytes aleatórios (`crypto.randomBytes`), em base64url, só no link do e-mail.
- Gerar um código novo do mesmo tipo invalida os anteriores do usuário.
- Ao redefinir a senha: todos os refresh tokens do usuário são revogados (derruba as sessões abertas).
- As colunas antigas `email_verification_token_hash` e `email_verification_expires_at` ficam sem uso; saem numa migração posterior.

### 2.3 Endpoints novos (backend, `/api/v1/auth`)

| Método | Rota | O que faz |
|---|---|---|
| POST | `/register` | (existe) passa a criar o usuário direto no banco e mandar o e-mail de confirmação |
| POST | `/login` | (existe) passa a conferir a senha com bcrypt |
| POST | `/confirmar-email` | recebe o código, marca `email_verified`, abre a sessão |
| POST | `/reenviar-confirmacao` | (substitui `/resend-verification`) |
| POST | `/esqueci-senha` | manda o link; responde igual exista ou não o e-mail |
| POST | `/redefinir-senha` | código + senha nova; revoga as sessões |
| GET | `/google` | redireciona para o Google |
| GET | `/google/callback` | volta do Google, abre a sessão, redireciona ao frontend |

Saem: `/verify-email-session`, `/confirm`, `/oauth/sessao`, `/oauth/completar` (eram o elo com a sessão do Supabase). `/oauth/completar` (completar cadastro de quem entrou com Google pela primeira vez) é refeito sobre a sessão própria.

Limites de tentativa (`express-rate-limit`): login, esqueci-senha, reenviar-confirmação e redefinir-senha, por IP e por e-mail.

### 2.4 Login com Google (OAuth feito pelo backend)

1. `GET /auth/google`: gera `state` e `code_verifier` (PKCE) aleatórios, guarda em cookie `httpOnly` de 10 min, redireciona para `accounts.google.com` com escopo `openid email profile`.
2. `GET /auth/google/callback`: confere o `state`, troca o `code` no endpoint de token do Google, valida o `id_token` (assinatura pelas chaves públicas do Google, `aud` = nosso client id, `iss`, `exp`) e exige `email_verified`.
3. Acha o usuário por `google_sub`; se não houver, por e-mail (e grava o `google_sub`); se não houver nenhum, manda para a tela de completar cadastro, como hoje.
4. Abre a sessão própria e redireciona para o painel.

Coluna nova `users.google_sub` (varchar, única). Cliente OAuth: o mesmo do Google Agenda (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), com a nova URL de retorno `https://api.easyagendamais.com.br/api/v1/auth/google/callback` cadastrada no Google Cloud Console. Validação do `id_token`: sem biblioteca. Ele vem direto do endpoint de token do Google, por HTTPS e com o segredo do cliente; nesse caso o OpenID Connect (seção 3.1.3.7) dispensa conferir a assinatura. São conferidos `iss`, `aud`/`azp`, `exp`, `nonce` e `email_verified`.

### 2.5 E-mails

Todos saem pelo `emailService` do backend: Resend pela API (`RESEND_API_KEY`, `RESEND_FROM`) e, sem ele, SMTP. Modelos novos no código, em português e com a marca:

- Confirme seu e-mail (já existe `sendAccountVerificationEmail`, reaproveitado)
- Redefinir senha
- Confirmar novo e-mail (troca de e-mail na conta)

### 2.6 Telas do frontend

| Tela | Muda para |
|---|---|
| `BotaoGoogle` | link para `/api/v1/auth/google` |
| `OAuthCallbackView` | sai (o backend já volta logado); fica só a tela de completar cadastro |
| `ForgotPasswordView` | `POST /auth/esqueci-senha` |
| `ResetPasswordView` | lê o código da URL, `POST /auth/redefinir-senha` |
| `AuthConfirmView` / `EmailVerificationView` | lê o código da URL, `POST /auth/confirmar-email` |
| `AuthContext` | sem `supabase.auth`; só a sessão do backend (já é assim no essencial) |
| `lib/supabase/client.ts` | sai, junto com `@supabase/supabase-js` |

O CSP do `next.config.js` perde o domínio do Supabase.

### 2.7 Fotos (Storage)

- Pasta no servidor: `UPLOAD_DIR` (na VPS, um volume do EasyPanel montado no backend, por exemplo `/data/uploads`).
- Fotos públicas (logo, capa, galeria, foto da profissional): servidas pelo backend em `GET /api/v1/arquivos/publico/...`, com cache longo. O banco guarda a URL dessa rota.
- Fotos de clientes (privadas): servidas só com sessão válida e do mesmo negócio, por um link assinado com validade curta (HMAC com chave própria), no lugar do `createSignedUrls` do Supabase.
- Mesmas validações de hoje (tipo e tamanho), e nomes de arquivo gerados pelo servidor.
- Backup: o volume entra no backup diário junto com o banco.

---

## 3. Migração dos dados (no dia da virada)

1. Dump do schema `public` do Supabase cloud para o Postgres da VPS (tabelas do sistema, sem `auth` e `storage`).
2. Senhas: `update users set password_hash = au.encrypted_password from auth.users au where users.supabase_user_id = au.id` (feito com o dump de `auth.users` carregado numa tabela temporária). Os hashes do Supabase são bcrypt (`$2a$`), lidos pelo `bcryptjs`: **ninguém troca de senha**.
3. Google: `google_sub` vem de `auth.identities` (`provider = 'google'`, campo `provider_id`).
4. `email_verified` vem de `auth.users.email_confirmed_at`.
5. Arquivos: `src/scripts/migrar-fotos.ts` copia `professional-photos` e `client-photos` para o `UPLOAD_DIR` (pode rodar antes, e de novo no dia: só copia o que falta). Com `--reescrever-urls --aplicar`, troca os links públicos no banco (`businesses.logo_url`, `cover_url`, `gallery_photos`, `professionals.photo`, `depoimentos.logo_url`) e avisa se sobrou algum link do Supabase. O `barber-photos` era o bucket antigo, de testes, e já foi abandonado na migração `20260917150000`; não é copiado.
6. As migrações do Prisma que mencionam `auth.*`/`storage.*` (RLS, políticas de storage) precisam rodar num Postgres sem esses schemas: uma migração nova remove as dependências, e o Postgres da VPS recebe um stub mínimo (como `prisma/local/supabase-stub.sql` já faz no ambiente local) só para o histórico de migrações aplicar.

Como todo mundo entra com a mesma senha, a única coisa que o usuário percebe é ter que entrar de novo uma vez.

---

## 4. Ordem de implementação

Cada etapa num commit, com testes, sem quebrar a produção atual (que segue no Supabase até a virada).

1. **Migração do banco**: `auth_codigos`, `users.google_sub`. Nada de remoção ainda.
2. **Serviço de senha e códigos** (`authProprioService`): hash, comparação, gerar/consumir código. Testes unitários.
3. **Login, cadastro, confirmação, esqueci/redefinir senha** no backend + e-mails. Testes de rota (supertest).
4. **Google OAuth** no backend. Testes com o Google simulado.
5. **Conta, convite da profissional, exclusão no admin** sem Supabase.
6. **Frontend**: as 6 telas, sem `@supabase/supabase-js`. Testes das telas.
7. **Arquivos**: serviço de upload/leitura, rotas, troca nos dois módulos. Testes.
8. **Script de migração** (senhas, Google, e-mail confirmado, arquivos, URLs) e ensaio completo na VPS com uma cópia do banco.
9. **Limpeza**: remover `supabaseAuthService.ts`, `@supabase/supabase-js` do backend, variáveis `SUPABASE_*`, colunas antigas. O código saiu antes da virada; as colunas e o schema `migracao_supabase` só depois dela (ver seção 6).

Uma chave para ligar/desligar (`AUTH_PROVIDER=proprio|supabase`) **não** está no plano: mantê-los lado a lado dobraria o código e os testes. A troca é de uma vez, no dia da virada, depois do ensaio.

---

## 5. Riscos e cuidados

- **Segurança do login passa a ser nossa**: limites de tentativa, códigos com hash e uso único, sem revelar se o e-mail existe, revogar sessões ao trocar a senha, PKCE e `state` no Google. Cada item tem teste.
- **Entrega de e-mail**: depende do Resend; o domínio já está verificado lá. Conferir SPF/DKIM antes da virada.
- **Ninguém perde a senha**, mas é preciso conferir no ensaio que um usuário antigo entra com a senha de hoje e que um usuário do Google entra pelo Google.
- **Volta atrás**: até a limpeza (etapa 9), o Supabase cloud segue pausado e intacto.

---

## 6. Decisões tomadas na implementação

- **Etapa 3 (login, cadastro, confirmação, senha):**
  - O provedor gravado em `users.auth_provider` e em `pending_registrations.auth_provider` para conta com senha é `senha`. Contas que já existiam mantêm o valor que tinham (`supabase` ou `google`).
  - O login responde igual para e-mail inexistente, senha errada e marcador antigo `supabase:` no lugar da senha. A única exceção, como já era antes, é a conta só do Google sem senha, que recebe a explicação `CONTA_GOOGLE`.
  - Cadastro pendente com a senha certa recebe `EMAIL_NOT_VERIFIED` (403), como no Supabase.
  - "Esqueci a senha" responde antes de procurar a conta e de mandar o e-mail, para o tempo não revelar se a conta existe.
  - Redefinir a senha marca o e-mail como confirmado: quem usou o link provou que é dono da caixa.
  - Senha nova tem no máximo 72 bytes, o limite que o bcrypt lê.
  - Limites de tentativa: login 30 por IP e 10 por e-mail a cada 15 min; pedidos que mandam e-mail 10 por IP em 15 min e 3 por e-mail por hora; uso de código 20 por IP em 15 min; cadastro 10 por IP por hora. Reenvio da confirmação: no máximo um por minuto para o mesmo cadastro.
  - As rotas antigas do Supabase (`/verify-email`, `/verify-email-session`, `/confirm`, `/oauth/*`) continuam no ar até a etapa 6, que troca as telas. `/resend-verification` já usa o fluxo novo.
- **Risco aceito, que já existia:** enquanto o cadastro não é confirmado, um novo cadastro com o mesmo e-mail substitui os dados e a senha do pendente. Ele só vira conta se o dono da caixa clicar no link, e o e-mail mostra o nome do negócio cadastrado.
- **Etapa 4 (Google):**
  - As telas falam com a API pelo BFF do Next (`/api/auth/...`), que grava os cookies da sessão no domínio do site. Por isso o backend só responde JSON e não guarda estado, e o BFF faz os redirecionamentos:
    - `POST /auth/google/inicio` devolve a URL do Google e o "fluxo" selado (state, nonce e verificador do PKCE, com HMAC do `JWT_SECRET`, válido por 10 min). O BFF guarda o fluxo num cookie `httpOnly` e manda a pessoa ao Google.
    - O Google volta para o BFF (`/api/auth/google/callback`), que manda fluxo, `state` e `code` para `POST /auth/google/callback`. A resposta é a sessão, ou a "identidade" selada (30 min) de quem ainda não tem conta.
    - `POST /auth/google/cadastro` e `POST /auth/google/completar` recebem essa identidade, que o BFF guarda em outro cookie `httpOnly`.
  - Conta achada pelo e-mail ganha o `google_sub` na hora. Uma conta já ligada a outra conta Google é recusada (`GOOGLE_OUTRA_CONTA`).
  - URL de retorno: `GOOGLE_LOGIN_REDIRECT_URI` ou, sem ela, `FRONTEND_URL` + `/api/auth/google/callback`. Precisa estar cadastrada no Google Cloud Console.
- **IP de quem pede:** pelo BFF, a conexão chega ao backend sempre do servidor do site. O BFF manda o IP da pessoa em `x-cliente-ip`, junto com `x-bff-segredo` (variável `BFF_SHARED_SECRET`, com 32 caracteres ou mais, igual nos dois serviços). O backend só confia nesse IP quando o segredo confere; sem ele, vale o IP da conexão. Isso vale para os limites do login e também para o limite geral da API, que antes contava todos os pedidos vindos do site como um IP só.
- **Etapa 5 (conta, convite, admin):**
  - Troca de senha na conta: confere a senha atual no banco. Conta só do Google não tem senha atual; cria uma em `Esqueci minha senha`.
  - Troca de e-mail na conta: continua valendo na hora, sem confirmar o endereço novo, como já era (o Supabase era chamado com `email_confirm: true`). Confirmar o endereço novo, com o código `trocar_email` que a tabela já aceita, fica como melhoria separada, porque muda a tela.
  - Convite da profissional: a senha escolhida vai com bcrypt para `users.password_hash`, com provedor `senha`.
  - Exclusão definitiva no admin: não há mais identidade fora do banco. O campo `identidadesNaoApagadas` segue na resposta, sempre 0, até a tela do admin deixar de lê-lo.
- **Etapa 6 (telas do site):**
  - O site não usa mais o cliente do Supabase: saíram `lib/supabase/` e o pacote `@supabase/supabase-js`, e o CSP não libera mais o domínio do Supabase.
  - Rotas do BFF novas: `/api/auth/confirmar-email`, `reenviar-confirmacao`, `esqueci-senha` e `redefinir-senha` (repassam o corpo e gravam a sessão quando ela vem), mais `/api/auth/google` (vai ao Google), `google/callback` (volta do Google), `google/cadastro` e `google/completar`.
    - Os selos do Google ficam em cookies `httpOnly` com path `/api/auth/google`. Em `google/completar`, a identidade vem só do cookie; o corpo não escolhe de quem é a conta.
    - O BFF só segue uma URL de `https://accounts.google.com/`. A volta para o site usa a URL configurada (`NEXT_PUBLIC_APP_URL` ou `FRONTEND_URL`), não a origem do pedido, que atrás do proxy pode ser o endereço interno do container.
  - O link de confirmação abre `/verificar-email?token=`: a tela confirma, a sessão já sai aberta, e a pessoa segue para o pagamento ou o painel. O endereço antigo `/auth/confirm` redireciona para ela.
    - `/verificar-email` passou a ser página pública. Antes, o 401 do `/auth/me` no carregamento podia mandar a pessoa ao login no meio da confirmação.
  - Redefinir a senha: a tela lê `codigo` da URL e tira o código da barra de endereço. Um erro de senha mantém o formulário; só um código vencido pede link novo.
  - O BFF manda o IP de quem usa o site (`x-real-ip` do proxy, ou o último item do `x-forwarded-for`) em todas as chamadas ao backend, inclusive pelo proxy geral `/api/*`. Os cabeçalhos que o navegador mandar com esses nomes são descartados.
  - Saíram do backend as rotas antigas do Supabase Auth: `/verify-email`, `/verify-email-session`, `/confirm`, `/resend-verification` e `/oauth/*`, com os esquemas delas. O `supabaseAuthService.ts` fica até a etapa 7, porque as fotos ainda usam o cliente admin dele.
  - Testes locais do site com Node 25 ou mais novo: usar `NODE_OPTIONS=--no-experimental-webstorage`, porque o `localStorage` do próprio Node atrapalha o jsdom. O projeto roda em Node 20, onde isso não acontece.
- **Etapa 7 (fotos):**
  - Módulo `modules/arquivos`: grava em `UPLOAD_DIR/publico` e `UPLOAD_DIR/clientes`, com os mesmos caminhos dos buckets, e escreve num temporário antes de renomear (nunca fica arquivo pela metade).
  - Rotas `GET /api/v1/arquivos/publico/*` (cache de um ano: cada envio ganha nome novo) e `GET /api/v1/arquivos/clientes/*?exp=&sig=` (HMAC com o `JWT_SECRET`, válido por 10 minutos). Ficam antes do limitador global da API, porque uma vitrine carrega várias imagens.
    - A foto de cliente é aberta num `<img>` do site, que fica em outro domínio e não manda o cookie da sessão para a API. Por isso vale só a assinatura, como era o link assinado do Supabase. Link inválido ou vencido responde 404.
    - Resposta com o tipo pela extensão, `nosniff` e CSP `sandbox`. Caminho só com letras, números, `.`, `-` e `_`, sem `..`, e extensão jpg, jpeg, png ou webp.
  - Envio: além do tamanho, o tipo é conferido pelos primeiros bytes. Agora é o nosso domínio que entrega o arquivo: um HTML enviado como "image/png" é recusado.
  - Os links guardados no banco são absolutos (as telas validam como URL): `ARQUIVOS_URL_BASE` ou `BACKEND_URL` + `/api/v1/arquivos`. Sem nenhum dos dois em produção, o envio falha antes de gravar.
  - Apagar foto de cliente: primeiro o registro, depois o arquivo. Se o disco falhar, sobra um arquivo sem link, nunca um link sem arquivo.
  - Imagem Docker: `UPLOAD_DIR=/data/uploads`, com a pasta criada já com o dono `appuser`. O volume tem de ser montado no EasyPanel; não há `VOLUME` anônimo, que poderia ser trocado num novo deploy e levar as fotos junto.
  - Saiu do backend o `supabaseAuthService.ts`. O pacote `@supabase/supabase-js` ainda é usado por `seedSystemUsers.ts` e `migrate-legacy-users-to-supabase.ts` (etapa 9).
- **Etapa 8 (scripts da migração):** roteiro completo em `docs/deploy-easypanel.md`, seção 3.
  - `prisma/migracao/copiar-banco.sh`: `pg_dump` do schema `public` (sem dono e sem GRANTs) e restore num banco vazio, depois do stub do Supabase (`prisma/local/supabase-stub.sql`, agora com `auth.jwt()`, `auth.role()` e o papel `service_role`). De `auth.users` e `auth.identities`, só id, e-mail, hash, data da confirmação e conta Google, para o schema `migracao_supabase`. Confere a versão do Postgres e compara as contagens. O dump e os CSVs (com hashes) ficam numa pasta temporária apagada no fim.
  - `prisma/migracao/senhas-e-google.sql`: roda depois do `prisma migrate deploy`, pode rodar de novo. A senha do Supabase vale sobre a de `users` (era ele quem guardava a senha em uso); sem ligação pelo id, só pelo e-mail e só para quem não tem senha própria. E-mail confirmado nunca é desconfirmado. Cadastros pendentes recebem a senha escolhida, para confirmarem com um link novo. No fim, mostra quem ficou sem senha nem Google.
  - **Bug achado aqui:** as regras antigas de `auth_provider` (`migration_v16`: só `'supabase'`) barrariam o cadastro novo (`'senha'`) e o do Google. A migração `20261212120000_auth_proprio`, que ainda não foi aplicada em lugar nenhum, passou a trocar essas regras por uma com os valores atuais e antigos (`NOT VALID`). Os testes não pegavam porque simulam o banco.
  - A imagem do backend ganhou o cliente do Postgres 17, e o CLI do Prisma passou para `dependencies`: tudo roda pelo console do contêiner no EasyPanel.
  - Ensaio com `DISABLE_CRON=true` e sem as chaves de WhatsApp e pagamentos: o banco é cópia do de produção.
  - **Ensaio de 2026-12-12 na VPS:** todos os passos limpos depois de duas correções. O stub tinha `# Plano: login e fotos sem Supabase (Postgres puro)

Objetivo: tirar o Supabase do EasyAgenda+ para rodar na VPS com um Postgres comum. O Supabase hoje faz três papéis: banco, login (Auth) e arquivos (Storage). O banco já é Postgres puro. Este plano troca o login e os arquivos por código próprio.

Status: proposta, aguardando aprovação. Branch: `feat/auth-proprio-postgres`.

---

## 1. Como é hoje

O backend **já tem sessão própria**: depois que o Supabase confere quem é a pessoa, o backend emite um JWT de 15 min (`services/authService.ts`, `generateAccessToken`) e um refresh token guardado em `refresh_tokens`, ambos em cookie. O middleware (`middleware/auth.ts`) só valida esse JWT próprio.

O Supabase é usado só para **conferir identidade e mandar e-mails**:

| Onde | Chamada ao Supabase | Para quê |
|---|---|---|
| `authService.login` | `signInWithPassword` | conferir a senha |
| `authService.register` | `signUpForEmailVerification`, `getUserByEmail`, `resendVerificationEmail` | cadastro e e-mail de confirmação |
| `authService.verifyEmail` / `confirmSignup` | `verifyEmailToken`, `getVerifiedIdentityFromAccessToken` | confirmar o e-mail |
| `authService.oauthSessao` / `oauthCompletar` | `getVerifiedIdentityFromAccessToken` | login com Google |
| `equipe.service` (convite) | `createConfirmedUser` | criar o login da profissional |
| `businessSettingsService` | `updateUserEmailById`, `updateUserPasswordById` | trocar e-mail e senha na conta |
| `adminService` (exclusão) | `deleteUserById` | apagar o login |
| Frontend: `ForgotPasswordView`, `ResetPasswordView`, `AuthConfirmView`, `OAuthCallbackView`, `BotaoGoogle`, `lib/supabase/client.ts` | `supabase.auth.*` | esqueci a senha, redefinir, confirmar, Google |
| `clientPhotos.service`, `businessPublicPage.service` | `storage.*` | fotos de clientes e imagens da página pública |

A tabela `users` já tem o que é preciso: `password_hash` (bcrypt, 60 caracteres), `email_verified`, `email_verification_token_hash`, `email_verification_expires_at`, `auth_provider`. O backend já depende de `bcryptjs` e `jsonwebtoken`.

---

## 2. Como fica

### 2.1 Senha

- Cadastro: `bcrypt.hash(senha, 12)` em `users.password_hash`.
- Login: `bcrypt.compare`. Mesma mensagem de erro para e-mail inexistente e senha errada, e o tempo de resposta não muda quando o e-mail não existe (compara com um hash fixo).
- Conta bloqueada (`users.blocked`) e e-mail não confirmado continuam barrando o login como hoje.
- Regras de senha: as mesmas do Supabase hoje (mínimo atual do formulário), validadas com zod no backend.

### 2.2 Códigos de uso único (confirmação, recuperação, troca de e-mail)

Tabela nova `auth_codigos`:

| coluna | tipo | |
|---|---|---|
| `id` | uuid | |
| `tipo` | varchar | `confirmar_email`, `redefinir_senha`, `trocar_email` |
| `user_id` | uuid → users, cascade | em `redefinir_senha` e `trocar_email`; vazio em `confirmar_email`, porque o cadastro só vira usuário depois da confirmação (até lá fica em `pending_registrations`) |
| `email` | varchar | `confirmar_email`: o e-mail do cadastro; `trocar_email`: o endereço novo |
| `token_hash` | char(64) | SHA-256 do código; o código em si nunca é gravado |
| `expira_em` | timestamptz | confirmação 24 h, senha 1 h, troca de e-mail 24 h |
| `usado_em` | timestamptz | uso único |
| `criado_em` | timestamptz | |

- O código: 32 bytes aleatórios (`crypto.randomBytes`), em base64url, só no link do e-mail.
- Gerar um código novo do mesmo tipo invalida os anteriores do usuário.
- Ao redefinir a senha: todos os refresh tokens do usuário são revogados (derruba as sessões abertas).
- As colunas antigas `email_verification_token_hash` e `email_verification_expires_at` ficam sem uso; saem numa migração posterior.

### 2.3 Endpoints novos (backend, `/api/v1/auth`)

| Método | Rota | O que faz |
|---|---|---|
| POST | `/register` | (existe) passa a criar o usuário direto no banco e mandar o e-mail de confirmação |
| POST | `/login` | (existe) passa a conferir a senha com bcrypt |
| POST | `/confirmar-email` | recebe o código, marca `email_verified`, abre a sessão |
| POST | `/reenviar-confirmacao` | (substitui `/resend-verification`) |
| POST | `/esqueci-senha` | manda o link; responde igual exista ou não o e-mail |
| POST | `/redefinir-senha` | código + senha nova; revoga as sessões |
| GET | `/google` | redireciona para o Google |
| GET | `/google/callback` | volta do Google, abre a sessão, redireciona ao frontend |

Saem: `/verify-email-session`, `/confirm`, `/oauth/sessao`, `/oauth/completar` (eram o elo com a sessão do Supabase). `/oauth/completar` (completar cadastro de quem entrou com Google pela primeira vez) é refeito sobre a sessão própria.

Limites de tentativa (`express-rate-limit`): login, esqueci-senha, reenviar-confirmação e redefinir-senha, por IP e por e-mail.

### 2.4 Login com Google (OAuth feito pelo backend)

1. `GET /auth/google`: gera `state` e `code_verifier` (PKCE) aleatórios, guarda em cookie `httpOnly` de 10 min, redireciona para `accounts.google.com` com escopo `openid email profile`.
2. `GET /auth/google/callback`: confere o `state`, troca o `code` no endpoint de token do Google, valida o `id_token` (assinatura pelas chaves públicas do Google, `aud` = nosso client id, `iss`, `exp`) e exige `email_verified`.
3. Acha o usuário por `google_sub`; se não houver, por e-mail (e grava o `google_sub`); se não houver nenhum, manda para a tela de completar cadastro, como hoje.
4. Abre a sessão própria e redireciona para o painel.

Coluna nova `users.google_sub` (varchar, única). Cliente OAuth: o mesmo do Google Agenda (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), com a nova URL de retorno `https://api.easyagendamais.com.br/api/v1/auth/google/callback` cadastrada no Google Cloud Console. Validação do `id_token`: sem biblioteca. Ele vem direto do endpoint de token do Google, por HTTPS e com o segredo do cliente; nesse caso o OpenID Connect (seção 3.1.3.7) dispensa conferir a assinatura. São conferidos `iss`, `aud`/`azp`, `exp`, `nonce` e `email_verified`.

### 2.5 E-mails

Todos saem pelo `emailService` do backend: Resend pela API (`RESEND_API_KEY`, `RESEND_FROM`) e, sem ele, SMTP. Modelos novos no código, em português e com a marca:

- Confirme seu e-mail (já existe `sendAccountVerificationEmail`, reaproveitado)
- Redefinir senha
- Confirmar novo e-mail (troca de e-mail na conta)

### 2.6 Telas do frontend

| Tela | Muda para |
|---|---|
| `BotaoGoogle` | link para `/api/v1/auth/google` |
| `OAuthCallbackView` | sai (o backend já volta logado); fica só a tela de completar cadastro |
| `ForgotPasswordView` | `POST /auth/esqueci-senha` |
| `ResetPasswordView` | lê o código da URL, `POST /auth/redefinir-senha` |
| `AuthConfirmView` / `EmailVerificationView` | lê o código da URL, `POST /auth/confirmar-email` |
| `AuthContext` | sem `supabase.auth`; só a sessão do backend (já é assim no essencial) |
| `lib/supabase/client.ts` | sai, junto com `@supabase/supabase-js` |

O CSP do `next.config.js` perde o domínio do Supabase.

### 2.7 Fotos (Storage)

- Pasta no servidor: `UPLOAD_DIR` (na VPS, um volume do EasyPanel montado no backend, por exemplo `/data/uploads`).
- Fotos públicas (logo, capa, galeria, foto da profissional): servidas pelo backend em `GET /api/v1/arquivos/publico/...`, com cache longo. O banco guarda a URL dessa rota.
- Fotos de clientes (privadas): servidas só com sessão válida e do mesmo negócio, por um link assinado com validade curta (HMAC com chave própria), no lugar do `createSignedUrls` do Supabase.
- Mesmas validações de hoje (tipo e tamanho), e nomes de arquivo gerados pelo servidor.
- Backup: o volume entra no backup diário junto com o banco.

---

## 3. Migração dos dados (no dia da virada)

1. Dump do schema `public` do Supabase cloud para o Postgres da VPS (tabelas do sistema, sem `auth` e `storage`).
2. Senhas: `update users set password_hash = au.encrypted_password from auth.users au where users.supabase_user_id = au.id` (feito com o dump de `auth.users` carregado numa tabela temporária). Os hashes do Supabase são bcrypt (`$2a$`), lidos pelo `bcryptjs`: **ninguém troca de senha**.
3. Google: `google_sub` vem de `auth.identities` (`provider = 'google'`, campo `provider_id`).
4. `email_verified` vem de `auth.users.email_confirmed_at`.
5. Arquivos: `src/scripts/migrar-fotos.ts` copia `professional-photos` e `client-photos` para o `UPLOAD_DIR` (pode rodar antes, e de novo no dia: só copia o que falta). Com `--reescrever-urls --aplicar`, troca os links públicos no banco (`businesses.logo_url`, `cover_url`, `gallery_photos`, `professionals.photo`, `depoimentos.logo_url`) e avisa se sobrou algum link do Supabase. O `barber-photos` era o bucket antigo, de testes, e já foi abandonado na migração `20260917150000`; não é copiado.
6. As migrações do Prisma que mencionam `auth.*`/`storage.*` (RLS, políticas de storage) precisam rodar num Postgres sem esses schemas: uma migração nova remove as dependências, e o Postgres da VPS recebe um stub mínimo (como `prisma/local/supabase-stub.sql` já faz no ambiente local) só para o histórico de migrações aplicar.

Como todo mundo entra com a mesma senha, a única coisa que o usuário percebe é ter que entrar de novo uma vez.

---

## 4. Ordem de implementação

Cada etapa num commit, com testes, sem quebrar a produção atual (que segue no Supabase até a virada).

1. **Migração do banco**: `auth_codigos`, `users.google_sub`. Nada de remoção ainda.
2. **Serviço de senha e códigos** (`authProprioService`): hash, comparação, gerar/consumir código. Testes unitários.
3. **Login, cadastro, confirmação, esqueci/redefinir senha** no backend + e-mails. Testes de rota (supertest).
4. **Google OAuth** no backend. Testes com o Google simulado.
5. **Conta, convite da profissional, exclusão no admin** sem Supabase.
6. **Frontend**: as 6 telas, sem `@supabase/supabase-js`. Testes das telas.
7. **Arquivos**: serviço de upload/leitura, rotas, troca nos dois módulos. Testes.
8. **Script de migração** (senhas, Google, e-mail confirmado, arquivos, URLs) e ensaio completo na VPS com uma cópia do banco.
9. **Limpeza**: remover `supabaseAuthService.ts`, `@supabase/supabase-js` do backend, variáveis `SUPABASE_*`, colunas antigas. Só depois da virada estável.

Uma chave para ligar/desligar (`AUTH_PROVIDER=proprio|supabase`) **não** está no plano: mantê-los lado a lado dobraria o código e os testes. A troca é de uma vez, no dia da virada, depois do ensaio.

---

## 5. Riscos e cuidados

- **Segurança do login passa a ser nossa**: limites de tentativa, códigos com hash e uso único, sem revelar se o e-mail existe, revogar sessões ao trocar a senha, PKCE e `state` no Google. Cada item tem teste.
- **Entrega de e-mail**: depende do Resend; o domínio já está verificado lá. Conferir SPF/DKIM antes da virada.
- **Ninguém perde a senha**, mas é preciso conferir no ensaio que um usuário antigo entra com a senha de hoje e que um usuário do Google entra pelo Google.
- **Volta atrás**: até a limpeza (etapa 9), o Supabase cloud segue pausado e intacto.

---

## 6. Decisões tomadas na implementação

- **Etapa 3 (login, cadastro, confirmação, senha):**
  - O provedor gravado em `users.auth_provider` e em `pending_registrations.auth_provider` para conta com senha é `senha`. Contas que já existiam mantêm o valor que tinham (`supabase` ou `google`).
  - O login responde igual para e-mail inexistente, senha errada e marcador antigo `supabase:` no lugar da senha. A única exceção, como já era antes, é a conta só do Google sem senha, que recebe a explicação `CONTA_GOOGLE`.
  - Cadastro pendente com a senha certa recebe `EMAIL_NOT_VERIFIED` (403), como no Supabase.
  - "Esqueci a senha" responde antes de procurar a conta e de mandar o e-mail, para o tempo não revelar se a conta existe.
  - Redefinir a senha marca o e-mail como confirmado: quem usou o link provou que é dono da caixa.
  - Senha nova tem no máximo 72 bytes, o limite que o bcrypt lê.
  - Limites de tentativa: login 30 por IP e 10 por e-mail a cada 15 min; pedidos que mandam e-mail 10 por IP em 15 min e 3 por e-mail por hora; uso de código 20 por IP em 15 min; cadastro 10 por IP por hora. Reenvio da confirmação: no máximo um por minuto para o mesmo cadastro.
  - As rotas antigas do Supabase (`/verify-email`, `/verify-email-session`, `/confirm`, `/oauth/*`) continuam no ar até a etapa 6, que troca as telas. `/resend-verification` já usa o fluxo novo.
- **Risco aceito, que já existia:** enquanto o cadastro não é confirmado, um novo cadastro com o mesmo e-mail substitui os dados e a senha do pendente. Ele só vira conta se o dono da caixa clicar no link, e o e-mail mostra o nome do negócio cadastrado.
- **Etapa 4 (Google):**
  - As telas falam com a API pelo BFF do Next (`/api/auth/...`), que grava os cookies da sessão no domínio do site. Por isso o backend só responde JSON e não guarda estado, e o BFF faz os redirecionamentos:
    - `POST /auth/google/inicio` devolve a URL do Google e o "fluxo" selado (state, nonce e verificador do PKCE, com HMAC do `JWT_SECRET`, válido por 10 min). O BFF guarda o fluxo num cookie `httpOnly` e manda a pessoa ao Google.
    - O Google volta para o BFF (`/api/auth/google/callback`), que manda fluxo, `state` e `code` para `POST /auth/google/callback`. A resposta é a sessão, ou a "identidade" selada (30 min) de quem ainda não tem conta.
    - `POST /auth/google/cadastro` e `POST /auth/google/completar` recebem essa identidade, que o BFF guarda em outro cookie `httpOnly`.
  - Conta achada pelo e-mail ganha o `google_sub` na hora. Uma conta já ligada a outra conta Google é recusada (`GOOGLE_OUTRA_CONTA`).
  - URL de retorno: `GOOGLE_LOGIN_REDIRECT_URI` ou, sem ela, `FRONTEND_URL` + `/api/auth/google/callback`. Precisa estar cadastrada no Google Cloud Console.
- **IP de quem pede:** pelo BFF, a conexão chega ao backend sempre do servidor do site. O BFF manda o IP da pessoa em `x-cliente-ip`, junto com `x-bff-segredo` (variável `BFF_SHARED_SECRET`, com 32 caracteres ou mais, igual nos dois serviços). O backend só confia nesse IP quando o segredo confere; sem ele, vale o IP da conexão. Isso vale para os limites do login e também para o limite geral da API, que antes contava todos os pedidos vindos do site como um IP só.
- **Etapa 5 (conta, convite, admin):**
  - Troca de senha na conta: confere a senha atual no banco. Conta só do Google não tem senha atual; cria uma em `Esqueci minha senha`.
  - Troca de e-mail na conta: continua valendo na hora, sem confirmar o endereço novo, como já era (o Supabase era chamado com `email_confirm: true`). Confirmar o endereço novo, com o código `trocar_email` que a tabela já aceita, fica como melhoria separada, porque muda a tela.
  - Convite da profissional: a senha escolhida vai com bcrypt para `users.password_hash`, com provedor `senha`.
  - Exclusão definitiva no admin: não há mais identidade fora do banco. O campo `identidadesNaoApagadas` segue na resposta, sempre 0, até a tela do admin deixar de lê-lo.
- **Etapa 6 (telas do site):**
  - O site não usa mais o cliente do Supabase: saíram `lib/supabase/` e o pacote `@supabase/supabase-js`, e o CSP não libera mais o domínio do Supabase.
  - Rotas do BFF novas: `/api/auth/confirmar-email`, `reenviar-confirmacao`, `esqueci-senha` e `redefinir-senha` (repassam o corpo e gravam a sessão quando ela vem), mais `/api/auth/google` (vai ao Google), `google/callback` (volta do Google), `google/cadastro` e `google/completar`.
    - Os selos do Google ficam em cookies `httpOnly` com path `/api/auth/google`. Em `google/completar`, a identidade vem só do cookie; o corpo não escolhe de quem é a conta.
    - O BFF só segue uma URL de `https://accounts.google.com/`. A volta para o site usa a URL configurada (`NEXT_PUBLIC_APP_URL` ou `FRONTEND_URL`), não a origem do pedido, que atrás do proxy pode ser o endereço interno do container.
  - O link de confirmação abre `/verificar-email?token=`: a tela confirma, a sessão já sai aberta, e a pessoa segue para o pagamento ou o painel. O endereço antigo `/auth/confirm` redireciona para ela.
    - `/verificar-email` passou a ser página pública. Antes, o 401 do `/auth/me` no carregamento podia mandar a pessoa ao login no meio da confirmação.
  - Redefinir a senha: a tela lê `codigo` da URL e tira o código da barra de endereço. Um erro de senha mantém o formulário; só um código vencido pede link novo.
  - O BFF manda o IP de quem usa o site (`x-real-ip` do proxy, ou o último item do `x-forwarded-for`) em todas as chamadas ao backend, inclusive pelo proxy geral `/api/*`. Os cabeçalhos que o navegador mandar com esses nomes são descartados.
  - Saíram do backend as rotas antigas do Supabase Auth: `/verify-email`, `/verify-email-session`, `/confirm`, `/resend-verification` e `/oauth/*`, com os esquemas delas. O `supabaseAuthService.ts` fica até a etapa 7, porque as fotos ainda usam o cliente admin dele.
  - Testes locais do site com Node 25 ou mais novo: usar `NODE_OPTIONS=--no-experimental-webstorage`, porque o `localStorage` do próprio Node atrapalha o jsdom. O projeto roda em Node 20, onde isso não acontece.
- **Etapa 7 (fotos):**
  - Módulo `modules/arquivos`: grava em `UPLOAD_DIR/publico` e `UPLOAD_DIR/clientes`, com os mesmos caminhos dos buckets, e escreve num temporário antes de renomear (nunca fica arquivo pela metade).
  - Rotas `GET /api/v1/arquivos/publico/*` (cache de um ano: cada envio ganha nome novo) e `GET /api/v1/arquivos/clientes/*?exp=&sig=` (HMAC com o `JWT_SECRET`, válido por 10 minutos). Ficam antes do limitador global da API, porque uma vitrine carrega várias imagens.
    - A foto de cliente é aberta num `<img>` do site, que fica em outro domínio e não manda o cookie da sessão para a API. Por isso vale só a assinatura, como era o link assinado do Supabase. Link inválido ou vencido responde 404.
    - Resposta com o tipo pela extensão, `nosniff` e CSP `sandbox`. Caminho só com letras, números, `.`, `-` e `_`, sem `..`, e extensão jpg, jpeg, png ou webp.
  - Envio: além do tamanho, o tipo é conferido pelos primeiros bytes. Agora é o nosso domínio que entrega o arquivo: um HTML enviado como "image/png" é recusado.
  - Os links guardados no banco são absolutos (as telas validam como URL): `ARQUIVOS_URL_BASE` ou `BACKEND_URL` + `/api/v1/arquivos`. Sem nenhum dos dois em produção, o envio falha antes de gravar.
  - Apagar foto de cliente: primeiro o registro, depois o arquivo. Se o disco falhar, sobra um arquivo sem link, nunca um link sem arquivo.
  - Imagem Docker: `UPLOAD_DIR=/data/uploads`, com a pasta criada já com o dono `appuser`. O volume tem de ser montado no EasyPanel; não há `VOLUME` anônimo, que poderia ser trocado num novo deploy e levar as fotos junto.
  - Saiu do backend o `supabaseAuthService.ts`. O pacote `@supabase/supabase-js` ainda é usado por `seedSystemUsers.ts` e `migrate-legacy-users-to-supabase.ts` (etapa 9).
- **Etapa 8 (scripts da migração):** roteiro completo em `docs/deploy-easypanel.md`, seção 3.
  - `prisma/migracao/copiar-banco.sh`: `pg_dump` do schema `public` (sem dono e sem GRANTs) e restore num banco vazio, depois do stub do Supabase (`prisma/local/supabase-stub.sql`, agora com `auth.jwt()`, `auth.role()` e o papel `service_role`). De `auth.users` e `auth.identities`, só id, e-mail, hash, data da confirmação e conta Google, para o schema `migracao_supabase`. Confere a versão do Postgres e compara as contagens. O dump e os CSVs (com hashes) ficam numa pasta temporária apagada no fim.
  - `prisma/migracao/senhas-e-google.sql`: roda depois do `prisma migrate deploy`, pode rodar de novo. A senha do Supabase vale sobre a de `users` (era ele quem guardava a senha em uso); sem ligação pelo id, só pelo e-mail e só para quem não tem senha própria. E-mail confirmado nunca é desconfirmado. Cadastros pendentes recebem a senha escolhida, para confirmarem com um link novo. No fim, mostra quem ficou sem senha nem Google.
  - **Bug achado aqui:** as regras antigas de `auth_provider` (`migration_v16`: só `'supabase'`) barrariam o cadastro novo (`'senha'`) e o do Google. A migração `20261212120000_auth_proprio`, que ainda não foi aplicada em lugar nenhum, passou a trocar essas regras por uma com os valores atuais e antigos (`NOT VALID`). Os testes não pegavam porque simulam o banco.
  - A imagem do backend ganhou o cliente do Postgres 17, e o CLI do Prisma passou para `dependencies`: tudo roda pelo console do contêiner no EasyPanel.
 no lugar de `$`. E a `pending_registrations` de produção vinha de uma migração legada sem `status`, `cpf_cnpj`, `verification_sent_at` e `confirmed_at`: o cadastro nunca gravava a linha (caía nos fallbacks), e no login próprio a confirmação dependeria dela. A migração `20261212130000_pending_registrations_colunas` acrescenta as colunas.
- **Etapa 9 (limpeza do código), feita antes da virada:**
  - Saíram o pacote `@supabase/supabase-js`, o script `migrate-legacy-users-to-supabase.ts` (e o `migrate:legacy-auth`), o `config/authProviderMode.ts` (nada o usava) e o campo `identidadesNaoApagadas` da exclusão definitiva, com o aviso dele no painel admin.
  - `seedSystemUsers.ts` grava a senha com bcrypt em `users` (`auth_provider = 'senha'`) e confere que ela bate; antes criava a conta no Supabase Auth.
  - O `auth_provider` padrão no repositório passou de `'supabase'` para `'senha'` (os chamadores já passavam o valor).
  - `.env.example`, `docker-compose.yml` (com `BACKEND_URL`, `BFF_SHARED_SECRET` e volume das fotos) e `DEPLOY.md` descrevem a VPS.
  - **Fica para depois da virada estável** (é o caminho de volta, e o `senhas-e-google.sql` da virada liga as contas por `supabase_user_id`): migração que apaga `users.supabase_user_id`, `last_identity_sync_at` e as colunas antigas de `pending_registrations` (`plan`, `metadata`, `completed`, `completed_at`, `supabase_user_id`); apagar o schema `migracao_supabase`; tirar `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` do EasyPanel e o `migrar-fotos.ts`; renomear o que ainda se chama "supabase" no `authService` (`reconcileSupabaseConfirmedUser`, o marcador `supabase:` de senha).

