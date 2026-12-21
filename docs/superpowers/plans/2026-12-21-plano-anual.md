# Plano anual — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development ou superpowers:executing-plans, tarefa a tarefa, com teste que falha antes. Os passos usam `- [ ]`.

**Goal:** vender Solo e Equipe por ano, com 20% de desconto, no Pix ou no cartão em até 12x, sem mexer no fluxo mensal.

**Architecture:** um módulo novo, `backend/src/modules/anual/`, guarda cada compra em `contratos_anuais` e é o único que libera ou desfaz os 12 meses. O webhook do Asaas pergunta primeiro a esse módulo; o que não é dele segue pelo código mensal de hoje. As telas ficam atrás de uma chave desligada.

**Tech Stack:** Express + Prisma (SQL cru) + Zod + vitest; Next.js App Router + Testing Library; Asaas API v3.

**Spec:** `docs/superpowers/specs/2026-12-21-plano-anual-design.md`

## Global Constraints
- Preços: Solo **R$ 478,80/ano**, Equipe **R$ 958,80/ano**, Salão `null` (sob consulta). O mensal não muda.
- Cartão em até 12x; Pix à vista. Sem renovação automática. Avisos 30 e 7 dias antes. Reembolso total em 7 dias.
- O total do ano aparece sempre junto do valor por mês.
- Só o módulo `anual` escreve `businesses.ciclo = 'anual'` e o período de 12 meses.
- Os testes do fluxo mensal continuam passando **sem alteração nas asserções**.
- `PLANO_ANUAL_ATIVO` (backend) e `NEXT_PUBLIC_PLANO_ANUAL_ATIVO` (build do frontend), ligadas só com o valor `true`. Desligadas, bloqueiam a primeira compra; webhook, renovação, upgrade e estorno de quem já comprou seguem funcionando.
- Datas no fuso de São Paulo. Textos em pt-BR, para todo o setor de beleza. Nome: "EasyAgenda+".
- O `backend/.env` local aponta para **produção**: nunca rodar Prisma nem chamar o Asaas com ele. Banco descartável; sandbox com `ASAAS_BASE_URL=https://api-sandbox.asaas.com/v3` e chave própria, passados na linha de comando e nunca gravados no repositório.
- Envio por branch + PR. Migração em produção só com autorização e backup conferido, **antes** do merge.
- PRs e commits descrevem as escolhas como do projeto.

## Review Focus
- Mensalidade do cartão confirmada logo depois da compra do anual: o prazo de 12 meses não encolhe (Task 6).
- Aviso da 2ª parcela processado junto com o da 1ª: o ano é liberado uma vez só (Task 5).
- Botão "já paguei" ou ressincronização no SuperAdmin com um Pix anual: não vira pagamento de um mês (Task 6).
- Compra do Solo anual por quem está no Equipe com 3 profissionais: recusa antes de cobrar, com o motivo (Task 4).
- Asaas fora do ar na hora de remover a assinatura mensal: o anual vale, e a rotina tenta de novo até remover (Task 7).

## Arquivos
| Arquivo | Responsabilidade |
|---|---|
| `backend/src/modules/anual/anual.rules.ts` | Datas, valores e situação do contrato; sem I/O |
| `backend/src/modules/anual/anual.repository.ts` | SQL de `contratos_anuais` e das mudanças em `businesses` |
| `backend/src/modules/anual/anual.service.ts` | Prévia, compra e upgrade |
| `backend/src/modules/anual/anual.webhook.ts` | Efeito de cada aviso do Asaas |
| `backend/src/modules/anual/anual.rotina.ts` | Avisos de renovação e limpeza pendente |
| `backend/src/modules/anual/anual.admin.ts` | Estorno e valor anual do Salão |
| `backend/src/modules/anual/anual.{types,controller,routes}.ts` | Contratos da API |
| `frontend/src/lib/anual.ts` | Tipos, chamadas e textos do anual |
| `frontend/src/components/planos/SeletorCiclo.tsx` | Alternância Mensal/Anual |
| `frontend/src/components/assinatura/FaixaRenovacaoAnual.tsx` | Faixa dos últimos 30 dias |

---

## PR 1: conferência no sandbox

