# Embaixadores — etapa 1 (candidatura e aprovação) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Candidatura pública e pelo painel do dono para o programa de embaixadores, com aprovação no SuperAdmin.

**Architecture:** Módulo backend `embaixadores` no molde de `modules/depoimentos` (SQL cru via `prisma.$queryRaw/$executeRaw`, rules puras, service, controllers, rotas pública/dona/admin). Frontend Next com proxy `catchAllProxy`, página pública `/embaixadores`, card no dashboard e `/admin/embaixadores` no molde de `/admin/depoimentos`.

**Tech Stack:** Express + zod + express-rate-limit + Prisma (PostgreSQL) + vitest/supertest; Next.js App Router + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-14-embaixadores-candidatura-design.md`

## Global Constraints
- Textos em pt-BR; marca escrita "EasyAgenda+"; slugs/arquivos `embaixadores`.
- Status: `pendente | aprovado | recusado | pausado | encerrado`.
- Perfil: `dono | profissional | influenciador | educador | outro`. Segmento: `barbearia | salao | nail | estetica | cilios_sobrancelhas | outro`.
- Apelido: minúsculas `a-z0-9-`, 3–30 caracteres, sem hífen no início/fim; único entre candidaturas não recusadas.
- Recompensa anunciada: cortesia do plano, renovada se trouxer **3 pagantes** no período. A página **não** promete link de indicação funcionando ainda ("seu link é liberado na aprovação" é proibido nesta etapa; usar "você recebe os próximos passos pelo WhatsApp").
- Limitador público: 5 envios / 15 min por IP (`ipDoCliente` de `modules/authProprio/limites.ts`).
- Honeypot: campo `site`; se preenchido, responde 201 sem gravar.
- Sem nova dependência.

## Review Focus
- Apelido com maiúsculas/acentos/espaços ("João Silva") → normalizado para `joao-silva` antes de checar e gravar.
- Mesma pessoa reenviando com candidatura pendente (mesmo e-mail ou WhatsApp) → 409 com mensagem clara, não duplicata.
- Corrida de dois envios com o mesmo apelido → violação do índice único vira 409 "apelido em uso", não 500.
- Ação admin inválida (aprovar um recusado, pausar um pendente) → 409, sem alterar nada.
- Dono que já enviou → card mostra o status, não reabre o formulário.

---

### Task 1: Migração e schema

**Files:**
- Create: `backend/prisma/migrations/20261214120000_embaixadores/migration.sql`
- Modify: `backend/prisma/schema.prisma` (model `Embaixador` + relação `embaixadores Embaixador[]` em `Business`)
- Test: `backend/src/__tests__/embaixadoresMigracao.test.ts`

**Interfaces:**
- Produces: tabela `embaixadores` com colunas `id uuid pk default gen_random_uuid()`, `business_id uuid null fk businesses on delete set null`, `nome varchar(120)`, `whatsapp varchar(20)` (só dígitos), `email varchar(255)` (minúsculo), `cidade varchar(80)`, `uf char(2)`, `perfil varchar(20)`, `segmento varchar(30)`, `rede_social varchar(120) null`, `seguidores int null`, `plano_divulgacao text`, `ja_usa boolean default false`, `apelido varchar(30)`, `aceitou_termos_em timestamptz`, `status varchar(20) default 'pendente'`, `motivo_recusa text null`, `decidido_em timestamptz null`, `decidido_por uuid null`, `criado_em`/`atualizado_em timestamptz default now()`.

- [ ] **Step 1: Teste da migração** — lê o SQL e espera: `CREATE TABLE "embaixadores"`; `CREATE UNIQUE INDEX "embaixadores_apelido_ativo_key" ON "embaixadores"("apelido") WHERE "status" <> 'recusado'`; CHECKs de `status`, `perfil` e `segmento` com as listas das Global Constraints; índice `("status", "criado_em" DESC)`; `ALTER TABLE public.embaixadores ENABLE ROW LEVEL SECURITY;`.
- [ ] **Step 2:** `cd backend && npx vitest run src/__tests__/embaixadoresMigracao.test.ts` → FAIL (arquivo não existe).
- [ ] **Step 3:** Escrever a migração e o model Prisma (`@@map("embaixadores")`, campos camelCase com `@map`), seguindo `20261105120000_depoimentos`.
- [ ] **Step 4:** Teste passa; `npx prisma validate` e `npx prisma generate` sem erro.
- [ ] **Step 5:** Commit `feat(embaixadores): tabela de candidaturas`.

### Task 2: Regras puras

**Files:**
- Create: `backend/src/modules/embaixadores/embaixadores.rules.ts`, `embaixadores.types.ts`
- Test: `backend/src/__tests__/embaixadoresRules.test.ts`

**Interfaces:**
- Produces:
  - `normalizarApelido(bruto: string): string` — remove acentos (NFD), minúsculas, espaços/`_` → `-`, remove o resto fora de `a-z0-9-`, colapsa hífens, apara hífens das pontas.
  - `apelidoValido(a: string): boolean` — regex `^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$`.
  - `type StatusEmbaixador`, `type AcaoAdmin = 'aprovar' | 'recusar' | 'pausar' | 'encerrar' | 'reativar'`.
  - `proximoStatus(atual: StatusEmbaixador, acao: AcaoAdmin): StatusEmbaixador | null` — pendente→aprovar→aprovado, pendente→recusar→recusado, aprovado→pausar→pausado, aprovado|pausado→encerrar→encerrado, pausado→reativar→aprovado; resto `null`.
  - `textoAvisoWhatsapp(e: { nome: string; status: 'aprovado' | 'recusado'; motivo?: string | null }): string` e `linkWhatsapp(whatsapp: string, texto: string): string` (`https://wa.me/55<dígitos>?text=<encodeURIComponent>`; não duplica o 55 se já vier com 13 dígitos começando em 55).
  - Zod em `types.ts`: `CandidaturaSchema` (nome 3–120, whatsapp 10–13 dígitos após remover não dígitos, email, cidade 2–80, uf 2 letras maiúsculas, perfil, segmento, redeSocial ≤120 opcional, seguidores int ≥0 opcional, planoDivulgacao 20–1000, jaUsa bool, apelido string, aceitouTermos `literal(true)`, site opcional), `ABAS = ['pendentes','aprovados','recusados'] as const` (aprovados inclui pausado/encerrado), `ListaAdminQuerySchema`, `IdParamsSchema`, `RecusarSchema { motivo: 5–500 }`, `AcaoParamsSchema`.
