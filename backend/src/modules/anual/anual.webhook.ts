import type { NormalizedAsaasWebhookPayload } from '../../integrations/asaas/mapper.js';
import { asaasService } from '../../integrations/asaas/service.js';
import { subscriptionRepository } from '../../repositories/subscriptionRepository.js';
import logger from '../../utils/logger.js';
import { estadoContaService } from '../conta/estadoConta.service.js';
import { indicacoesService } from '../indicacoes/indicacoes.service.js';
import { anualRepository } from './anual.repository.js';
import type { ContratoAnual } from './anual.types.js';

// Efeito dos avisos do Asaas num contrato anual. O fluxo mensal nunca vê estas cobranças: ele daria um
// mês por parcela. A ordem e a quantidade de avisos não importam; quem garante "uma vez só" é o banco.

const REFERENCIA = /:anual:([0-9a-f-]{36})$/i;
const PAGO = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']);

const statusDe = (p: NormalizedAsaasWebhookPayload): string => String(p.externalStatus ?? '').toUpperCase();
const codigoHttp = (error: unknown): number | undefined => (error as { statusCode?: number } | null)?.statusCode;

/** O Asaas manda só o dia: hoje vira agora, dia passado vira meio-dia em São Paulo. */
const momentoDoPagamento = (p: NormalizedAsaasWebhookPayload): Date => {
  const dia = String(p.payment.confirmedDate ?? p.payment.clientPaymentDate ?? p.payment.paymentDate ?? '').slice(0, 10);
  const agora = new Date();
  const hoje = agora.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  return /^\d{4}-\d{2}-\d{2}$/.test(dia) && dia < hoje ? new Date(`${dia}T15:00:00.000Z`) : agora;
};

export async function contratoDoAviso(p: NormalizedAsaasWebhookPayload): Promise<ContratoAnual | null> {
  return anualRepository.buscar({
    contratoId: REFERENCIA.exec(p.externalReference ?? '')?.[1] ?? null,
    checkoutId: p.checkoutSession,
    installmentId: p.installmentId,
    paymentId: p.paymentId,
  });
}

/** Pix que ficaram abertos (mensais ou de outro contrato) saem do Asaas. Os já pagos ficam: o aviso deles resolve. */
const cancelarOutrosPix = async (c: ContratoAnual): Promise<void> => {
  for (const aberta of await subscriptionRepository.cobrancasAbertas(c.businessId)) {
    const id = aberta.provider_payment_id;
    if (id === c.providerPaymentId || (aberta.payment_method === 'card' && aberta.tipo === 'mensalidade')) continue;
    try {
      await asaasService.cancelarCobranca(id);
    } catch (error) {
      if (codigoHttp(error) !== 404) {
        const cobranca = await asaasService.getPayment(id);
        if (PAGO.has(String(cobranca?.status ?? '').toUpperCase())) continue;
        if (cobranca?.deleted !== true) throw error;
      }
    }
    await subscriptionRepository.marcarCobrancasCanceladas([id]);
  }
};

/**
 * Depois do pagamento: a assinatura mensal do cartão sai do Asaas (nunca duas cobrando), os Pix abertos são
 * cancelados e o desconto é gasto. Pode rodar de novo sem efeito. false = tentar mais tarde.
 * Depois da primeira vez, só remove assinaturas novas: outro desconto que a cliente ganhou não é gasto.
 */
export async function limparMensal(c: ContratoAnual): Promise<boolean> {
  try {
    const estado = c.estadoAnterior;
    const jaRemovidas = estado?.assinaturasRemovidas;
    const assinaturas = [...new Set([estado?.subscriptionId, ...(estado?.assinaturasExtras ?? [])])]
      .filter((s): s is string => !!s && !jaRemovidas?.includes(s));
    for (const assinatura of assinaturas) {
      try {
        await asaasService.cancelSubscription(assinatura);
      } catch (error) {
        if (codigoHttp(error) !== 404) throw error;
      }
    }
    if (c.status === 'pago' && !jaRemovidas) {
      await cancelarOutrosPix(c);
      if (c.indicacao && !(await indicacoesService.gastarDesconto(c.businessId))) {
        logger.warn({ businessId: c.businessId, contratoId: c.id }, 'Desconto da indicação já tinha sido usado em outra cobrança');
      }
      await subscriptionRepository.mesclarMetadataCobranca(c.businessId, { descontoPrimeiraMensalidade: null, descontoAplicado: null });
    }
    await anualRepository.concluirLimpeza(c.id, assinaturas);
    return true;
  } catch (err) {
    logger.error({ err, businessId: c.businessId, contratoId: c.id }, 'Anual pago, mas a cobrança mensal ainda não foi removida; vai tentar de novo');
    if (!c.alerta) {
      await anualRepository.alertar(c.id, 'assinatura_mensal_ativa').catch((e: unknown) => {
        logger.error({ err: e, contratoId: c.id }, 'Falha ao registrar o alerta do contrato anual');
      });
    }
    return false;
  }
}

