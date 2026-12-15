# Embaixadores — etapa 2 (cortesia com prazo no admin) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Conceder, renovar, encerrar e vencer cortesias de plano pelo SuperAdmin, com acesso garantido, fora do MRR, cobrança do Asaas adiada e volta automática ao fluxo normal.

**Architecture:** Novo módulo `backend/src/modules/cortesias` (rules puras, repository SQL cru, service com Asaas antes do banco, controller admin) no molde de `modules/embaixadores`. A cortesia é uma camada por cima da assinatura: `businesses.cortesia_id` aponta a ativa; `calcularEstadoConta`, painel e rotinas consultam essa camada. Frontend: ações no detalhe do negócio do admin e avisos para o dono.

**Tech Stack:** Express + zod + Prisma ($queryRaw/$executeRaw) + node-cron + vitest/supertest; Next.js + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-14-embaixadores-cortesia-design.md`

## Ajuste em relação ao spec
- **CORRIGIDO na revisão final (2026-12-15):** esta premissa estava errada. O Pix é cobrança avulsa por mês (`createPixSubscription` devolve `subscription: null`); vale o spec: o Pix em aberto é cancelado. Texto original: O Pix no Asaas também é assinatura recorrente (`createPixSubscription`). Por isso a cobrança **adiada** vale para cartão **e Pix** (coluna `cobranca_adiada`, no lugar de `cartao_adiado`), em vez de cancelar a cobrança Pix em aberto.

## Global Constraints
- Prazos: `1 | 3 | 6 | 12` meses ou `null` (sem prazo). Planos: `basico | profissional | premium` (`PLAN_ORDER` de `config/planCatalog.ts`). Motivo: mínimo 5 caracteres.
- Situações: `ativa | renovada | vencida | encerrada`. No máximo uma `ativa` por negócio.
- Datas de prazo em meses de calendário no fuso America/Sao_Paulo; datas mandadas ao Asaas em `YYYY-MM-DD` (como `moverVencimentoDoTesteCartao`).
- Asaas sempre **antes** do banco; se o Asaas recusar, nada muda no banco.
- Cortesia nunca desbloqueia conta bloqueada pelo admin (`businesses.active = false` / bloqueio existente).
- Toda ação grava auditoria (`CORTESIA_CONCEDIDA`, `CORTESIA_RENOVADA`, `CORTESIA_ENCERRADA`, `CORTESIA_VENCIDA`) e invalida `estadoContaService`.
- Erro de rota do dono durante cortesia: 409 `EM_CORTESIA`, mensagem "Você está em cortesia até DD/MM/AAAA." (ou "…em cortesia sem prazo.").
- Textos em pt-BR; marca "EasyAgenda+".

## Review Focus
- Conceder a quem pagou o mês: `inicio` = fim do período pago, mas o acesso grátis vale já (conta continua ativa entre hoje e o `inicio`).
- Prazo a partir de 31/01 + 1 mês → 28/02 (fim de mês sem estourar para março).
- Webhook do Asaas chegando durante a cortesia com `plan` diferente → o plano da cortesia não muda.
- Encerrar cortesia sem prazo de quem tinha assinatura cancelada na concessão → volta `incomplete` sem chamar o Asaas.
- Rotina de vencimento rodando duas vezes (ou junto com "Encerrar") → a segunda não faz nada.

---

### Task 1: Migração e schema

**Files:**
- Create: `backend/prisma/migrations/20261214130000_cortesias/migration.sql`
- Modify: `backend/prisma/schema.prisma` (model `Cortesia`; `Business.cortesiaId` + relações; `Embaixador.cortesias`)
- Test: `backend/src/__tests__/cortesiasMigracao.test.ts`

**Interfaces — Produces:** tabela `cortesias` com `id uuid pk`, `business_id uuid not null fk businesses on delete cascade`, `embaixador_id uuid null fk embaixadores on delete set null`, `plano varchar(50)`, `inicio timestamptz not null`, `fim timestamptz null`, `motivo text not null`, `plano_anterior varchar(50) not null`, `status_assinatura_anterior varchar(50) not null`, `cobranca_adiada boolean default false`, `assinatura_cancelada boolean default false`, `situacao varchar(20) default 'ativa'`, `concedida_em timestamptz default now()`, `concedida_por uuid null`, `encerrada_em timestamptz null`, `encerrada_por uuid null`, `criado_em`, `atualizado_em`; `businesses.cortesia_id uuid null fk cortesias on delete set null`.

- [ ] **Step 1: Teste** — o SQL contém: `CREATE TABLE "cortesias"`; `CHECK ("situacao" IN ('ativa', 'renovada', 'vencida', 'encerrada'))`; `CHECK ("plano" IN ('basico', 'profissional', 'premium'))`; `CREATE UNIQUE INDEX "cortesias_business_ativa_key" ON "cortesias"("business_id") WHERE "situacao" = 'ativa'`; `CREATE INDEX "cortesias_situacao_fim_idx" ON "cortesias"("situacao", "fim")`; `ALTER TABLE "businesses" ADD COLUMN "cortesia_id" UUID`; `ALTER TABLE public.cortesias ENABLE ROW LEVEL SECURITY;`.
- [ ] **Step 2:** `cd backend && npx vitest run src/__tests__/cortesiasMigracao.test.ts` → FAIL.
- [ ] **Step 3:** Migração + model (molde de `20261214120000_embaixadores`).
- [ ] **Step 4:** Teste PASS; `npx prisma validate` ok; `npx prisma generate`.
- [ ] **Step 5:** Commit `feat(cortesias): tabela de cortesias`.

### Task 2: Regras puras da cortesia

**Files:**
- Create: `backend/src/modules/cortesias/cortesias.rules.ts`, `cortesias.types.ts`
- Test: `backend/src/__tests__/cortesiasRules.test.ts`

**Interfaces — Produces:**
- `type PrazoCortesia = 1 | 3 | 6 | 12 | null`; `PRAZOS_CORTESIA = [1, 3, 6, 12] as const`; `type SituacaoCortesia`.
- `inicioDaCortesia(agora: Date, fimPeriodoPago: Date | null): Date` — o maior dos dois.
- `fimDaCortesia(inicio: Date, prazo: PrazoCortesia): Date | null` — soma meses de calendário no fuso de SP, limitando ao último dia do mês, mantendo a hora local.
- `cortesiaVigente(c: { situacao: SituacaoCortesia; fim: Date | null } | null, agora: Date): boolean`.
- `statusAoVencer(c: { cobrancaAdiada: boolean; statusAssinaturaAnterior: string }): 'active' | 'trialing' | 'incomplete'`.
- `fimDoPeriodoPago(ctx: { status: string; fimDoPeriodo: Date | null }): Date | null` — só para `active | trialing | pending`.
- Zod: `ConcederSchema { confirmation: literal('CONFIRM'), reason: string trim 5–500, plano: enum(PLAN_ORDER), prazoMeses: union(1,3,6,12,null) }`, `RenovarSchema` (= Conceder sem `plano`; mantém o plano), `EncerrarSchema { confirmation, reason }`.
- `mensagemEmCortesia(fim: Date | null): string` (texto das Global Constraints, data em pt-BR fuso SP).

- [ ] **Step 1: Testes** — `inicioDaCortesia(10/12, 10/01)` = 10/01; com `null` = agora; `fimDaCortesia(2027-01-31T15:00-03:00, 1)` = 2027-02-28T15:00-03:00; `fimDaCortesia(x, 12)` = mesmo dia/hora do ano seguinte; `fimDaCortesia(x, null)` = null; `cortesiaVigente` true com fim futuro ou null, false com fim passado ou situação ≠ ativa; `statusAoVencer` → `'trialing'` (adiada+trialing), `'active'` (adiada+active), `'incomplete'` (não adiada); `fimDoPeriodoPago` null para `canceled`; `ConcederSchema` recusa `prazoMeses: 2` e motivo de 4 caracteres; `mensagemEmCortesia(null)` contém "sem prazo".
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(cortesias): regras de prazo e vencimento`.