### Task 1: o que o Asaas faz no 12x
**Files:** criar `docs/design/asaas-anual-conferencia.md`.

**Depende do dono:** chave do sandbox. Para receber avisos de verdade é preciso um endereço público temporário; combinar com ele antes de abrir.

- [ ] Criar checkout `chargeTypes: ['DETACHED','INSTALLMENT']`, `installment.maxInstallmentCount: 12`, item de R$ 958,80, **sem `customer`**, e pagar em 12x com o cartão `4444 4444 4444 4444`.
- [ ] Registrar numa tabela pergunta/resposta, como em `asaas-sandbox-conferencia.md`:
  1. `checkoutSession`, `installment`, `installmentNumber`, `value` e `status` de cada uma das 12 cobranças;
  2. quais eventos chegam, em que ordem, e se as 12 são confirmadas juntas;
  3. se a página mostra 12x de R$ 79,90 sem juros, e o que muda ao pagar em 1x;
  4. valor mínimo de parcela;
  5. `POST /installments/{id}/refund` e o estorno em 1x (caminho, eventos, `status` das cobranças);
  6. o que acontece com o checkout depois de `minutesToExpire: 60`;
  7. o mesmo para um Pix de R$ 958,80: confirmação e estorno.
- [ ] **Parada obrigatória:** se as cobranças vierem sem `checkoutSession` e sem `installment`, ou se algo contrariar o design, parar e revisar o design com o dono.
- [ ] Commit `docs(asaas): conferência do parcelamento anual no sandbox` e PR.

---

## PR 2: dados, compra e avisos de pagamento

### Task 2: migração
**Files:** criar `backend/prisma/migrations/20261222120000_plano_anual/migration.sql`; alterar `schema.prisma`; teste `anualMigracao.test.ts`.

**Produces:**
- `contratos_anuais`: `id uuid`, `business_id uuid` (FK, `ON DELETE CASCADE`), `plano varchar(50)`, `finalidade`, `status`, `valor_tabela`, `desconto`, `valor_total` (`decimal(10,2)`), `forma`, `parcelas int NULL`, `cupom varchar(50) NULL`, `indicacao boolean`, `checkout_id`, `provider_payment_id`, `provider_installment_id` (únicos quando não nulos), `inicio`, `fim`, `estado_anterior jsonb`, `limpeza_pendente boolean DEFAULT false`, `alerta text NULL`, `alerta_em`, `aviso_30_em`, `aviso_7_em`, `pago_em`, `criado_em`, `atualizado_em`.
- `businesses.ciclo varchar(10) NOT NULL DEFAULT 'mensal'`.

- [ ] Teste: `CHECK ("finalidade" IN ('compra','renovacao','upgrade'))`; `CHECK ("status" IN ('aguardando','pago','estornado','contestado','cancelado'))`; `CHECK ("ciclo" IN ('mensal','anual'))`; `ENABLE ROW LEVEL SECURITY`; nenhum `DROP`, nenhum `UPDATE`.
- [ ] Falhar; escrever; aplicar todas as migrações num Postgres descartável; `prisma migrate diff` sem diferença; passar; commit.

### Task 3: preços e regras puras
**Files:** alterar `config/planCatalog.ts`, `config/valorPlano.ts`, `frontend/src/lib/planCatalog.ts`, `frontend/src/lib/billing.ts` (`PlanoCatalogo`); criar `config/planoAnual.ts`, `modules/anual/anual.rules.ts`; testes `anualRules.test.ts` e os de catálogo que já existem.