/** Assinatura mensal que apareceu com o ano já pago: sai do Asaas agora ou, se ele falhar, pela rotina. */
export async function removerAssinaturaNoAnual(c: ContratoAnual, subscriptionId: string): Promise<void> {
  if (c.estadoAnterior?.assinaturasRemovidas?.includes(subscriptionId)) return;
  await limparMensal(await anualRepository.agendarRemocao(c.id, subscriptionId));
}

const confirmar = async (c: ContratoAnual, p: NormalizedAsaasWebhookPayload): Promise<void> => {
  const pago = await anualRepository.confirmarPagamento(c.id, {
    paymentId: p.paymentId,
    installmentId: p.installmentId,
    // O aviso traz o valor da parcela; o total é o do contrato.
    parcelas: p.installmentId && p.amount ? Math.max(1, Math.round(c.valorTotal / p.amount)) : 1,
    forma: p.formaPagamento,
    customerId: p.customerId,
    pagoEm: momentoDoPagamento(p),
  });
  if (!pago) return;
  estadoContaService.invalidar(c.businessId);
  logger.info(
    { event: 'anual_pago', businessId: c.businessId, contratoId: c.id, plan: c.plano, finalidade: c.finalidade, fim: pago.fim, alerta: pago.alerta },
    'Contrato anual pago',
  );
  if (pago.limpezaPendente) await limparMensal(pago);
};

const estornar = async (c: ContratoAnual, p: NormalizedAsaasWebhookPayload): Promise<void> => {
  // No parcelado, cada parcela devolvida gera um aviso: o ano só é desfeito quando todas voltaram.
  if (p.installmentId) {
    const parcelas = await asaasService.statusDasParcelas(p.installmentId);
    if (parcelas.length === 0 || parcelas.some((s) => s !== 'REFUNDED')) {
      await anualRepository.alertar(c.id, 'estorno_parcial');
      return;
    }
  }
  if (await anualRepository.estornar(c.id)) {
    estadoContaService.invalidar(c.businessId);
    logger.info({ event: 'anual_estornado', businessId: c.businessId, contratoId: c.id }, 'Contrato anual estornado');
  }
};

export async function tratarAvisoAnual(c: ContratoAnual, p: NormalizedAsaasWebhookPayload): Promise<void> {
  const status = statusDe(p);
  const apagada = p.payment.deleted === true || p.eventType === 'PAYMENT_DELETED';
  const emVigor = c.status === 'pago' || c.status === 'contestado';

  if (p.eventType === 'PAYMENT_PARTIALLY_REFUNDED') {
    if (emVigor) await anualRepository.alertar(c.id, 'estorno_parcial');
  } else if (/CHARGEBACK/.test(status)) {
    if (await anualRepository.contestar(c.id)) {
      estadoContaService.invalidar(c.businessId);
      logger.warn({ event: 'anual_contestado', businessId: c.businessId, contratoId: c.id }, 'Contrato anual contestado no cartão');
    }
  } else if (status === 'REFUNDED') {
    if (c.status !== 'estornado') await estornar(c, p);
  } else if (apagada || status === 'OVERDUE') {
    if (c.status === 'aguardando') await anualRepository.cancelar(c.id);
    if (apagada && p.paymentId) await subscriptionRepository.marcarCobrancasCanceladas([p.paymentId]);
  } else if (PAGO.has(status) && (c.status === 'aguardando' || c.status === 'cancelado')) {
    await confirmar(c, p);
    return;
  }
  logger.info(
    { event: 'anual_aviso', eventType: p.eventType, status, businessId: c.businessId, contratoId: c.id, contrato: c.status, paymentId: p.paymentId },
    'Aviso do Asaas de contrato anual',
  );
}
