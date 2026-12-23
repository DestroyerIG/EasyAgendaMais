# Clube no cartão com renovação automática: plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendada) ou superpowers:executing-plans para implementar este plano tarefa por tarefa. Os passos usam checkbox (`- [ ]`) para acompanhamento.

**Objetivo:** a cliente assina o clube no cartão pelo Mercado Pago do salão e passa a ser cobrada sozinha todo mês. Quando o cartão falha, ela recebe um Pix de plano B. O mesmo mês nunca fica pago duas vezes.

**Arquitetura:**
- A cobrança recorrente é uma assinatura `/preapproval` do Mercado Pago, criada com o token OAuth do salão, que já fica guardado em Recebimentos.
- Os avisos do Mercado Pago (assinatura, cobrança da assinatura e o pagamento do Pix de plano B) passam pela rota de webhook que já existe. Ela os encaminha para um serviço novo, `clubeCartao.service.ts`, dono da regra "quem pagar primeiro vale; o segundo pagamento é estornado".
- O contrato e as cobranças do clube continuam nas tabelas atuais e ganham colunas. A ativação e a renovação usam o mesmo `aplicarPagamento` de hoje.

**Tecnologias:**
- Backend: Node 24, TypeScript ESM, Express 4, Prisma 5 com SQL cru (`Prisma.sql`), Zod e vitest.
- Site: Next.js 15 com vitest e jsdom.
- Mercado Pago: REST com `fetch`, sem SDK.

**Desenho:** `docs/superpowers/specs/2026-12-23-clube-cartao-recorrente-design.md`

## Restrições globais

- Todo texto da interface, das mensagens de WhatsApp, dos PRs e dos commits é em português do Brasil.
- Nenhum dado de cartão passa pelos nossos servidores: a cliente digita o cartão só na página do Mercado Pago (`init_point`).
- O aviso do Mercado Pago só diz onde olhar. A prova é sempre a consulta ao Mercado Pago com o token do salão, como em `pagamentos.service.ts`.
- O token nunca entra em log, mensagem de erro ou URL.
- Sem o Mercado Pago conectado, ou com a chave do salão desligada, o clube no Pix funciona exatamente como hoje, sem mudança de comportamento.
- `payer_email` é obrigatório na assinatura. Na adesão no cartão, a cliente informa o e-mail, e a tela avisa: "Use este mesmo e-mail na página do Mercado Pago."
- Vale o primeiro pagamento aprovado de uma competência, seja cartão, Pix de plano B ou confirmação manual. Qualquer outro pagamento do Mercado Pago aprovado depois para a mesma competência é estornado. Um Pix de plano B que ainda não foi pago é cancelado.
- Referências externas:
  - assinatura: `clube:<contratoId>`;
  - Pix de plano B: `clube-pix:<cobrancaId>`.
- Valor novo na coluna `forma` de `clube_cobrancas`: `cartao_automatico`.
- A migração vai para produção antes do código, com backup e autorização.
- Testes do backend: `npx vitest run --no-file-parallelism <arquivos>`.
- Testes do site: `npx vitest run --pool=forks --maxWorkers=1 --testTimeout=20000 <pasta>`.
- Testes já existentes continuam passando sem mudar as verificações. Qualquer exceção é contada no PR.
- O `backend/.env` local aponta para produção: nunca rodar Prisma nem chamar o Mercado Pago com ele.

## Pontos de atenção na revisão

1. **Aviso repetido ou fora de ordem.** O mesmo pagamento avisado duas vezes, ou o aviso de cobrança chegando antes do aviso da assinatura autorizada, não pode pagar duas vezes nem perder o pagamento. O teste fica na Tarefa 3.
2. **Pagamento sem cobrança pendente.** Um pagamento aprovado para contrato sem cobrança pendente, por exemplo quando a dona confirmou à mão, deve ser estornado uma única vez, mesmo com o aviso repetido. O teste fica na Tarefa 3.
3. **Contrato cancelado com assinatura viva.** Se cancelar no Mercado Pago falhar (gateway fora do ar), a rotina tenta de novo até conseguir. Uma cobrança aprovada depois do cancelamento, para competência que não existe, é estornada. Os testes ficam nas Tarefas 3 e 6.
4. **Troca de cartão no meio do mês.** O link do cartão para quem já pagou o mês começa a cobrar só no próximo ciclo, e nunca cobra e estorna o mês atual. O teste fica na Tarefa 7.
5. **Token do salão revogado.** As chamadas falham com `GatewayTokenInvalido`, a conexão vai para "precisa reconectar" pelo caminho que já existe, e nada é marcado como pago ou estornado. O teste fica na Tarefa 3.