- [ ] **Step 1: Testes** — `normalizarApelido('João Silva')` = `'joao-silva'`; `normalizarApelido('--Ana__Nails!!')` = `'ana-nails'`; `apelidoValido('ab')` false, `apelidoValido('ana-nails')` true, `apelidoValido('-ana')` false; `proximoStatus('pendente','aprovar')` = `'aprovado'`; `proximoStatus('recusado','aprovar')` = `null`; `proximoStatus('pendente','pausar')` = `null`; `proximoStatus('pausado','reativar')` = `'aprovado'`; `linkWhatsapp('(11) 98888-7777','oi')` = `'https://wa.me/5511988887777?text=oi'`; texto de recusa contém o motivo; texto de aprovação contém "3 pagantes" e não contém "link".
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(embaixadores): regras de apelido, status e aviso`.

### Task 3: Repository e service

**Files:**
- Create: `backend/src/modules/embaixadores/embaixadores.repository.ts`, `embaixadores.service.ts`
- Test: `backend/src/__tests__/embaixadoresService.test.ts` (mock de `prisma` como em `depoimentosAdmin.test.ts`; mock de `auditLogService`)

**Interfaces:**
- Consumes: Task 2.
- Produces `embaixadoresService`:
  - `candidatar(input: CandidaturaInput, businessId: string | null): Promise<{ id: string } | { ignorado: true }>` — honeypot → `{ ignorado: true }` sem SQL; normaliza apelido (inválido → `AppError` 400 `APELIDO_INVALIDO`); pendente com mesmo email ou whatsapp → 409 `CANDIDATURA_PENDENTE`; apelido em uso → 409 `APELIDO_EM_USO`; erro Postgres `23505` no INSERT → 409 `APELIDO_EM_USO`. Grava email minúsculo e whatsapp só dígitos, `aceitou_termos_em = now()`.
  - `apelidoDisponivel(bruto: string): Promise<{ apelido: string; disponivel: boolean }>`.
  - `minha(businessId: string): Promise<{ status: StatusEmbaixador; apelido: string } | null>` — a mais recente do negócio.
  - `listar(aba: Aba): Promise<EmbaixadorAdmin[]>` — mais recentes primeiro; `EmbaixadorAdmin` com todos os campos em camelCase + `negocio: string | null` (join em `businesses.name`) + `avisoWhatsapp: string | null` (link pronto para aprovado/recusado).
  - `decidir(id: string, acao: AcaoAdmin, adminId: string, motivo?: string): Promise<void>` — 404 se não existe; `proximoStatus` null → 409 `TRANSICAO_INVALIDA`; recusar sem motivo → 400; UPDATE grava `status`, `decidido_em`, `decidido_por`, `motivo_recusa` (só recusa), `atualizado_em`; aprovar com apelido já ativo em outra → 409 `APELIDO_EM_USO`; registra `auditLogService.logAdminAction`.
  - Use o `AppError` e o formato de erro já usados em `depoimentos.service.ts`.
- [ ] **Step 1: Testes** — honeypot preenchido não chama `$executeRaw`; pendente com mesmo email → 409 `CANDIDATURA_PENDENTE`; INSERT rejeitado com `{ code: '23505' }` → 409 `APELIDO_EM_USO`; insere `'joao-silva'` para apelido `'João Silva'`; `decidir` de recusado com `aprovar` → 409 sem UPDATE; `decidir` recusar sem motivo → 400; aprovar grava `decidido_por = adminId` e chama audit.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(embaixadores): service de candidaturas e decisões`.