### Task 3: Estado da conta e painel do admin enxergam a cortesia

**Files:**
- Modify: `backend/src/modules/conta/estadoConta.rules.ts` (entrada `emCortesia?: boolean`; `EstadoConta` ativa ganha `cortesia?: { fim: Date | null; diasRestantes: number | null }`), `estadoConta.service.ts` (lê a cortesia), `repositories/subscriptionRepository.ts` (`getBusinessBillingContext` traz `cortesia_fim`, `cortesia_situacao` por LEFT JOIN em `cortesias` via `cortesia_id`), `modules/conta/conta.controller.ts` (serializa `cortesia`)
- Modify: `backend/src/modules/admin/painel.rules.ts` (`LinhaNegocio.emCortesia: boolean`; `StatusAdmin` + `'cortesia'`; `statusAdmin` devolve `'cortesia'` logo depois de `bloqueado_admin`; `ehPagante` falso), `painel.repository.ts` (seleciona `emCortesia`), `validators/schemas/adminSchemas.ts` (filtro aceita `cortesia`)
- Test: `backend/src/__tests__/estadoContaCortesia.test.ts`, `backend/src/__tests__/painelCortesia.test.ts`

- [ ] **Step 1: Testes** — `calcularEstadoConta({ status: 'unpaid', emCortesia: true, … })` → `{ tipo: 'ativa' }`; sem `emCortesia` continua bloqueada; `estadoDoContexto` com `cortesia_situacao 'ativa'` e `cortesia_fim` em 5 dias → `cortesia.diasRestantes === 5`; `statusAdmin` de linha `ativo: false, emCortesia: true` → `'bloqueado_admin'`; linha `emCortesia: true, valorPago: 99` → status `'cortesia'` e `resumoMrr(...).mrr === 0`; filtro `status=cortesia` aceito pelo schema.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS + testes existentes de `estadoConta*` e `adminPainel*` verdes.
- [ ] **Step 5:** Commit `feat(cortesias): estado da conta e painel reconhecem a cortesia`.