---

### Tarefa 1: Migração e modelo

**Arquivos:**
- Criar: `backend/prisma/migrations/20261223120000_clube_cartao/migration.sql`
- Modificar: `backend/prisma/schema.prisma` (modelos `Business`, `ClubeContrato` e `ClubeCobranca`)

**Interfaces:**
- Produz:
  - `businesses.clube_cartao_automatico boolean not null default false` → `Business.clubeCartaoAutomatico`
  - `clube_contratos.forma_cobranca varchar(10) not null default 'pix'` → `formaCobranca`
  - `clube_contratos.assinatura_gateway_id varchar(64) null unique` → `assinaturaGatewayId`
  - `clube_contratos.assinatura_status varchar(16) null` → `assinaturaStatus` (`pending` | `authorized` | `paused` | `cancelled`)
  - `clube_cobrancas.pagamento_gateway_id varchar(64) null unique` → `pagamentoGatewayId`
  - `clube_cobrancas.pix_gateway_id varchar(64) null` → `pixGatewayId`
  - `clube_cobrancas.motivo_recusa varchar(120) null` → `motivoRecusa`
  - Tabela `clube_estornos` (`id uuid pk`, `business_id uuid`, `contrato_id uuid`, `pagamento_gateway_id varchar(64) unique not null`, `valor numeric(10,2)`, `criado_em timestamptz default now()`) → modelo `ClubeEstorno`. Ela registra os estornos já pedidos, para o aviso repetido não estornar de novo.

- [ ] **Passo 1:** escrever a migração. Ela só adiciona colunas, sempre com `ADD COLUMN IF NOT EXISTS`, e a tabela, e faz o schema seguir o mesmo formato.
- [ ] **Passo 2:** `cd backend && npx prisma validate && npx prisma generate && npx tsc --noEmit -p .`. Esperado: sem erros. Não rodar `migrate`, porque o `.env` local é produção.
- [ ] **Passo 3:** fazer o commit `feat(clube): colunas da cobrança no cartão com renovação automática`.

### Tarefa 2: Assinaturas no adaptador do Mercado Pago

**Arquivos:**
- Modificar: `backend/src/modules/recebimentos/gateways/tipos.ts` e `backend/src/modules/recebimentos/gateways/mercadoPago.ts`
- Testar: `backend/src/__tests__/recebimentosMercadoPagoAssinatura.test.ts` (novo, com `fetch` simulado como em `recebimentosMercadoPago.test.ts`)

**Interfaces:**
- Produz, em `Gateway`:
  - `criarAssinatura(accessToken, a: { referencia: string; valor: number; descricao: string; pagadorEmail: string; voltaUrl: string; inicio?: Date }): Promise<{ idExterno: string; checkoutUrl: string }>`
    - Faz `POST /preapproval` com `reason`, `external_reference`, `payer_email`, `back_url`, `status: 'pending'` e `auto_recurring { frequency: 1, frequency_type: 'months', transaction_amount, currency_id: 'BRL', start_date? }`.
  - `consultarAssinatura(accessToken, id): Promise<{ id: string; status: string; referencia: string | null } | null>`, com `GET /preapproval/{id}`. Um 404 devolve `null`.
  - `cancelarAssinatura(accessToken, id): Promise<void>`, com `PUT /preapproval/{id}` e `{ status: 'cancelled' }`. Um 400 de assinatura já cancelada conta como sucesso.
  - `consultarCobrancaAssinatura(accessToken, id): Promise<CobrancaAssinatura | null>`, com `GET /authorized_payments/{id}`.
  - `listarCobrancasAssinatura(accessToken, assinaturaId): Promise<CobrancaAssinatura[]>`, com `GET /authorized_payments/search?preapproval_id=`.
  - `estornar(accessToken, pagamentoId): Promise<void>`, com `POST /v1/payments/{id}/refunds` e `X-Idempotency-Key: estorno-<id>`.
  - `cancelarPixOnline(accessToken, ordemId): Promise<void>`, com `POST /v1/orders/{id}/cancel`. Um 4xx de ordem já paga ou já encerrada conta como sucesso.
