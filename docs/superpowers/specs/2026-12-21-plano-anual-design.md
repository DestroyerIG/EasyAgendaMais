# Plano anual: design

**Data:** 21/12/2026. **Estado:** aguardando aprovação.

## Por quê
O AppBarber cobra R$ 109,90/mês de 2 a 5 profissionais, ou R$ 76,90/mês no anual. O Equipe custa R$ 99,90: ganha no mensal e perde no anual. O plano anual fecha essa diferença já na tela de preços, sem depender de atendimento.

## Decidido pelo dono
- 20% de desconto: **Solo R$ 478,80/ano** (R$ 39,90/mês) e **Equipe R$ 958,80/ano** (R$ 79,90/mês).
- Salão continua sob consulta, também no anual.
- Pix à vista ou cartão em até 12x, pelo Asaas.
- 7 dias para desistir com reembolso total. Depois disso, o acesso vai até o fim do período pago.
- **Sem renovação automática:** aviso 30 e 7 dias antes, e a cliente paga de novo.
- O mensal não muda: mesmo preço, sem fidelidade.
- Cobrança única que libera 12 meses.

## Fora do escopo
- Renovação automática, em 1x ou em 12x.
- Antecipação de recebíveis.
- Devolução proporcional depois dos 7 dias.
- Mudança nos preços mensais ou no teste grátis.

## O que não pode acontecer
- Cobrar o mensal e o anual ao mesmo tempo.
- Uma parcela do cartão estender ou encurtar o acesso.
- A cliente ser cobrada sem ter confirmado a renovação.
- O anual aparecer como receita de um mês só.
- O fluxo mensal atual mudar de comportamento.

## Abordagens consideradas
| Abordagem | A favor | Contra |
|---|---|---|
| **1. Cobrança única que libera 12 meses (escolhida)** | Venda sem atendimento; atende o 12x e a renovação confirmada | Mexe em pagamento, avisos e SuperAdmin |
| 2. Link de pagamento e liberação manual no SuperAdmin | Rápida para testar interesse | Cada venda depende do dono |
| 3. Assinatura `YEARLY` do Asaas | Já existe código de assinatura | Cobra o ano de uma vez e renova sozinha: contraria o que foi decidido |

## Como funciona hoje
- O pagamento confirmado chega em `billingService.handleAsaasWebhook` e o período vira **pagamento + 1 mês** (`resolveBillingPeriodFromPayment`).
- Cartão é assinatura mensal do Asaas (`POST /checkouts`, `RECURRENT`/`MONTHLY`). O negócio é achado pelo id do checkout.
- Pix é cobrança avulsa. `expireOneTimeSubscriptions` encerra o acesso no fim do período.
- O MRR usa o último valor pago (`painel.rules.ts`).

## Desenho

### Dados (migração só com adições)
Tabela nova `contratos_anuais`, uma linha por compra:

| Campo | Uso |
|---|---|
| `business_id`, `plano`, `finalidade` | `compra`, `renovacao` ou `upgrade` |
| `status` | `aguardando`, `pago`, `estornado`, `contestado` ou `cancelado` |
| `valor_tabela`, `desconto`, `valor_total` | Valores gravados na compra |
| `forma`, `parcelas` | `pix` ou `card`; 1 a 12 |
| `checkout_id`, `provider_payment_id`, `provider_installment_id` | Ligação com o Asaas |
| `inicio`, `fim` | Os 12 meses comprados |
| `estado_anterior` (JSON) | Plano, ciclo e fim do período de antes, para desfazer no reembolso |
| `aviso_30_em`, `aviso_7_em`, `pago_em`, datas de criação e atualização | Rotina e auditoria |

- `businesses.ciclo`: `mensal` (padrão) ou `anual`.
- `billing_payments`: uma única linha por contrato, com `tipo = 'anual'` e o valor total. As parcelas não criam linhas, para não repetir faturas nem somar receita.
- RLS ligado na tabela nova, como nas demais.