**Produces:**
```ts
// PlanoCatalogo ganha: precoAnual: number | null
planoAnualAtivo(): boolean                                             // config/planoAnual.ts
valorAnual(negocio: NegocioComValor, plano: PlanId): number | null     // Salão: metadata.valorAnualCombinado
valorAnualOuErro(negocio: NegocioComValor, plano: PlanId): number      // SalaoSobConsultaError
// anual.rules.ts
JANELA_RENOVACAO_DIAS = 30; DIAS_REEMBOLSO = 7; PARCELAS_MAX = 12; PARCELA_MINIMA = 5
somarUmAno(d: Date): Date
periodoComprado(fimAtual: Date | null, agora: Date): { inicio: Date; fim: Date }
parcelasMax(total: number): number
totalComDesconto(valorAnual: number, desconto: number): number         // mínimo de R$ 5
diferencaUpgrade(p: { atual: number; novo: number; fim: Date; agora: Date }): { valor: number; dias: number }
receitaMensal(c: { finalidade: Finalidade; valorTotal: number; inicio: Date; fim: Date }, agora: Date): number
podeReembolsar(pagoEm: Date, agora: Date): boolean
anualVigente(n: { ciclo?: unknown; current_period_end?: unknown }, agora: Date): boolean
```
- [ ] Testes:
```ts
expect(PLAN_CATALOG.basico.precoAnual).toBe(478.8);
expect(PLAN_CATALOG.profissional.precoAnual).toBe(958.8);
expect(PLAN_CATALOG.premium.precoAnual).toBeNull();
expect(somarUmAno(new Date('2028-02-29T12:00:00Z')).toISOString()).toBe('2029-02-28T12:00:00.000Z');
// fim no futuro: começa nele. Vencido ou nulo: começa agora.
expect(periodoComprado(daqui10Dias, agora).inicio).toEqual(daqui10Dias);
expect(periodoComprado(ontem, agora).inicio).toEqual(agora);
expect(diferencaUpgrade({ atual: 478.8, novo: 958.8, fim: daqui182Dias, agora })).toEqual({ valor: 239.34, dias: 182 });
expect(totalComDesconto(958.8, 29.97)).toBe(928.83);
expect(parcelasMax(958.8)).toBe(12);
expect(parcelasMax(20)).toBe(4);
expect(receitaMensal({ finalidade: 'compra', valorTotal: 958.8, inicio, fim }, durante)).toBe(79.9);
expect(receitaMensal({ finalidade: 'compra', valorTotal: 958.8, inicio, fim }, antesDoInicio)).toBe(0);
```
- [ ] Diferença: (novo − atual) × dias ÷ 365, arredondada para baixo em centavos; abaixo de R$ 5 vira 0. Receita: compra e renovação ÷ 12; upgrade = valor ÷ dias do contrato × 365 ÷ 12. Zero fora de `inicio`–`fim`. Reembolso até 7 × 24 h depois de `pagoEm`.
- [ ] Falhar; implementar; passar; `npm run typecheck`; commit.

### Task 4: prévia e compra
**Files:** criar `anual.{types,repository,service,controller,routes}.ts`; alterar `integrations/asaas/service.ts`, `modules/billing/billing.routes.ts` (montar `/billing/anual`), `backend/.env.example`; testes `anualService.test.ts`, `anualRotas.test.ts`, `asaasService.test.ts`.

**Consumes:** Task 3; `couponService`, `indicacoesService.descontoDisponivel`, `bloqueioDowngrade`, `getOrCreateAsaasCustomer`, `createPixCharge`, `getPaymentWithPixData`.

**Produces:**
```ts
asaasService.criarCheckoutAnual(p: { businessId: string; contratoId: string; plano: PlanId; valor: number; parcelasMax: number; urlRetorno: string }): Promise<{ checkoutId: string; url: string }>
referenciaAnual(businessId: string, plano: PlanId, contratoId: string): string   // business:<id>:plan:<plano>:anual:<contratoId>
type PedidoAnual = { plan: PlanId; finalidade: 'assinar' | 'upgrade'; paymentMethod: 'card' | 'pix'; couponCode?: string | null }
anualService.previa(businessId, pedido): Promise<PreviaAnual>   // { finalidade, valorTabela, desconto, origemDesconto, valorTotal, parcelasMax, inicio, fim, planoValeEm }
anualService.comprar(businessId, pedido): Promise<CompraAnual>  // { contratoId, valorTotal, checkoutUrl } | { contratoId, valorTotal, paymentId, qrCode, pixCopyPaste, expiresAt }
anualService.situacao(businessId, contratoId): Promise<{ status: StatusContrato; inicio: string | null; fim: string | null }>
```
Rotas: `POST /billing/anual/previa`, `POST /billing/anual`, `GET /billing/anual/:contratoId`. As de compra usam a guarda `acao` + `semCortesia`.