- Novo tipo em `tipos.ts`: `CobrancaAssinatura { id: string; assinaturaId: string; status: string; pagamento: PagamentoGateway | null; motivoRecusa: string | null }`. `motivoRecusa` vem de `rejection_code` ou `payment.status_detail`, nessa ordem.

- [ ] **Passo 1:** escrever os testes, um para cada método.
  - Confirmam a URL, o método e o corpo enviados, e a tradução da resposta.
  - `criarAssinatura` sem `init_point` lança `GatewayRecusou`.
  - 401 vira `GatewayTokenInvalido`.
  - `cancelarAssinatura` com 400 e a mensagem "You can not modify a cancelled preapproval" resolve sem lançar.
- [ ] **Passo 2:** rodar os testes. Esperado: falham, porque os métodos ainda não existem.
- [ ] **Passo 3:** implementar com o `chamar` e o `cabecalhoJson` que já existem. O valor vai em reais, com `centavos(valor)/100`.
- [ ] **Passo 4:** rodar os testes. Esperado: passam. `npx tsc --noEmit -p .` também passa sem erros.
- [ ] **Passo 5:** fazer o commit `feat(recebimentos): assinaturas, estorno e cancelamento de Pix no Mercado Pago`.

### Tarefa 3: Regra do pagamento do clube no cartão

**Arquivos:**
- Criar: `backend/src/modules/clube/clubeCartao.service.ts`
- Modificar: `backend/src/modules/clube/clube.service.ts`. Exportar `aplicarPagamento` (hoje privado), sem mudar a assinatura dele.
- Testar: `backend/src/__tests__/clubeCartao.test.ts` (novo, com Prisma e gateway simulados como em `clubeService.test.ts`)

**Interfaces:**
- Consome: os métodos da Tarefa 2, `conexaoService.tokenAtivo(businessId)`, `gatewayDe('mercadopago')` e `aplicarPagamento(tx, contratoId, competencia, hoje)`.
- Produz `clubeCartaoService`:
  - `registrarPagamento(businessId: string, contratoId: string, p: { pagamentoId: string; valor: number; forma: 'cartao_automatico' | 'pix'; ordemPixId?: string }): Promise<'pago' | 'repetido' | 'estornado'>`
    - Numa transação, com trava por contrato (`pg_advisory_xact_lock`, como em `travarAdesao`), procura uma cobrança com o mesmo `pagamentoGatewayId`. Se achar, devolve `repetido`.
    - Se não achar, paga a cobrança `pendente` mais antiga do contrato: `status 'paga'`, `forma`, `pagoEm`, `pagamentoGatewayId`, `motivoRecusa null`. Depois chama `aplicarPagamento` e devolve `pago`. Se havia um Pix de plano B aberto (`pixGatewayId`) e quem pagou foi o cartão, ou o contrário, cancela a ordem com `cancelarPixOnline` fora da transação.
    - Sem cobrança pendente, grava em `clube_estornos` (o índice único em `pagamento_gateway_id` impede repetir), chama `estornar`, avisa a dona com `type 'clube_estorno'` e o título "Pagamento em dobro estornado", e devolve `estornado`.
    - Se `estornar` falhar, a linha de `clube_estornos` é apagada, para a próxima conferência tentar de novo.
  - `registrarRecusa(businessId, contratoId, motivo: string): Promise<void>`: grava `motivoRecusa` na cobrança pendente mais antiga.
  - `aoAvisoAssinatura(businessId, assinaturaId): Promise<void>`
    - Consulta a assinatura, acha o contrato pela `referencia` `clube:<id>` do mesmo negócio e grava `assinaturaStatus`.
    - Se o status é `authorized` e o contrato tinha outra `assinaturaGatewayId`, cancela a antiga e grava a nova, com `formaCobranca 'cartao'`.
    - Se o status é `cancelled` e o contrato está `ativo` ou `em_atraso`, cancela o contrato no fim do ciclo, como o `cancelar` de hoje, e avisa a dona com o título "Assinatura no cartão cancelada".
  - `aoAvisoCobrancaAssinatura(businessId, cobrancaAssinaturaId): Promise<void>`
    - Consulta a cobrança da assinatura e acha o contrato pela `assinaturaId`. Se não achar, consulta a assinatura e usa a referência dela, porque os avisos podem chegar fora de ordem.
    - Pagamento `approved` → `registrarPagamento(forma 'cartao_automatico')`.
    - Pagamento `rejected` → `registrarRecusa`.
  - `aoPagamentoPix(businessId, cobrancaId, pagamento: PagamentoGateway): Promise<void>`: pagamento `approved` → `registrarPagamento(forma 'pix')` no contrato da cobrança.

