# Programa de embaixadores — etapa 2: cortesia com prazo no admin (design)

## Intenção
Dar uso gratuito do EasyAgenda+ a embaixadores aprovados (e, se preciso, a outros parceiros) de um jeito que **não seja desfeito pelas rotinas de cobrança**, **não conte como pagante no MRR**, **tenha prazo** e **volte sozinho ao fluxo normal** quando vencer. Hoje o atalho (Mudar plano + Mudar status "Ativa") é desfeito pela rotina de Pix vencido, entra no MRR e não tem prazo. Cupom de 100% não serve (Asaas não cobra R$ 0 e o cupom não tem prazo).

A recompensa do programa é a **cortesia renovada por desempenho**: renova se o embaixador trouxer **3 pagantes** no período. A contagem dos pagantes é da etapa 3; esta etapa guarda os períodos para que ela seja possível.

## Objetivos
- No detalhe do negócio (`/admin/negocios/[id]`), ações **Conceder cortesia**, **Renovar cortesia** e **Encerrar cortesia**, com plano (`basico | profissional | premium`), prazo (**1, 3, 6 ou 12 meses, ou sem prazo**) e motivo (mínimo 5 caracteres).
- Enquanto a cortesia vale, o negócio tem acesso total no plano escolhido, mesmo que as rotinas ou o Asaas mudem o status de cobrança.
- Conta em cortesia aparece com status **"Cortesia"** no admin, com **filtro** na lista de negócios, e **fora do MRR / pagantes**.
- **Cartão ativo no Asaas** (decisão do usuário, opção 1): a próxima cobrança do cartão é **adiada para o dia em que a cortesia acaba**; ao vencer, a cobrança volta sozinha. Cortesia **sem prazo** com cartão ativo **cancela** a assinatura no Asaas.
- Ao vencer (ou ao encerrar), a conta **volta ao fluxo normal**.
- O dono vê na tela de assinatura que está em cortesia e até quando, e é avisado nos últimos 7 dias.

## Não objetivos
- Contar pagantes por embaixador, `?ref`, renovação automática por desempenho (etapa 3).
- Painel do embaixador (etapa 4).
- Encerrar a cortesia automaticamente quando o embaixador é pausado/encerrado na aba Embaixadores (o admin encerra à mão).

## Anti-objetivos
- Cliente em cortesia ser cobrado pelo Asaas, ou bloqueado por rotina de cobrança durante o prazo.
- Cortesia entrar no MRR ou na contagem de pagantes.
- Cortesia vencida deixar a conta num estado inconsistente (plano errado no Asaas, acesso liberado para sempre).

## Abordagens
1. **Tabela `cortesias` com histórico + `businesses.cortesia_id` apontando a ativa** (escolhida pelo usuário): cada concessão/renovação é uma linha com início e fim; a etapa 3 conta os pagantes por período a partir dela.
2. Colunas `cortesia_*` em `businesses`: mais simples, histórico só na auditoria; dificulta a etapa 3. Descartada.
3. Reaproveitar o teste grátis (`trialing`): a rotina das 3h expira, o admin conta como teste e o dono veria "seu teste acaba em…". Descartada.

## Design

### Dados (migração Prisma, SQL cru como em embaixadores)
- `cortesias`: `id`, `business_id` (FK, cascade), `embaixador_id` (FK `embaixadores`, null, set null), `plano`, `inicio timestamptz`, `fim timestamptz null` (null = sem prazo), `motivo text`, `plano_anterior`, `status_assinatura_anterior`, `cartao_adiado bool`, `assinatura_cancelada bool`, `situacao` (`ativa | renovada | vencida | encerrada`, CHECK), `concedida_em timestamptz`, `concedida_por uuid`, `encerrada_em`, `encerrada_por`, `criado_em`, `atualizado_em`. Índices: `(business_id, inicio DESC)`, parcial único `(business_id) WHERE situacao = 'ativa'` (no máximo uma ativa por negócio), `(situacao, fim)` para a rotina. RLS ligada.
- `businesses.cortesia_id uuid null` (FK `cortesias`, set null).

### Regras (puras e testadas)
- `inicioDaCortesia(agora, fimDoPeriodoPago) → Date`: o maior entre agora e o fim do período já pago (decisão do usuário, 2a: os dias pagos não se perdem — pagou até 10/01 e ganhou 3 meses → cortesia de 10/01 a 10/04, cartão volta a cobrar em 10/04).
- `fimDaCortesia(inicio, prazo: 1|3|6|12|null) → Date|null` (meses de calendário, fuso America/Sao_Paulo).
- O acesso em cortesia vale desde a concessão (`concedida_em`), mesmo quando o `inicio` do período é futuro; `inicio`/`fim` são o período que a etapa 3 usa para contar pagantes.
- Conceder só sem cortesia ativa (com ativa → 409, usar Renovar). Renovar só com ativa; o novo período começa no fim do atual (ou agora, se sem prazo → passa a ter prazo a partir de agora) e a linha anterior vira `renovada`.
- `calcularEstadoConta` recebe `emCortesia` (cortesia ativa e `fim` nulo ou futuro) e devolve `ativa` antes das regras de cobrança. O bloqueio pelo admin (`blocked`/inativo) continua valendo antes da cortesia.
- Pode conceder a qualquer negócio não bloqueado pelo admin (inclusive cancelado ou teste encerrado). *(decisão minha)*
- Painel: `statusAdmin` devolve `'cortesia'` (logo depois de `bloqueado_admin`); `ehPagante` é falso para cortesia; novo filtro `cortesia` na lista; detalhe mostra o bloco Cortesia (plano, até, motivo, embaixador, quem concedeu) e o histórico.

