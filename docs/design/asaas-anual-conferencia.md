# Conferência do parcelamento anual no sandbox do Asaas

**Data:** 21/12/2026. **Ambiente:** sandbox (`https://api-sandbox.asaas.com/v3`), com a conta de testes do dono.
**Cartão:** `4444 4444 4444 4444`. **Origem:** Task 1 de `docs/superpowers/plans/2026-12-21-plano-anual.md`.

## Resultado

| Pergunta | Resposta |
|---|---|
| Checkout `['DETACHED','INSTALLMENT']` com `maxInstallmentCount: 12`, sem `customer` | **Aceito.** A página pede os dados e mostra as parcelas sem juros |
| Compra de R$ 958,80 em 12x | 12 cobranças de R$ 79,90, **todas `CONFIRMED` no mesmo dia**, com vencimentos mensais |
| Campos das parcelas | `checkoutSession`, `installment` (o mesmo nas 12) e `installmentNumber` (1 a 12). `externalReference` vem `null` |
| Compra de R$ 478,80 em 1x | Uma cobrança `CONFIRMED`, com `checkoutSession`, `installmentNumber: null` e **sem `installment`** |
| Recebimento no 12x | `creditDate` mês a mês: de 22/01/2027 a 10/01/2028 |
| Estorno do parcelamento | `POST /installments/{id}/refund`, corpo vazio: as 12 cobranças ficam `REFUNDED` em cerca de 3 segundos |
| Estorno em 1x | `POST /payments/{id}/refund`, corpo vazio: a cobrança fica `REFUNDED` |
| Parcela mínima | O checkout de R$ 20 e o de R$ 60 com até 12 parcelas são criados. As opções mostradas na página não foram conferidas |
| Pix de R$ 958,80 | Cobrança e QR code criados |
| Página depois do pagamento | No 12x ficou em "processando", com a compra já confirmada. No 1x mostrou "Pagamento confirmado" |

## Não conferido
- **Avisos (webhooks):** não há endereço configurado no sandbox. A ordem e a quantidade dos eventos não foram vistas. O código não pode depender delas.
- **Pagamento e estorno do Pix:** a chave de testes não tem permissão para pagar. Ficam para a compra real, antes do lançamento.
- **Contestação e checkout expirado.**

## Consequências
1. O contrato é achado pelo `checkoutSession`, em 1x e em 12x. O `installment` é gravado na confirmação e serve para o estorno.
2. O valor total vem do contrato. O `value` do aviso é o de uma parcela.
3. O estorno usa `/installments/{id}/refund` quando há `provider_installment_id`, e `/payments/{id}/refund` quando não há.
4. A parcela mínima de R$ 5 fica como regra nossa.
5. Como a página pode parar em "processando", a nossa tela consulta a situação do contrato e avisa para não pagar de novo enquanto confirma.