- [ ] **Passo 1:** escrever os testes.
  - Cartão aprovado paga a pendente mais antiga e chama `aplicarPagamento`.
  - O mesmo `pagamentoId` duas vezes devolve `repetido` e não chama `aplicarPagamento` de novo.
  - Pix pago e depois cartão aprovado: o cartão é `estornado`, `estornar` é chamado uma vez, e um terceiro aviso igual não estorna de novo (ponto de atenção 2).
  - Cartão aprovado com Pix de plano B aberto: chama `cancelarPixOnline` com o `pixGatewayId`.
  - O aviso de cobrança chega antes da assinatura ter o id gravado no contrato e mesmo assim paga, pela referência (ponto de atenção 1).
  - Assinatura `cancelled` cancela o contrato no fim do ciclo e avisa a dona.
  - Assinatura `authorized` nova cancela a antiga.
  - `GatewayTokenInvalido` ao consultar: nada é pago nem estornado (ponto de atenção 5).
  - Falha ao estornar apaga a linha de `clube_estornos`.
- [ ] **Passo 2:** rodar os testes. Esperado: falham.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** rodar `clubeCartao.test.ts` e `clubeService.test.ts`. Esperado: passam.
- [ ] **Passo 5:** fazer o commit `feat(clube): pagamento do cartão automático, com estorno do mês pago em dobro`.

### Tarefa 4: Avisos do Mercado Pago chegam ao clube

**Arquivos:**
- Modificar:
  - `backend/src/modules/recebimentos/recebimentos.controller.ts` (`webhookMercadoPago`)
  - `backend/src/modules/recebimentos/pagamentos.service.ts` (`processarAviso`)
- Testar: acrescentar casos novos a `backend/src/__tests__/recebimentosPagamentos.test.ts`, sem alterar os existentes, e criar `backend/src/__tests__/recebimentosWebhookClube.test.ts`.

**Interfaces:**
- Consome: `clubeCartaoService` (Tarefa 3).
- Produz: `processarAviso({ contaId, tipo: 'order' | 'payment' | 'subscription_preapproval' | 'subscription_authorized_payment', recursoId })`.

- [ ] **Passo 1:** escrever os testes.
  - O controller aceita `subscription_preapproval` com id alfanumérico e `subscription_authorized_payment` com id numérico, e continua ignorando os outros tipos.
  - `processarAviso`:
    - `subscription_preapproval` → `aoAvisoAssinatura`;
    - `subscription_authorized_payment` → `aoAvisoCobrancaAssinatura`;
    - `payment` com referência `clube-pix:<uuid>` de cobrança do mesmo negócio → `aoPagamentoPix`;
    - referência de cobrança de outro negócio → ignorada.
  - O sinal (referência UUID pura) segue exatamente como hoje.
- [ ] **Passo 2:** rodar os testes. Esperado: falham.
- [ ] **Passo 3:** implementar. O roteamento pela referência fica antes do `UUID.test` que já existe.
- [ ] **Passo 4:** rodar `recebimentosPagamentos.test.ts` e `recebimentosWebhookClube.test.ts`. Esperado: passam.
- [ ] **Passo 5:** fazer o commit `feat(recebimentos): avisos de assinatura e do Pix do clube`.

### Tarefa 5: Ligar o cartão e aderir pelo cartão (backend)