- [ ] Testes de regra (um por linha):
  - chave desligada + primeira compra → 409 `ANUAL_INDISPONIVEL`; renovação e upgrade passam;
  - Salão sem valor anual → 409 `SALAO_SOB_CONSULTA`;
  - `assinar` com anual vigente e mais de 30 dias de prazo → 409 `RENOVACAO_CEDO`; com 30 dias ou menos → `finalidade: 'renovacao'`;
  - `upgrade` sem anual vigente → 409 `SEM_ANUAL`; para plano igual ou menor → 400 `PLANO_INVALIDO`;
  - Solo anual para quem tem 3 profissionais ativas → 409 `DOWNGRADE_BLOQUEADO`, e nenhum método do Asaas é chamado;
  - plano menor → `planoValeEm` = fim do período atual; plano igual ou maior → agora;
  - indicação no Equipe → `desconto: 29.97`, `valorTotal: 928.83`; o maior entre cupom e indicação vence; cupom de 100% → `desconto: 99.9`; renovação e upgrade → desconto 0;
  - diferença de upgrade igual a 0 → aplica o plano sem cobrança e grava contrato `pago` de valor 0;
  - dois cliques com o mesmo pedido Pix devolvem o mesmo contrato `aguardando`;
  - falha do Asaas → contrato `cancelado` e uso do cupom devolvido.
- [ ] Teste do checkout: `chargeTypes` é `['DETACHED','INSTALLMENT']`, `installment.maxInstallmentCount` é `parcelasMax`, `minutesToExpire: 60`, sem `subscription` e sem `customer`.
- [ ] Pix cria já a linha pendente em `billing_payments` com `tipo: 'anual'` (ou `'upgrade'`), para a cortesia conseguir cancelá-la. No cartão, a linha nasce no pagamento.
- [ ] Falhar; implementar; passar; commit.

### Task 5: liberar os 12 meses
**Files:** criar `anual.webhook.ts`; alterar `anual.repository.ts`, `integrations/asaas/mapper.ts` (`installmentId`, de `payment.installment`); testes `anualWebhook.test.ts`, `anualRepository.test.ts`.

**Produces:**
```ts
contratoDoAviso(p: NormalizedWebhookPayload): Promise<ContratoAnual | null>
tratarAvisoAnual(contrato: ContratoAnual, p: NormalizedWebhookPayload): Promise<void>
anualRepository.confirmarPagamento(id: string, pago: { paymentId: string; installmentId: string | null; parcelas: number; forma: 'card' | 'pix'; customerId: string | null; pagoEm: Date }): Promise<ContratoAnual | null>  // null = já estava pago
```
Ordem da busca: id em `:anual:<uuid>`, depois `checkoutSession`, `installmentId` e `paymentId`.

- [ ] `confirmarPagamento` roda numa transação só: trava o negócio (`FOR UPDATE`); muda o contrato para `pago` com `WHERE status IN ('aguardando','cancelado')` e `RETURNING`; grava `estado_anterior`; calcula o período; atualiza `businesses`; grava a linha de `billing_payments`. Não usa `updateSubscriptionState`, que não consegue limpar `provider_subscription_id`.
- [ ] Em `businesses`: `ciclo='anual'`, `subscription_status='active'`, fim dos dois períodos, `provider='asaas'`, `payment_method`, `provider_subscription_id=NULL`, `provider_payment_id`, `subscription_cancel_at_period_end=false`. Plano na hora se igual ou maior; senão `plano_agendado` com `plano_agendado_em = inicio`. Em cortesia, plano e status vão para `cortesias.plano_anterior` e `status_assinatura_anterior`. Upgrade muda só o plano.
- [ ] Testes:
  - 12 avisos `PAYMENT_CONFIRMED` do mesmo parcelamento → período de 12 meses e uma linha em `billing_payments` de R$ 958,80;
  - duas confirmações simultâneas → a segunda devolve `null` (Postgres descartável, `Promise.all`);
  - teste com 5 dias restantes → fim = fim do teste + 1 ano;
  - aviso repetido e `PAYMENT_RECEIVED` posterior → nada muda;
  - `PAYMENT_OVERDUE` ou `PAYMENT_DELETED` com contrato `aguardando` → `cancelado`, conta igual; com contrato `pago` → só log;
  - Pix pago depois de `cancelado` → vale;
  - segundo contrato pago por engano → 24 meses e `alerta = 'pagamento_duplicado'`;
  - `PAYMENT_REFUNDED` → `estornado`, `billing_payments.internal_status = 'canceled'` e estado anterior de volta; repetido → nada muda;
  - `PAYMENT_PARTIALLY_REFUNDED` → só `alerta = 'estorno_parcial'`;
  - `CHARGEBACK_*` → `contestado`, `subscription_status='unpaid'`, `alerta = 'contestacao'`.