### Preço
- `precoAnual` no catálogo do backend, com cópia no frontend e o teste de igualdade que já existe. Os valores ficam escritos, não calculados.
- Salão: `metadata.valorAnualCombinado`, definido no SuperAdmin. Sem ele, o anual do Salão mostra "Falar com a gente".

### Compra
1. A cliente escolhe Mensal ou Anual, o plano e a forma de pagamento.
2. O backend cria o contrato `aguardando` e a cobrança:
   - **Pix:** cobrança avulsa com QR code, com `externalReference` terminando em `:anual:<id do contrato>`.
   - **Cartão:** checkout do Asaas com `DETACHED` e `INSTALLMENT`, até 12 parcelas. O contrato é achado pelo id do checkout.
3. O primeiro pagamento confirmado muda o contrato de `aguardando` para `pago` numa atualização atômica, que só acontece uma vez, e libera o acesso.
4. Só depois disso a assinatura mensal do cartão é removida no Asaas, e o Pix mensal em aberto é cancelado. Se a remoção falhar, a rotina tenta de novo e o SuperAdmin é avisado.

**Regra do período:** os 12 meses começam no fim do que a cliente já tem (teste ou mês pago), ou hoje, se não houver nada. Ela nunca perde dias, e renovar antes não custa nada. Data de fim em mês mais curto cai no último dia do mês.

- **No teste:** paga hoje, e o ano começa no fim do teste atual.
- **Plano maior que o atual:** vale na hora.
- **Plano menor:** vale no fim do mês pago, pelo `plano_agendado`, e respeita o limite de profissionais.
- **Em cortesia:** a compra fica indisponível até a cortesia acabar.
- **Dois pagamentos por engano:** os dois contam (24 meses) e o SuperAdmin é avisado para oferecer o reembolso.

### Avisos de pagamento do Asaas
O tratamento do anual vem **antes** do fluxo mensal e termina ali. As cobranças mensais seguem o código de hoje.

| Aviso | Efeito |
|---|---|
| Primeira parcela ou Pix confirmado | Libera os 12 meses |
| Outras parcelas, ou o mesmo aviso repetido | Só log |
| Cobrança vencida ou apagada, com contrato `aguardando` | Contrato `cancelado`; a conta não muda |
| Estorno total | Contrato `estornado`; volta ao estado anterior |
| Contestação no cartão | Contrato `contestado`, conta em carência de 7 dias e alerta no SuperAdmin |

### Troca de plano no meio do ano
- **Upgrade:** diferença entre os preços anuais × dias restantes ÷ 365, no Pix ou no cartão em até 12x. Não muda a data de fim. Exemplo: Solo para Equipe com 6 meses restantes (182 dias) custa R$ 239,34.
- **Upgrade para o Salão:** exige o valor anual combinado.
- **Downgrade:** escolhido na renovação. Não há devolução.
- **Voltar ao mensal:** no fim do ano, pelo checkout normal.

### Renovação
- Rotina diária avisa a dona por e-mail e no sino, 30 e 7 dias antes, uma vez cada. A partir dos 30 dias, uma faixa no painel leva ao pagamento.
- Renovar usa o preço de tabela do dia. Os avisos mostram o valor.
- Quem não renova entra na carência de 7 dias que já existe e depois é bloqueada, sem perder dados.
- `expireOneTimeSubscriptions` passa a incluir `ciclo = 'anual'`, também no cartão.
- "Cancelar assinatura" não aparece no anual. A tela diz: "Seu plano vai até DD/MM/AAAA e não renova sozinho."

### Reembolso
Segue o que os termos já preveem: a cliente pede por e-mail. Os 7 dias contam do pagamento e valem na compra e em cada renovação anual (no mensal, só no primeiro pagamento, como hoje).
- O SuperAdmin ganha a ação "Estornar anual", com motivo e registro na auditoria. Ela mostra se o pedido está dentro dos 7 dias.
- Cartão: `POST /installments/{id}/refund` (ou o estorno da cobrança, em 1x). Pix: estorno da cobrança.
- A conta só muda quando o Asaas confirma. A cliente volta ao plano e ao prazo anteriores. Se o prazo já passou, escolhe um plano para continuar.
- Se houve upgrade no período, os dois contratos são estornados.