**Arquivos:**
- Modificar:
  - `backend/src/modules/clube/clube.types.ts`: `AdesaoSchema` ganha `forma: z.enum(['pix','cartao']).default('pix')` e `email: z.string().email().max(255).optional()`, com `superRefine` que exige o e-mail quando `forma === 'cartao'` (mensagem "Informe seu e-mail"). Entra também o `ConfiguracaoClubeSchema = { cartaoAutomatico: boolean }`.
  - `backend/src/modules/clube/clube.public.service.ts`: `vitrine`, `oferta` e `aderir`.
  - `backend/src/modules/clube/clube.service.ts`, `clube.controller.ts` e `clube.routes.ts`: `GET` e `PUT /clube/configuracao`.
- Testar: casos novos em `backend/src/__tests__/clubeRoutes.test.ts` e `backend/src/__tests__/clubeAdesaoCartao.test.ts` (novo).

**Interfaces:**
- Consome: `criarAssinatura` (Tarefa 2).
- Produz:
  - `GET /clube/configuracao` → `{ cartaoAutomatico: boolean; mercadoPagoConectado: boolean }`
  - `PUT /clube/configuracao`, só para a dona. Recusa `cartaoAutomatico: true` sem Mercado Pago conectado, com 409 e a mensagem "Conecte o Mercado Pago em Recebimentos para cobrar no cartão".
  - `oferta()` e `vitrine()` devolvem `aceitaCartao: boolean`, que é `clubeCartaoAutomatico` com conexão ativa.
  - `aderir(...)` com `forma 'cartao'` devolve `{ ...o de hoje, checkoutUrl: string }`. Ele:
    - grava `client.email` se estiver vazio;
    - cria o contrato com `formaCobranca 'cartao'` e a cobrança da competência de hoje sem `pixCopiaCola`;
    - chama `criarAssinatura` com `referencia 'clube:<contratoId>'`, `valor` igual ao preço da oferta, `descricao` igual ao nome da oferta e `voltaUrl` igual a `${FRONTEND_URL}/agendar/<slug>/clube/<ofertaId>?cartao=voltou`;
    - grava `assinaturaGatewayId` e `assinaturaStatus 'pending'`.
  - O aviso da dona na adesão pelo cartão é "Nova adesão no cartão: ativa sozinha quando o Mercado Pago aprovar".
  - Se o Mercado Pago recusar a criação, por conta não verificada por exemplo, devolve 409 "O pagamento no cartão não está disponível agora. Escolha o Pix." e não cria o contrato. O `criarAssinatura` roda antes de confirmar a transação, ou o contrato é desfeito na falha.

- [ ] **Passo 1:** escrever os testes.
  - Com a chave desligada, `aceitaCartao` é `false` e uma adesão no cartão recebe 409.
  - Cartão sem e-mail recebe 400 com "Informe seu e-mail".
  - Cartão com e-mail cria o contrato, chama `criarAssinatura` com a referência e a volta certas e devolve `checkoutUrl`.
  - Mercado Pago recusando: 409 e nenhum contrato criado.
  - A adesão no Pix fica idêntica à de hoje.
  - `PUT /configuracao` sem Mercado Pago conectado recebe 409.
- [ ] **Passo 2:** rodar os testes. Esperado: falham.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** rodar `clubeRoutes.test.ts`, `clubeAdesaoCartao.test.ts` e `clubeService.test.ts`. Esperado: passam.
- [ ] **Passo 5:** fazer o commit `feat(clube): adesão no cartão com renovação automática`.

### Tarefa 6: Rotina, plano B e cancelamento

**Arquivos:**
- Modificar: `backend/src/modules/clube/clube.service.ts` (`rotina`, `gerarCobrancasDoCiclo`, `cancelar`, `cancelarAdesoesVencidas`) e `clube.repository.ts`
- Testar: casos novos em `backend/src/__tests__/clubeService.test.ts` e `backend/src/__tests__/clubeCartaoRotina.test.ts` (novo)