### Task 4: Service — conceder, renovar, encerrar e vencer

**Files:**
- Create: `backend/src/modules/cortesias/cortesias.repository.ts`, `cortesias.service.ts`
- Modify: `backend/src/integrations/asaas/service.ts` (nada novo além do que existe: `atualizarCobranca`, `atualizarAssinatura`, `cancelSubscription`), `backend/src/services/billingService.ts` (`moverCobrancaRecorrente`), `repositories/subscriptionRepository.ts` (`cobrancaPendente(businessId)` genérica: cartão ou Pix)
- Test: `backend/src/__tests__/cortesiasService.test.ts` (prisma, `asaasService`, `auditLogService`, `estadoContaService` mockados)

**Interfaces:**
- Consumes: Task 2 (rules/schemas), `subscriptionRepository.getBusinessBillingContext`.
- Produces:
  - `billingService.moverCobrancaRecorrente(businessId: string, novaData: Date): Promise<boolean>` — vale para assinatura Asaas ativa (cartão **ou Pix**) com `provider_subscription_id` e sem `subscription_cancel_at_period_end`: cobrança pendente → `novaData`; `nextDueDate` → `novaData` + 1 mês se havia pendente, senão `novaData`. Devolve false quando não há assinatura a mover. `moverVencimentoDoTesteCartao` passa a usar essa função.
  - `cortesiasService.conceder(tenantId, { plano, prazoMeses, reason }, admin, req): Promise<CortesiaDetalhe>`
  - `cortesiasService.renovar(tenantId, { prazoMeses, reason }, admin, req): Promise<CortesiaDetalhe>`
  - `cortesiasService.encerrar(tenantId, { reason }, admin, req): Promise<void>`
  - `cortesiasService.vencerExpiradas(agora = new Date()): Promise<number>`
  - `cortesiasService.doNegocio(tenantId): Promise<{ atual: CortesiaDetalhe | null; historico: CortesiaDetalhe[] }>`
  - `CortesiaDetalhe = { id, plano, inicio: string, fim: string | null, motivo, situacao, concedidaEm: string, concedidaPor: string | null, embaixador: { id: string; nome: string; apelido: string } | null, cobrancaAdiada: boolean, assinaturaCancelada: boolean }`