- [ ] Voltar ao estado anterior: só se `businesses.current_period_end` ainda for o `fim` do contrato. Se o prazo anterior já passou, `subscription_status='unpaid'`; senão, o status de antes. `payment_method='pix'`, para a rotina encerrar no fim. Estorno de upgrade devolve só o plano.
- [ ] Falhar; implementar; passar; commit.

### Task 6: conviver com o fluxo mensal
**Files:** alterar `services/billingService.ts` (`handleAsaasWebhook`, `getPixPaymentStatus`, `createCheckoutSession`, `cancelSubscription`, `getStatus`), `modules/billing/planChange.service.ts`, `modules/billing/billingInfo.service.ts`, `repositories/subscriptionRepository.ts` (`ciclo` nos contextos; `expireOneTimeSubscriptions`); testes `anualConvivencia.test.ts`, `billingInfo.test.ts`.

**Consumes:** `contratoDoAviso`, `tratarAvisoAnual`, `anualVigente`.

- [ ] No webhook, `contratoDoAviso` é a primeira pergunta, antes de achar o negócio. Depois de `avulsaCanceladaPorNos`, qualquer aviso mensal de um negócio com anual vigente só grava o registro; se for pagamento novo confirmado, grava `alerta = 'mensalidade_paga_no_anual'` no contrato vigente.
- [ ] Testes:
  - mensalidade do cartão confirmada com anual vigente → `current_period_end` não muda e o alerta existe;
  - `getPixPaymentStatus` (e a ressincronização do SuperAdmin) de um Pix anual pago → `tratarAvisoAnual`, período de 12 meses;
  - checkout mensal, `/cancel` e `/change-plan` com anual vigente → 409 `ANUAL_VIGENTE`;
  - mensalidade paga depois do fim do anual → fluxo de hoje e `ciclo='mensal'`;
  - anual no cartão vencido → a rotina marca `unpaid`; mensal no cartão continua de fora;
  - `/status` devolve `ciclo` e `anual: { contratoId, plano, fim, podeRenovar } | null`;
  - fatura `tipo: 'anual'` → "Plano anual EasyAgenda+ Equipe", com o período do contrato.
- [ ] Rodar todos os testes de cobrança existentes, sem mudar asserções; commit.

### Task 7: depois do pagamento
**Files:** alterar `anual.webhook.ts`; criar `anual.rotina.ts`; alterar `services/cronService.ts`; teste `anualLimpeza.test.ts`.

**Produces:** `limparMensal(contrato: ContratoAnual): Promise<boolean>`; `anualRotina.limparPendentes(): Promise<number>` (cron a cada 15 min).

- [ ] `confirmarPagamento` já grava `limpeza_pendente = true`. Depois da transação, `limparMensal` remove a assinatura guardada em `estado_anterior`, cancela Pix mensais e outros Pix anuais em aberto, consome a indicação (`gastarDesconto`), zera `descontoPrimeiraMensalidade` e `descontoAplicado`, e só então desliga a pendência.
- [ ] Testes: 404 do Asaas conta como removida; erro 500 → anual ativo, `limpeza_pendente` segue `true`, `alerta = 'assinatura_mensal_ativa'`, e a rotina seguinte resolve e limpa o alerta; rodar duas vezes não gasta a indicação de novo; indicação já usada em outra cobrança → só log.
- [ ] Falhar; implementar; passar; backend completo; commit. Documentar em `PLANOS.md` e `API_DOCS.md`. Abrir o PR.

---

## PR 3: renovação, estorno e SuperAdmin