### Task 4: Rotas e montagem

**Files:**
- Create: `backend/src/modules/embaixadores/embaixadores.controller.ts`, `embaixadores.routes.ts`, `embaixadores.admin.controller.ts`, `embaixadores.admin.routes.ts`
- Modify: `backend/src/server.ts` (perto da linha 480: `app.use(\`${API_V1}/embaixadores\`, embaixadoresRoutes)` e `app.use(\`${API_V1}/admin/embaixadores\`, authMiddleware, requireAdmin, embaixadoresAdminRoutes)`); `API_DOCS.md` (seção curta)
- Test: `backend/src/__tests__/embaixadoresRotas.test.ts`

**Interfaces:**
- Públicas: `POST /embaixadores/candidaturas` (limitador, `validate({ body: CandidaturaSchema })`, 201, `businessId = null`); `GET /embaixadores/apelido/:apelido` (limitador 30/15 min).
- Dona (`authMiddleware` + `requireRole(['tenant_admin'])`): `GET /embaixadores/minha`; `POST /embaixadores/minha-candidatura` (mesmo body, `businessId = req.user.businessId`).
- Admin: `GET /admin/embaixadores?aba=`; `POST /admin/embaixadores/:id/:acao` com `acao ∈ AcaoAdmin`, body `{ motivo? }`.
- [ ] **Step 1: Testes** (supertest, padrão `depoimentosAdmin.test.ts`) — POST público válido → 201; body sem `aceitouTermos` → 400; `GET /admin/embaixadores?aba=xyz` → 400; `POST /admin/embaixadores/<id>/recusar` sem motivo → 400; ação `apagar` → 400.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** `npm test` e `npm run typecheck` no backend passam.
- [ ] **Step 5:** Commit `feat(embaixadores): rotas pública, da dona e do admin`.

### Task 5: Cliente e formulário no frontend

**Files:**
- Create: `frontend/src/app/api/embaixadores/[[...path]]/route.ts`, `frontend/src/app/api/admin/embaixadores/[[...path]]/route.ts` (ambos `catchAllProxy`); `frontend/src/lib/embaixadores.ts`; `frontend/src/types/embaixadores.ts`; `frontend/src/components/embaixadores/FormularioEmbaixador.tsx`
- Test: `frontend/src/components/embaixadores/__tests__/FormularioEmbaixador.test.tsx`