- Regras de negócio (do spec): conceder com ativa → 409 `CORTESIA_ATIVA`; negócio bloqueado pelo admin → 409 `NEGOCIO_BLOQUEADO`; renovar/encerrar sem ativa → 409 `SEM_CORTESIA`. Conceder: `inicio = inicioDaCortesia(agora, fimDoPeriodoPago(ctx))`, `fim = fimDaCortesia(inicio, prazo)`; com prazo → `moverCobrancaRecorrente(fim)` (true → `cobranca_adiada`); sem prazo e assinatura ativa → `cancelSubscription` (`assinatura_cancelada`). Transação: insere cortesia (`plano_anterior`, `status_assinatura_anterior`, `embaixador_id` = embaixador `aprovado` com o mesmo `business_id`, se houver), `UPDATE businesses SET plan, subscription_status = 'active', cortesia_id`. Renovar: nova linha com `inicio` = `fim` atual (ou agora, se sem prazo), herdando `plano`, `plano_anterior`, `status_assinatura_anterior`, `embaixador_id`, flags; anterior → `renovada`; Asaas igual ao conceder com o novo `fim`. Encerrar: `cobranca_adiada` → `moverCobrancaRecorrente(agora)` antes; depois o mesmo caminho de vencer. Vencer: `UPDATE … WHERE situacao = 'ativa'` (idempotente) → `vencida|encerrada`, `businesses.plan = plano_anterior`, `subscription_status = statusAoVencer(...)`, `cortesia_id = NULL`.
- [ ] **Step 1: Testes** — conceder a cliente com período pago até +10 dias e prazo 3 → `inicio` = fim pago, `moverCobrancaRecorrente` chamado com o `fim`, INSERT com `cobranca_adiada = true`; conceder com ativa → 409 sem chamar Asaas; Asaas lança erro → nenhum `$executeRaw`; sem prazo com assinatura → `cancelSubscription` chamado; renovar → anterior `renovada` e nova com `inicio` = fim anterior; encerrar com `cobranca_adiada` → `moverCobrancaRecorrente` com hoje antes do UPDATE; encerrar com `assinatura_cancelada` → nenhuma chamada ao Asaas e status `incomplete`; `vencerExpiradas` com UPDATE que afeta 0 linhas → devolve 0 e não audita; embaixador aprovado do negócio é ligado.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS + `billingService` tests do teste com cartão verdes.
- [ ] **Step 5:** Commit `feat(cortesias): conceder, renovar, encerrar e vencer`.

### Task 5: Rotinas, webhooks e rotas do dono respeitam a cortesia

**Files:**
- Modify: `backend/src/repositories/subscriptionRepository.ts` (`expireOneTimeSubscriptions`: `AND cortesia_id IS NULL`; `updateSubscriptionFromProvider`: `plan` só muda quando `cortesia_id IS NULL`), `backend/src/services/cronService.ts` (trials 03:00: `AND cortesia_id IS NULL`; novo `cron.schedule('10 3 * * *', …cortesiasService.vencerExpiradas)`), `backend/src/modules/billing/planChange.repository.ts` (`downgradesVencidos`: `cortesiaId: null`)
- Create: `backend/src/modules/cortesias/semCortesia.middleware.ts` — `semCortesia: RequestHandler` → 409 `EM_CORTESIA` com `mensagemEmCortesia`
- Modify: `backend/src/modules/billing/billing.routes.ts` (aplica `semCortesia` em `POST /checkout/session`, `POST /cancel`, `POST /reactivate`, `POST /change-plan`, `POST /change-plan/preview`)
- Test: `backend/src/__tests__/cortesiasRotinas.test.ts`

- [ ] **Step 1: Testes** — SQL de `expireOneTimeSubscriptions` contém `cortesia_id IS NULL`; `updateSubscriptionFromProvider` com `plan: 'basico'` gera SQL com `CASE WHEN cortesia_id IS NULL`; `downgradesVencidos` filtra `cortesiaId: null`; `POST /billing/change-plan` com cortesia ativa → 409 `EM_CORTESIA`; sem cortesia → segue para o controller.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS + `npm test` do backend.
- [ ] **Step 5:** Commit `feat(cortesias): rotinas e rotas do dono respeitam a cortesia`.

### Task 6: Rotas do admin e dados para as telas