### Conceder
1. Valida (plano, prazo, motivo ≥ 5, sem ativa).
2. **Asaas antes do banco** (como `estenderTeste`): se cartão ativo (`payment_method = 'card'`, `provider_subscription_id`, sem `cancel_at_period_end`): com prazo → move a cobrança pendente para o `fim` e o `nextDueDate` da assinatura para o `fim`; sem prazo → cancela a assinatura. Pix com cobrança em aberto → cancela essa cobrança no Asaas. Se o Asaas recusar, nada muda.
3. Transação: insere a cortesia (guardando `plano_anterior`, `status_assinatura_anterior` e `concedida_em`), `businesses.plan = plano`, `subscription_status = 'active'`, `cortesia_id`; invalida o cache do estado da conta; auditoria `CORTESIA_CONCEDIDA`. O `plano_agendado` (downgrade) fica guardado e só é aplicado depois da cortesia. *(decisão minha)*

### Renovar
- Novo período começa no `fim` atual, com o prazo escolhido (1/3/6/12 meses ou sem prazo); a linha anterior vira `renovada`.
- Cartão adiado: a cobrança vai de novo para o novo `fim`; renovação sem prazo cancela a assinatura no Asaas.
4. `embaixador_id`: liga sozinho ao embaixador **aprovado** cujo `business_id` é o negócio, se houver.

### Vencer / encerrar (mesmo caminho)
- Rotina diária (cron 03:10) pega `situacao = 'ativa' AND fim <= now()`; "Encerrar cortesia" faz o mesmo na hora, com motivo.
- **Encerrar antes do prazo com cartão adiado** (decisão do usuário, 1a): traz a cobrança pendente e o `nextDueDate` para hoje no Asaas, antes de gravar; se o Asaas recusar, nada muda.
- Restaura `businesses.plan = plano_anterior`, zera `cortesia_id`, marca `vencida`/`encerrada`.
- Status: `cartao_adiado` → `status_assinatura_anterior` (`active`, ou `trialing` para teste com cartão; o Asaas cobra no dia e falha segue o fluxo normal). Demais → `incomplete` (o estado da conta cai em "assine" — teste encerrado ou cobrança, conforme já pagou). *(decisão minha)*
- Auditoria `CORTESIA_VENCIDA` / `CORTESIA_ENCERRADA`.

### Rotinas que precisam ignorar cortesia
- `expireOneTimeSubscriptions` (cron de hora em hora, :15) e a expiração de trials (03:00): `AND cortesia_id IS NULL`.
- `aplicarDowngradesVencidos` (cron :20) ignora quem tem `cortesia_id`. *(decisão minha)*
- `updateSubscriptionFromProvider` (webhooks e resync) não reescreve `plan` de quem tem `cortesia_id`; o status pode mudar, mas o acesso fica garantido pelo `emCortesia` e, ao vencer, o status é reescrito como acima. *(decisão minha)*
- Rotas do dono que mexem na assinatura (checkout, troca de plano, cancelar, trocar cartão) respondem 409 `EM_CORTESIA` ("Você está em cortesia até …") enquanto houver cortesia ativa. *(decisão minha)*

### Frontend
- Admin: em `AcoesSuperAdmin`, ações Conceder / Renovar / Encerrar (via `AcaoComMotivoModal`, com escolha de plano e de prazo); bloco "Cortesia" no detalhe; filtro e rótulo "Cortesia" na lista `/admin/negocios`; na aba Embaixadores, link "Abrir negócio" quando há `negocioId`.
- Dono: `/dashboard/assinatura` mostra "Plano de cortesia (Profissional) até 14/06/2027" (ou "sem prazo") e não oferece pagamento durante a cortesia; nos últimos 7 dias, faixa no painel "Sua cortesia termina em X dias" com o que acontece depois (cartão: a cobrança volta; sem cartão: escolher um plano).
- Testes vitest em regras, service (Asaas mockado), rotas admin, rotina de vencimento e telas.

## Fica para quem implementa
Endpoint exato (sugestão: `POST /admin/tenants/:id/cortesia`, `/cortesia/renovar`, `/cortesia/encerrar`); texto final das telas; nome das funções de cancelar cobrança Pix/assinatura no `asaasService` (reaproveitar as existentes).

## Ajustes da revisão final (2026-12-15)
- **Pix é cobrança avulsa por mês, não assinatura**: Pix e diferença de upgrade em aberto são cancelados no Asaas ao conceder (e ao renovar).
- Plano e status que o Asaas mandar durante a cortesia são guardados na linha da cortesia (`plano_anterior`, `status_assinatura_anterior`) e aplicados no fim; `businesses` fica com o plano da cortesia e `active`.
- Encerrar antes do prazo: a cobrança adiada volta para hoje **ou para o fim dos dias já pagos**, o que vier depois. No fim da cortesia, quem ainda tem dias pagos (ou de teste) continua com acesso até eles acabarem.
- Com a conta bloqueada pelo admin, renovar e encerrar respondem 409 `NEGOCIO_BLOQUEADO`. Em cortesia, "Mudar plano" e "Mudar status" do admin respondem 409 `EM_CORTESIA`; "Cancelar assinatura" continua disponível.