### Task 8: avisos de renovação
**Files:** alterar `anual.rotina.ts`, `emailService.ts`, `notifications.types.ts` (tipo `plano_anual`), `cronService.ts` (`0 9 * * *`); teste `anualAvisos.test.ts`.

**Produces:** `anualRotina.avisarRenovacoes(agora?: Date): Promise<{ enviados: number }>`; `emailService.sendRenovacaoAnual({ to, nome, plano, fim, dias, valor, link })`.

- [ ] Testes: 30 dias → um e-mail e um aviso no sino, com data e valor de hoje; 7 dias → o segundo; rotina parada, voltando com 20 dias → envia só o de 30; já renovou, em cortesia, estornado ou contestado → nada; falha no e-mail → a marca volta e tenta no dia seguinte, sem repetir o sino; duas rotinas juntas → um envio.
- [ ] Texto do e-mail: "Seu plano {plano} anual vai até {data} e não renova sozinho. Para continuar, renove por R$ {valor}, no Pix ou em até 12x no cartão."
- [ ] Falhar; implementar; passar; commit.

### Task 9: estorno e valor do Salão
**Files:** criar `anual.admin.ts`; alterar `routes/admin.ts`, `validators/schemas/adminSchemas.ts`, `integrations/asaas/service.ts`; testes `anualAdmin.test.ts`, `adminPainelRotas.test.ts`.

**Produces:**
- `asaasService.estornarParcelamento(id: string)` e `asaasService.estornarCobranca(id: string)`, nos caminhos registrados na Task 1;
- `POST /admin/subscriptions/:id/anual/:contratoId/estornar` `{ reason, confirmation, foraDoPrazo?: boolean }`;
- `PATCH /admin/subscriptions/:id/valor-anual-salao` `{ valor, reason, confirmation }` → `metadata.valorAnualCombinado`.

- [ ] Testes: pede o estorno e **não** muda a conta (quem muda é o aviso do Asaas); depois de 7 dias sem `foraDoPrazo` → 409 `FORA_DO_PRAZO`; contrato com upgrade pago → estorna os dois, upgrade primeiro; contrato com renovação posterior → 409 `ESTORNE_O_MAIS_RECENTE`; contrato de outro negócio → 404; saldo insuficiente → mensagem do Asaas; auditoria `ANUAL_REFUND_REQUESTED` e `SALAO_ANNUAL_VALUE_SET`.
- [ ] Falhar; implementar; passar; commit.

### Task 10: receita e detalhe no painel
**Files:** alterar `painel.repository.ts`, `painel.rules.ts`, `painel.service.ts`; `frontend/src/lib/adminApi.ts`, `components/admin/detalhe/{AcoesSuperAdmin,CartoesNegocio,LinhaDoTempoCobranca}.tsx`, `lib/adminRotulos.ts`, rotas BFF em `app/api/admin/subscriptions/[id]/`; testes `adminPainelRules.test.ts`, `adminPainelRepository.test.ts` e os das telas.

**Produces:** `LinhaNegocio` ganha `ciclo: 'mensal' | 'anual'`, `receitaAnualMes: number`, `alertaAnual: string | null`; `TipoAlerta` ganha `'anual'`.

- [ ] Testes: Equipe anual de R$ 958,80 → MRR 79,90; Solo anual com upgrade → soma das receitas; pago e ainda não iniciado → 0; `ultimo_valor_pago` ignora `tipo='anual'`; mês anterior coberto pelo contrato conta como pago; anual não renovado conta como churn; LTV soma os R$ 958,80 uma vez; alerta com menos de 30 dias aparece em "em risco".
- [ ] Tela: ciclo, data de fim, contratos, "Estornar anual" com o aviso "Dentro/Fora dos 7 dias" e "Definir valor anual do Salão".
- [ ] Conferir com teste que `indicadoAtivo` devolve `true` no 6º mês de um anual e `false` depois do estorno.
- [ ] Falhar; implementar; passar; commit. Abrir o PR.

---

## PR 4: telas