**Files:**
- Create: `backend/src/modules/cortesias/cortesias.admin.controller.ts`
- Modify: `backend/src/routes/admin.ts` (`POST /tenants/:id/cortesia`, `POST /tenants/:id/cortesia/renovar`, `POST /tenants/:id/cortesia/encerrar`), `backend/src/modules/admin/painel.service.ts` (detalhe inclui `cortesia: { atual, historico }`), `backend/src/services/billingService.ts` (resposta de `GET /billing/status` ganha `cortesia: { plano, fim: string | null } | null`), `API_DOCS.md`
- Test: `backend/src/__tests__/cortesiasAdminRotas.test.ts`

- [ ] **Step 1: Testes** — POST conceder válido → 201 e service chamado com `{ plano: 'profissional', prazoMeses: 3, reason }`; sem `confirmation` → 400; `prazoMeses: 2` → 400; dono comum → 403; detalhe do negócio traz `cortesia.atual`; `GET /billing/status` com cortesia traz `cortesia.fim`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS + `npx tsc --noEmit`.
- [ ] **Step 5:** Commit `feat(cortesias): rotas do admin`.

### Task 7: Admin no frontend

**Files:**
- Modify: `frontend/src/components/admin/detalhe/AcoesSuperAdmin.tsx` (ações `cortesia`, `renovarCortesia`, `encerrarCortesia` via `AcaoComMotivoModal`; escolha de plano com `PLANOS_ADMIN` e de prazo `1 mês | 3 meses | 6 meses | 12 meses | Sem prazo`; Conceder só sem atual, Renovar/Encerrar só com atual), `frontend/src/lib/adminApi.ts`, `frontend/src/types/admin.ts` (`CortesiaDetalhe`, `StatusNegocio` + `'cortesia'`), `frontend/src/lib/adminRotulos.ts` (rótulo "Cortesia"), filtro em `app/admin/negocios/page.tsx`, `frontend/src/app/admin/embaixadores/page.tsx` (link "Abrir negócio" → `/admin/negocios/{negocioId}` quando houver)
- Create: `frontend/src/components/admin/detalhe/CortesiaNegocio.tsx` (bloco: plano, período, motivo, embaixador, quem concedeu, histórico) e montagem na página `app/admin/negocios/[id]/page.tsx`
- Test: `frontend/src/components/admin/detalhe/__tests__/CortesiaNegocio.test.tsx`, ampliar testes de `AcoesSuperAdmin` e `/admin/embaixadores`

- [ ] **Step 1: Testes** — sem cortesia: botão "Conceder cortesia" e, ao confirmar com plano Profissional + 3 meses + motivo, `adminApi.concederCortesia(id, { plano: 'profissional', prazoMeses: 3, reason, confirmation: 'CONFIRM' })`; "Sem prazo" envia `prazoMeses: null`; com cortesia atual: "Renovar cortesia" e "Encerrar cortesia" e nada de "Conceder"; bloco mostra "Profissional · até 10/04/2027" e "sem prazo" quando `fim` é null; filtro "Cortesia" na lista; card de embaixador com `negocioId` tem link "Abrir negócio".
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS + `npx tsc --noEmit`.
- [ ] **Step 5:** Commit `feat(cortesias): ações e bloco de cortesia no admin`.

### Task 8: Avisos para o dono

**Files:**
- Modify: `frontend/src/lib/conta.ts` (`EstadoConta` ativa com `cortesia?`), `frontend/src/components/shell/AppShell.tsx` (faixa quando `cortesia.diasRestantes` entre 0 e 7), `frontend/src/app/dashboard/planos/page.tsx` (cartão "Plano de cortesia (Profissional) até 10/04/2027" ou "sem prazo"; esconde/desabilita trocar plano, pagar e cancelar durante a cortesia), `frontend/src/lib/billing.ts` (tipo de `cortesia` no status)
- Create: `frontend/src/components/assinatura/FaixaCortesia.tsx`
- Test: `frontend/src/components/assinatura/__tests__/FaixaCortesia.test.tsx`, ampliar teste da página de planos

- [ ] **Step 1: Testes** — `FaixaCortesia` com 5 dias mostra "Sua cortesia termina em 5 dias" e "depois disso, a assinatura volta ao normal"; não renderiza com 8 dias; página de planos com `cortesia` mostra "Plano de cortesia" e não mostra o botão de trocar plano.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS + suíte do frontend.
- [ ] **Step 5:** Commit `feat(cortesias): avisos de cortesia para o dono`.