### Cupom e indicação
- O desconto continua equivalente ao da **primeira mensalidade**: é calculado sobre o preço mensal e abatido uma vez do total anual. No Equipe, os 30% da indicação dão R$ 29,97, e o ano sai por R$ 928,83.
- Não vale em renovação nem em upgrade. Vale o maior entre cupom e indicação, como hoje.
- Cupom de 100% abate no máximo uma mensalidade e não libera um ano grátis.
- Quem comprou o anual conta como indicado pagante e ativo durante todo o ano. Isso precisa ser conferido com a gratuidade dos embaixadores, em `feat/embaixadores-gratuidade-ativos`.

### Telas
```
        ( Mensal )  [ Anual · economize 20% ]

  Solo                     Equipe
  R$ 39,90/mês             R$ 79,90/mês
  R$ 478,80 por ano        R$ 958,80 por ano
  Pix ou até 12x           Pix ou até 12x
  Economize R$ 120         Economize R$ 240
```
- Abre em **Mensal**, com "ou R$ 79,90/mês no anual" abaixo do preço. O total do ano aparece sempre junto do valor por mês.
- Telas: página inicial, páginas de segmento, `/pagamento`, `/dashboard/planos`, comparação e faturas.
- Textos: "sem fidelidade" passa a falar do mensal. Os termos ganham as regras do anual.
- SuperAdmin: ciclo, data de fim, contratos, valor anual do Salão e estorno.

### Receita no painel
O MRR do anual é o valor total ÷ 12, do início ao fim do contrato. O negócio conta como pagante em todos esses meses, e só entra como perda se não renovar.

## Conferir no sandbox antes de construir
A documentação do Asaas não responde a tudo. A primeira etapa confere, com registro em `docs/design/`:
1. Quais avisos chegam no 12x e se todas as parcelas são confirmadas juntas.
2. Se as cobranças trazem `checkoutSession`, `installment` e `installmentNumber`.
3. Se a página do Asaas mostra as parcelas sem juros para a cliente.
4. O que chega no estorno total e na contestação.
5. O que acontece com um checkout abandonado.

Se o resultado contrariar este desenho, ele é revisto antes de seguir. O `.env` local aponta para produção: os testes usam chave e endereço do sandbox informados à parte.

## Entrega
Uma chave `PLANO_ANUAL_ATIVO`, desligada por padrão, esconde a oferta. Contratos já pagos continuam funcionando com ela desligada.

1. Conferência no sandbox.
2. Dados, preço, compra e avisos de pagamento.
3. Renovação, upgrade, estorno e receita no SuperAdmin.
4. Telas de venda, termos e documentação.
5. Compra real de baixo valor em produção, com estorno, e então ligar a chave.

## Testes
- Regras puras: período (teste, mês pago, vencido, 29/02), desconto, proporcional e MRR.
- Avisos do Asaas: 12 parcelas liberam uma vez só; aviso repetido ou fora de ordem; estorno; contestação.
- Mensal com cartão que vira anual: a assinatura antiga só sai depois do pagamento.
- Os testes do fluxo mensal continuam passando sem alteração.

## Riscos
- **Caixa:** no 12x, o dinheiro entra em parcelas a cada 32 dias. Taxa padrão publicada: 3,99% + R$ 0,49 por venda (R$ 38,75 no Equipe). Conferir a taxa da conta.
- **Estorno:** sai do saldo no Asaas, que precisa ter o valor. Conferir se a taxa é devolvida.
- **Desconto:** quem já paga o mensal pode migrar, e a receita desse cliente cai 20%.

## Fica para quem constrói
Nomes internos, divisão de arquivos, textos exatos dos e-mails e da faixa e a posição do seletor em cada tela.
