# Embaixadores, etapa 3: indicação, desconto e relatório — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** registrar quem indicou cada negócio novo, dar 30% na primeira mensalidade ao indicado e mostrar cadastros e pagantes por embaixador.

**Architecture:** módulo novo `backend/src/modules/indicacoes` (regras puras, repositório em SQL cru, serviço) chamado pelo cadastro, pela cobrança e pelo admin. O site captura o `?ref` por uma rota própria (`/api/indicacao`) que confere o apelido no backend e grava o cookie. Nenhuma falha desse módulo impede cadastro ou pagamento.

**Tech Stack:** Express, Prisma (SQL cru), zod, vitest; Next.js App Router, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-15-embaixadores-indicacao-design.md`

## Global Constraints
- Desconto: 30%, uma vez por negócio, só `basico` e `profissional`; com cupom vale o maior, sem somar; mínimo do Asaas R$ 5.
- Cookie `indicacao`: httpOnly, `sameSite: lax`, 60 dias, guarda só o apelido; o primeiro clique vence.
- Meta: 3 pagantes por período (`PAGANTES_PARA_RENOVAR`).
- Textos em pt-BR, para todo o setor de beleza.
- Migração só cria objetos novos. Não usar `backend/.env` (aponta para o banco antigo).
- Só commits locais na branch `feat/embaixadores-indicacao`.

## Review Focus
1. Refazer o cadastro pendente sem código: a indicação antiga sai (Task 2).
2. Pix pago com desconto e depois cartão: o webhook não dá o segundo desconto (Task 3).
3. Asaas recusa baixar o valor: o direito volta e o webhook é tentado de novo (Task 3).
4. Pagamento no mesmo dia da concessão (gravado à meia-noite UTC): conta no período (Task 1).
5. Banco fora do ar na consulta da indicação: cadastro e checkout seguem sem desconto (Tasks 2 e 3).

---

### Task 1: Migração, regras e repositório
**Files:** Create `backend/prisma/migrations/20261215120000_indicacoes/migration.sql`, `backend/src/modules/indicacoes/indicacoes.rules.ts`, `indicacoes.repository.ts`, `indicacoes.types.ts`; Modify `backend/prisma/schema.prisma`; Test `indicacoesMigracao.test.ts`, `indicacoesRules.test.ts`.

**Interfaces — Produces:**
- `DESCONTO_INDICACAO_PERCENTUAL = 30`
- `motivoAutoindicacao(novo: Contato, dele: Contato[]): 'email' | 'whatsapp' | 'cpf_cnpj' | null`, com `Contato = { email, whatsapp, cpfCnpj }` (`string | null`)
- `valorDoDesconto(base: number, percentual: number): number` (limita para sobrar no mínimo R$ 5)
- `planoTemDesconto(plano: string): boolean`
- `progressoDoPeriodo(cortesias: CortesiaPeriodo[], pagamentos: Date[], agora: Date): Progresso | null`, com `Progresso = { inicio: string; fim: string | null; pagantes: number; meta: 3 | null; encerrado: boolean; renovadaAte: string | null }`
- `primeiroNome(nome: string): string`

- [ ] Testes que falham: WhatsApp `5511988887777` = `(11) 98888-7777` = `1188887777`; e-mail ignora maiúsculas; campos vazios nunca coincidem; CPF com e sem máscara. 30% de 49,9 = 14,97 e de 99,9 = 29,97; base 6 → 1. `premium` sem desconto. Progresso: pagamento no dia da concessão conta; no dia do `fim` conta só no período seguinte; 5 pagantes no período 1 não passam ao 2; sem prazo → `meta: null`; renovada antes do fim → período atual é o antigo, com `renovadaAte`; vencida sem outra → `encerrado: true`; sem cortesia → `null`.
- [ ] Rodar `npx vitest run src/__tests__/indicacoes` → FAIL (módulo inexistente).
- [ ] Implementar. Dias: pagamento = data UTC de `paid_at` (o Asaas manda só o dia); limites do período = data em São Paulo; intervalo `[início, fim)`.
- [ ] Rodar → PASS. Commit `feat(indicacoes): tabela e regras da indicação`.

### Task 2: Conferir código e gravar no cadastro
**Files:** Create `backend/src/modules/indicacoes/indicacoes.service.ts`, `indicacoesService.test.ts`, `indicacoesCadastro.test.ts`; Modify `embaixadores.routes.ts`, `embaixadores.controller.ts`, `validators/schemas/authSchemas.ts`, `services/authService.ts`.

**Interfaces — Produces:**
- `GET /embaixadores/indicacao/:apelido` → `{ apelido, nome } | null` (só aprovado; limite por IP)
- corpo de `register` e `google/completar`: `codigoIndicacao?: string`, `origemIndicacao?: 'link' | 'codigo'` (valor inválido é ignorado, nunca 400)
- `indicacoesService.conferir(apelido)`, `.guardarNoPendente(pendenteId, codigo, origem)`, `.registrarDoCadastro({ pendenteId, businessId, email, whatsapp, cpfCnpj })` (não lançam)

- [ ] Testes que falham: código aprovado grava `indicado_por` e origem; desconhecido ou vazio grava nulos; erro do banco não lança; registrar cria linha `valida` com 30%; autoindicação cria linha com motivo; negócio reaproveitado não chama registrar; embaixador sem negócio é ligado pelo e-mail.
- [ ] Rodar → FAIL; implementar; rodar → PASS, com as suítes `auth*`. Commit `feat(indicacoes): código de indicação no cadastro`.

### Task 3: Desconto no checkout e no webhook
**Files:** Modify `indicacoes.service.ts`, `indicacoes.repository.ts`, `services/billingService.ts`, `modules/billing/billing.controller.ts`, `billing.routes.ts`; Test `indicacoesDesconto.test.ts`.

**Interfaces — Produces:**
- `indicacoesService.descontoDisponivel(business, plano, base): Promise<{ nome, percentual, valor } | null>` (não lança)
- `.gastarDesconto(businessId): Promise<boolean>` (atômico), `.devolverDesconto(businessId)`
- `GET /billing/desconto-indicacao` → `{ nome, percentual, planos: string[], cartaoNaSegunda: boolean } | null`
- checkout responde também `indicacao: { nome, percentual } | null`; `validate-coupon` responde `indicacaoMaior: boolean`

Elegível: indicação `valida`, `desconto_usado_em` nulo e (nunca pagou ou `metadata.descontoPrimeiraMensalidade.indicacao`).

- [ ] Testes que falham: Pix básico sai por 34,93; cupom menor perde e não é reservado; cupom maior vence; Salão sem desconto; já pagou sem desconto; cartão guarda `{ valor: 14.97, indicacao: true }`; webhook no teste baixa para 34,93 e gasta; já gasto → não baixa e limpa o metadata; Asaas falha → devolve e lança; Pix pago gasta; erro na consulta → checkout com valor cheio.
- [ ] Rodar → FAIL; implementar; rodar com `checkoutCartaoAsaas`, `revisaoCartaoAsaas`, `cupomSalao` → PASS. Commit `feat(indicacoes): 30% na primeira mensalidade do indicado`.

### Task 4: Relatório no admin e aviso de aprovação
**Files:** Modify `embaixadores.service.ts`, `.repository.ts`, `.rules.ts`, `.types.ts`, `.admin.routes.ts`, `.admin.controller.ts`, `services/emailService.ts`, detalhe do negócio no admin (`adminService`/`painel`); Test `indicacoesRelatorio.test.ts`, `embaixadoresService.test.ts`, `embaixadoresRules.test.ts`, `embaixadoresRotas.test.ts`.

**Interfaces — Produces:**
- `EmbaixadorAdmin` ganha `link: string`, `cadastros: number`, `pagantes: number`, `progresso: Progresso | null`
- `GET /admin/embaixadores/:id/indicados` → `{ negocioId, negocio, criadoEm, origem, situacao, motivo, primeiroPagamentoEm }[]`
- `POST /:id/aprovar` → `{ ok: true, emailEnviado: boolean | null }`
- `linkIndicacao(apelido): string`; `emailService.sendAprovacaoEmbaixador({ to, nome, link, codigo })`
- detalhe do negócio: `indicadoPor: { id, nome } | null`

Pagante: `tipo <> 'upgrade'`, `paid_at` preenchido e `internal_status = 'active'`.

- [ ] Testes que falham: autoindicação fora das contagens; estornado não é pagante; aprovar liga o negócio e envia o e-mail; falha no e-mail mantém a aprovação com `emailEnviado: false`; texto do WhatsApp traz link e código.
- [ ] Rodar → FAIL; implementar; rodar → PASS. Commit `feat(embaixadores): relatório de indicados e e-mail de aprovação`.

### Task 5: Captura do link e campo no cadastro
**Files:** Create `frontend/src/lib/server/indicacaoBff.ts`, `frontend/src/app/api/indicacao/route.ts`, `frontend/src/components/indicacao/CapturaIndicacao.tsx`, `CampoIndicacao.tsx` e testes; Modify `app/layout.tsx`, `api/auth/register/route.ts`, `api/auth/google/completar/route.ts`, `AuthForm.tsx`, `CompletarCadastroView.tsx`, `AuthContext.tsx`.

**Interfaces — Produces:** `GET /api/indicacao` (do cookie) e `GET /api/indicacao?codigo=x` → `{ indicacao: { apelido, nome } | null }`; `POST /api/indicacao { apelido }` grava o cookie; `comIndicacao(request, corpo)` para as duas rotas de cadastro.

- [ ] Testes que falham: apelido inválido não grava cookie; cookie válido não é trocado; cookie de embaixador inativo é trocado; campo ausente usa o cookie com origem `link`; campo igual ao cookie → `link`; outro → `codigo`; vazio → sem indicação; captura só nas rotas públicas; código desconhecido avisa e o envio segue.
- [ ] Rodar → FAIL; implementar; PASS. Commit `feat(indicacoes): link ?ref e código no cadastro do site`.

### Task 6: Desconto nas telas de pagamento
**Files:** Modify `lib/billing.ts`, `app/pagamento/page.tsx`, `PricingPlansSection.tsx`, `ConviteCartao.tsx`; Create `components/indicacao/AvisoDescontoIndicacao.tsx`; testes das telas.

- [ ] Testes que falham: preço cheio riscado e total de R$ 34,93 com "Indicação de Ana"; cartão fora do teste mostra "entra na segunda mensalidade"; cupom menor mostra que o desconto da indicação é maior; sem indicação a tela não muda.
- [ ] Rodar → FAIL; implementar; PASS. Commit `feat(indicacoes): desconto da indicação nas telas de pagamento`.

### Task 7: Admin e textos públicos
**Files:** Modify `app/admin/embaixadores/page.tsx`, `app/admin/negocios/[id]/page.tsx`, `lib/adminApi.ts`, `types/admin.ts`, `app/embaixadores/page.tsx`, `app/cookies/page.tsx`, `app/privacidade/page.tsx`, `API_DOCS`; testes das telas.

- [ ] Testes que falham: card mostra link, cadastros, "2 de 3 pagantes"; com 3, "Pode renovar"; "Ver indicados" lista com situação; e-mail não enviado mostra aviso; `/cookies` lista `indicacao`; `/embaixadores` cita 30% e 60 dias.
- [ ] Rodar → FAIL; implementar; PASS. Commit `feat(embaixadores): telas do relatório e textos da indicação`.

### Task 8: Verificação final
- [ ] Postgres descartável próprio: aplicar todas as migrações e exercitar cadastro, autoindicação, uso único, contagem por período e estorno com os repositórios de verdade.
- [ ] Suítes completas, `tsc` e `eslint` nos dois projetos.
- [ ] Revisão do diff inteiro; corrigir o que for importante com teste que falha antes.