**Interfaces:**
- Consome: as Tarefas 2 e 3.
- Produz: o comportamento abaixo, sem novas funções públicas além das que já existem.
  - `gerarCobrancasDoCiclo`: para contrato com `formaCobranca 'cartao'`, cria a cobrança com `pixCopiaCola: null` e **não** chama `enviarCobranca`.
  - Plano B, em `rotina`: para contrato no cartão com cobrança `pendente` cujo `vencimento <= hoje` e sem `pixGatewayId`:
    - chama `criarPix` com `cobrancaId: 'clube-pix:<id>'`, `pagadorEmail` igual a `client.email`, `venceEm` igual a `vencimento + 7 dias` e descrição igual ao nome da oferta;
    - grava `pixGatewayId` e `pixCopiaCola`;
    - manda o WhatsApp com o texto: "Não conseguimos cobrar seu cartão para o clube {oferta}. Pague por este Pix para continuar usando: {copia e cola}";
    - roda uma vez só por cobrança.
  - Conferência, em `rotina`: para contrato no cartão com cobrança pendente, `listarCobrancasAssinatura` e, para cada aprovada, `registrarPagamento`. Para cobrança com `pixGatewayId`, `buscarPorReferencia('clube-pix:<id>')` → `aoPagamentoPix`.
  - `cancelar`: depois da transação de hoje, chama `cancelarAssinatura` se houver `assinaturaGatewayId`. Na falha, só registra o erro, e a rotina tenta de novo para contratos `cancelado` com `assinaturaStatus` diferente de `cancelled`.
  - `cancelarAdesoesVencidas`: cancela também a assinatura `pending` no Mercado Pago.

- [ ] **Passo 1:** escrever os testes.
  - Contrato no cartão: a cobrança do ciclo é criada sem Pix e sem WhatsApp.
  - Contrato no Pix: igual a hoje.
  - No dia do vencimento sem pagamento: um Pix de plano B e um WhatsApp com o texto acima. Uma segunda rodada não gera outro.
  - O contrato no cartão entra em atraso pela regra de hoje.
  - A conferência encontra uma cobrança aprovada sem aviso e paga.
  - Cancelar pela dona chama `cancelarAssinatura`. Uma falha nessa chamada é tentada de novo pela rotina (ponto de atenção 3).
  - A adesão no cartão vencida cancela a assinatura `pending`.
- [ ] **Passo 2:** rodar os testes. Esperado: falham.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** rodar `clubeService.test.ts`, `clubeCartaoRotina.test.ts` e `clubeCartao.test.ts`. Esperado: passam.
- [ ] **Passo 5:** fazer o commit `feat(clube): rotina do cartão automático, Pix de plano B e cancelamento`.

### Tarefa 7: Painel: dados do cartão e link do cartão (backend)

**Arquivos:**
- Modificar:
  - `backend/src/modules/clube/clube.types.ts`: `ContratoDto` ganha `formaCobranca`, `assinaturaStatus` e `motivoRecusa` (da última cobrança). `CobrancaDto` aceita `forma 'cartao_automatico'`.
  - `clube.service.ts`, `clube.controller.ts` e `clube.routes.ts`: `POST /clube/contratos/:id/link-cartao`, só para a dona, com corpo `{ email }`.
- Testar: casos novos em `backend/src/__tests__/clubeRoutes.test.ts` e `clubeCartao.test.ts`.

**Interfaces:**
- Produz: `linkCartao(businessId, contratoId, email): Promise<{ checkoutUrl: string }>`.
  - Só vale para contrato `ativo` ou `em_atraso` do tipo `clube`.
  - Grava o e-mail na cliente.
  - Cria a assinatura com `referencia 'clube:<contratoId>'`. Se o contrato tem cobrança `pendente`, a assinatura começa já. Se não tem, começa em `cicloFim + 1 dia`.
  - Manda o WhatsApp: "Para pagar o clube {oferta} no cartão, com renovação automática, cadastre seu cartão aqui: {link}".
  - O contrato só passa para `formaCobranca 'cartao'` no aviso `authorized` (Tarefa 3).
  - Sem Mercado Pago conectado: 409, com a mesma mensagem da Tarefa 5.

- [ ] **Passo 1:** escrever os testes.
  - Contrato ativo e com o mês pago: `inicio` igual a `cicloFim + 1` (ponto de atenção 4).
  - Contrato em atraso: começa já, sem `inicio`.
  - Pacote: 409.
  - A lista de contratos devolve `formaCobranca`, `assinaturaStatus` e `motivoRecusa`.