### Task 11: compra no painel
**Files:** criar `frontend/src/lib/anual.ts`, `components/planos/SeletorCiclo.tsx`, rotas BFF `app/api/billing/anual/{route,previa/route,[contratoId]/route}.ts`; alterar `app/pagamento/page.tsx`, `app/dashboard/planos/page.tsx`, `app/dashboard/planos/comparar/page.tsx`, `lib/billing.ts`, `lib/planoCobranca.ts`; testes das três telas e `SeletorCiclo.test.tsx`.

**Produces:** `type Ciclo = 'mensal' | 'anual'`; `anualAtivo(): boolean`; `anualApi.{previa,comprar,situacao}`; `<SeletorCiclo valor onChange />` (radiogroup com "Mensal" e "Anual · economize 20%").

- [ ] Testes:
  - chave desligada → nenhum texto "Anual" na tela;
  - abre em Mensal; escolher Anual mostra "R$ 79,90/mês", "R$ 958,80 por ano" e "Pix ou até 12x";
  - o resumo mostra desconto, data de início e data de fim antes de pagar;
  - Pix mostra o QR code e confirma sozinho; cartão leva ao `checkoutUrl` e, na volta, espera a confirmação;
  - anual vigente: "Seu plano vai até DD/MM/AAAA e não renova sozinho.", sem "Cancelar assinatura";
  - upgrade no meio do ano mostra a diferença e a mesma data de fim;
  - "Renovar" só aparece com 30 dias ou menos;
  - Salão sem valor anual → "Falar com a gente".
- [ ] A asserção atual de `CompararPlanos.test.tsx` que proíbe "Anual" passa a valer para a chave desligada.
- [ ] Falhar; implementar; passar; commit.

### Task 12: faixa de renovação
**Files:** criar `components/assinatura/FaixaRenovacaoAnual.tsx`; montar onde `FaixaCortesia` é montada; teste próprio.
- [ ] Testes: 31 dias → não aparece; 30 → aparece com a data e o link para `/dashboard/planos`; equipe sem papel de dona não vê; carência → só a `FaixaContingencia`.
- [ ] Falhar; implementar; passar; commit.

### Task 13: páginas de venda, termos e chave
**Files:** alterar `components/marketing/PricingPlansSection.tsx`, `segmento/conteudos.ts`, `app/termos/page.tsx`, `frontend/Dockerfile`, `docker-compose.yml`, `docs/deploy-easypanel.md`, `docs/FUNCIONALIDADES.md`, `PLANOS.md`, `README.md`; testes `PricingPlansSection.test.tsx`, `promessasProibidas.test.ts`, `Termos.test.tsx`.

- [ ] Testes: no Mensal, "ou R$ 79,90/mês no anual (R$ 958,80 por ano)"; no Anual, valor por mês e total juntos; o link de cadastro leva o ciclo escolhido até `/pagamento`; chave desligada → páginas iguais às de hoje; "Sem contratos de fidelidade" vira "No plano mensal, sem fidelidade".
- [ ] Termos, seção 5: "No plano anual, o pagamento é único e libera 12 meses de acesso. Ele não renova sozinho. Você pode desistir em até 7 dias corridos do pagamento, na compra e em cada renovação anual, com devolução integral. Depois desse prazo, não há devolução proporcional, salvo quando a lei exigir, e o acesso continua até o fim do período pago."
- [ ] Conferir no navegador, computador e celular, claro e escuro; frontend completo em partes; commit. Abrir o PR.

---

## Task 14: ligar em produção
**Só com o dono presente e com autorização em cada passo.**
- [ ] Conferir a versão no ar pelo commit em `/health` e `/api/saude`, e a taxa do cartão na conta Asaas.
- [ ] Ligar `PLANO_ANUAL_ATIVO` só no backend. A tela segue escondida.
- [ ] Num negócio de teste do dono, definir valor anual do Salão baixo (ex.: R$ 24) e comprar em 2x. Conferir período, fatura, MRR e assinatura mensal removida.
- [ ] Estornar pelo SuperAdmin e conferir a volta ao estado anterior e se o Asaas devolve a taxa.
- [ ] Ligar `NEXT_PUBLIC_PLANO_ANUAL_ATIVO`, publicar e conferir a página de preços.
- [ ] Voltar atrás: desligar as duas chaves. Contratos pagos continuam valendo.