**Interfaces:**
- `embaixadoresApi = { candidatar(dados), candidatarComoDono(dados), apelidoDisponivel(apelido), minha() }` (mesmo estilo de `lib/depoimentos.ts`).
- `<FormularioEmbaixador modo="publico" | "dono" valoresIniciais?: Partial<DadosCandidatura> onEnviado?: () => void />` — campos das Global Constraints; honeypot `site` escondido (`aria-hidden`, `tabIndex={-1}`, fora da tela); checagem de apelido no blur mostrando "disponível"/"em uso" e o apelido normalizado; mensagens do backend exibidas; estado de sucesso "Recebemos sua candidatura" substitui o formulário.
- [ ] **Step 1: Testes** — enviar com termos desmarcados não chama a API; apelido em uso mostra "em uso"; erro 409 `CANDIDATURA_PENDENTE` mostra a mensagem do backend; sucesso mostra "Recebemos sua candidatura"; `modo="dono"` chama `candidatarComoDono`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar com os componentes de `@/components/ui`. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(embaixadores): formulário de candidatura`.

### Task 6: Página pública `/embaixadores`

**Files:**
- Create: `frontend/src/app/embaixadores/page.tsx`
- Modify: `frontend/src/components/marketing/PublicFooter.tsx` (link "Seja embaixador"), `frontend/src/app/sitemap.ts` (`/embaixadores`, prioridade 0.5); lista de rotas públicas de tema claro/pixel/cookies se existir (mesmas listas em que `/nail-designers` aparece)
- Test: `frontend/src/app/embaixadores/__tests__/page.test.tsx`

- [ ] **Step 1: Testes** — renderiza o título, a seção "Como funciona" com o texto "3 pagantes", e o formulário; não contém o texto "seu link".
- [ ] **Step 2:** FAIL. **Step 3:** Página com `metadata`, `ForcedLight`, `PublicNavbar`, `PublicFooter`, `SectionHeading`; seções: herói, o que você ganha, como funciona (candidatura → aprovação → divulgação → 3 pagantes renovam), para quem é (todo o setor de beleza), formulário (`modo="publico"`), dúvidas. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(embaixadores): página pública`.

### Task 7: Card "Indique e ganhe" no dashboard

**Files:**
- Create: `frontend/src/components/embaixadores/CardEmbaixador.tsx`
- Modify: `frontend/src/app/dashboard/page.tsx` (ao lado de `PedidoDepoimento`, só `tenant_admin`)
- Test: `frontend/src/components/embaixadores/__tests__/CardEmbaixador.test.tsx`

**Interfaces:** consome `embaixadoresApi.minha()`; abre `FormularioEmbaixador modo="dono"` num modal com nome/e-mail do usuário logado e cidade/WhatsApp do negócio quando o contexto já os tiver.
- [ ] **Step 1: Testes** — `minha()` null → botão "Quero ser embaixador"; `minha()` `{status:'pendente'}` → "Candidatura em análise", sem botão; `{status:'aprovado', apelido:'ana'}` → "Você é embaixador"; erro em `minha()` → card não aparece.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(embaixadores): card no painel do dono`.

### Task 8: Admin `/admin/embaixadores`

**Files:**
- Create: `frontend/src/app/admin/embaixadores/page.tsx`
- Modify: `frontend/src/lib/adminApi.ts` (`listarEmbaixadores(aba)`, `decidirEmbaixador(id, acao, motivo?)`), `frontend/src/types/admin.ts` (`AbaEmbaixadores`, `EmbaixadorAdmin` espelhando o backend), `frontend/src/components/admin/AdminSidebar.tsx` (`{ href: '/admin/embaixadores', label: 'Embaixadores', icon: 'campaign' }` depois de Depoimentos)
- Test: `frontend/src/app/admin/embaixadores/__tests__/Embaixadores.test.tsx`

- [ ] **Step 1: Testes** — aba Pendentes lista nome, @, seguidores, perfil, segmento, cidade/UF, plano de divulgação e apelido; "Aprovar" chama `decidirEmbaixador(id,'aprovar')` e recarrega; "Recusar" exige motivo (botão confirmar desabilitado com menos de 5 caracteres); aprovado exibe "Avisar no WhatsApp" com `href` = `avisoWhatsapp` e `target="_blank"`, além de Pausar/Encerrar; pausado exibe Reativar.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar no molde de `app/admin/depoimentos/page.tsx`. **Step 4:** PASS; `npm test` e `npx tsc --noEmit` no frontend passam.
- [ ] **Step 5:** Commit `feat(embaixadores): aprovação no SuperAdmin`.