- [ ] **Passo 2:** rodar os testes. Esperado: falham.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** rodar os testes. Esperado: passam. Rodar também a suíte inteira do backend e o `tsc`.
- [ ] **Passo 5:** fazer o commit `feat(clube): link do cartão para assinantes e dados da assinatura no painel`.

### Tarefa 8: Telas

**Arquivos:**
- Modificar:
  - `frontend/src/lib/clube.ts`: tipos e chamadas `configuracao()`, `salvarConfiguracao()` e `linkCartao()`; `aderir` passa a aceitar `forma` e `email`.
  - `frontend/src/components/clube/PlanosModule.tsx`: chave "Cobrar no cartão com renovação automática".
    - Desligada e sem Mercado Pago: texto "Conecte o Mercado Pago em Recebimentos" com link para `/dashboard/configuracoes/recebimentos`.
  - `frontend/src/components/clube/AdesaoClube.tsx`: escolha "Pix todo mês" ou "Cartão, renova sozinho".
    - Só aparece com `aceitaCartao`.
    - No cartão: campo de e-mail obrigatório, com a dica "Use este mesmo e-mail na página do Mercado Pago."
    - No envio: `window.location.assign(checkoutUrl)`.
    - Com `?cartao=voltou`: mostra "Recebemos seu cadastro no cartão. Seu clube ativa assim que o Mercado Pago confirmar."
  - `frontend/src/components/clube/AssinantesModule.tsx`:
    - forma "Cartão automático";
    - a recusa aparece como "Cartão recusado: {motivo}";
    - ação "Enviar link do cartão", que abre um modal com o e-mail.
  - Rotas BFF novas, no padrão `proxyRequest` das rotas vizinhas:
    - `frontend/src/app/api/clube/configuracao/route.ts` (GET e PUT);
    - `frontend/src/app/api/clube/contratos/[id]/link-cartao/route.ts` (POST).
- Testar: casos novos em `frontend/src/components/clube/__tests__/Clube.test.tsx` e um arquivo novo, `AdesaoClubeCartao.test.tsx`.

- [ ] **Passo 1:** escrever os testes.
  - A chave aparece e salva.
  - Sem Mercado Pago: aparece o link para Recebimentos, sem a chave.
  - Adesão:
    - sem `aceitaCartao`, não há escolha;
    - no cartão sem e-mail, mostra "Informe seu e-mail";
    - no cartão com e-mail, chama `aderir({ forma: 'cartao', email })` e redireciona;
    - com `?cartao=voltou`, mostra a mensagem.
  - Assinantes:
    - mostra "Cartão automático" e "Cartão recusado: …";
    - "Enviar link do cartão" chama `linkCartao`.
- [ ] **Passo 2:** rodar os testes. Esperado: falham.
- [ ] **Passo 3:** implementar.
- [ ] **Passo 4:** rodar `src/components/clube`, `src/app` e `src/__tests__`. Esperado: passam. `npx tsc --noEmit -p .` e o eslint dos arquivos alterados também passam sem erros.
- [ ] **Passo 5:** fazer o commit `feat(clube): telas do cartão com renovação automática`.

### Tarefa 9: Documentação e preparo para produção

**Arquivos:**
- Modificar:
  - `docs/FUNCIONALIDADES.md`: na seção Clube e pacotes e na Adesão ao clube, descrever o cartão automático, o plano B e o estorno.
  - `docs/deploy-easypanel.md`: passo manual de ligar, no aplicativo do Mercado Pago, os avisos `subscription_preapproval` e `subscription_authorized_payment`.

- [ ] **Passo 1:** escrever os textos.
- [ ] **Passo 2:** rodar as suítes completas, em partes: o backend inteiro e o site por pastas.
- [ ] **Passo 3:** fazer o commit `docs(clube): cartão com renovação automática`.

## Antes de ligar em produção (com o dono)
1. Backup do banco e autorização para a migração da Tarefa 1, que vai antes do código.
2. Ligar os avisos de assinatura no aplicativo do Mercado Pago.
3. Teste real com um salão de teste: adesão no cartão, cobrança aprovada, cancelamento, e o estorno conferido no extrato do Mercado Pago.
