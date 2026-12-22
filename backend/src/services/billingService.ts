import crypto from 'crypto';
import logger from '../utils/logger.js';
import { AppError, NotFoundError, UnauthorizedError } from '../utils/errors.js';
import { prisma } from '../config/prisma.js';
import { Prisma } from '@prisma/client';
import { subscriptionRepository } from '../repositories/subscriptionRepository.js';
import { PLAN_PRICES } from '../config/planCatalog.js';
import { fimDoTesteComCartao } from '../config/trial.js';
import { valorAnualCombinadoDe, valorMensal, valorMensalOuErro } from '../config/valorPlano.js';
import type { PlanId } from '../types/domain.js';
import { planChangeService } from '../modules/billing/planChange.service.js';
import { recusarSeAnual } from '../modules/anual/anual.guarda.js';
import { anualRepository } from '../modules/anual/anual.repository.js';
import { JANELA_RENOVACAO_DIAS, anualVigente } from '../modules/anual/anual.rules.js';
import { contratoDoAviso, removerAssinaturaNoAnual, tratarAvisoAnual } from '../modules/anual/anual.webhook.js';
import { bloqueioDowngrade, ehReferenciaUpgrade } from '../modules/billing/planChange.rules.js';
import { planChangeRepository } from '../modules/billing/planChange.repository.js';
import { estadoContaService } from '../modules/conta/estadoConta.service.js';
import { asaasService, type AsaasPayment, type AsaasBusinessInput } from '../integrations/asaas/service.js';
import { asaasMapper, type AsaasWebhookPayment } from '../integrations/asaas/mapper.js';
import { couponService } from './couponService.js';
import { indicacoesService } from '../modules/indicacoes/indicacoes.service.js';
import { cortesiaVigente, fimDaCortesia, semACortesia } from '../modules/cortesias/cortesias.rules.js';
import { billingProviderFactory } from './billing/billingProviderFactory.js';
import { asaasBillingProvider as asaasProvider } from './billing/providers/asaasBillingProvider.js';
import {
  normalizeInternalSubscriptionStatus,
  resolveBillingProviderFromContext,
  type InternalSubscriptionStatus,
} from './billing/statusMapper.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface AsaasMetadata {
  billingProvider: 'asaas';
  asaas: {
    eventType: string | null;
    externalStatus: string | null;
    subscriptionId: string | null;
    paymentId: string | null;
    customerId: string | null;
  };
}

interface AsaasPaymentSnapshotInput {
  businessId: string;
  payment: AsaasPayment;
  subscriptionId: string | null;
  internalStatus: InternalSubscriptionStatus;
  pixData?: PixData | null;
  plano?: string | null;
  paymentMethod?: 'card' | 'pix';
  client?: unknown;
}

interface UpdateBusinessFromAsaasPaymentInput {
  business: BusinessBillingContext;
  plan: string;
  payment: AsaasPayment | null | undefined;
  subscriptionId: string | null;
  customerId: string | null;
  internalStatus: InternalSubscriptionStatus;
  eventType?: string | null;
  paymentMethod?: 'card' | 'pix';
  client?: unknown;
}

interface BusinessBillingContext {
  id: string;
  name?: string | null;
  email?: string | null;
  plan?: string | null;
  desired_plan?: string | null;
  subscription_status?: string | null;
  payment_method?: string | null;
  provider?: string | null;
  provider_customer_id?: string | null;
  provider_subscription_id?: string | null;
  provider_payment_id?: string | null;
  [key: string]: unknown;
}

interface PixData {
  qrCode: string | null;
  pixCopyPaste: string | null;
  expiresAt: string | null;
  dueDate?: string | null;
  confirmedDate?: string | null;
}

interface AppliedCoupon {
  id: string;
  code: string;
  discount_type: string;
  discount_value: number;
}

interface NormalizedWebhookPayload {
  eventId: string;
  eventType: string;
  externalStatus: string | null;
  internalStatus: InternalSubscriptionStatus;
  paymentId: string | null;
  subscriptionId: string | null;
  customerId: string | null;
  externalReference: string | null;
  businessId: string | null;
  amount: number | null;
  dueDate: string | null;
  confirmedDate: string | null;
  formaPagamento: 'card' | 'pix';
  checkoutSession: string | null;
  installmentId: string | null;
  payment: AsaasWebhookPayment;
}

type PlanName = 'basico' | 'profissional' | 'premium';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const VALID_PLANS = new Set(['basico', 'profissional', 'premium']);
const VALID_PAYMENT_METHODS = new Set(['card', 'pix']);
const SAFE_WEBHOOK_TOKEN_HEADERS = [
  'asaas-access-token',
  'x-asaas-access-token',
  'x-webhook-token',
  'authorization',
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const parseDate = (value: unknown): Date | null => {
  if (!value) {
    return null;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  const parsed = new Date(value as string);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const resolveAsaasWebhookToken = (headers: Record<string, unknown> = {}): string | null => {
  for (const headerName of SAFE_WEBHOOK_TOKEN_HEADERS) {
    const raw =
      headers[headerName] ||
      headers[headerName.toLowerCase()] ||
      headers[headerName.toUpperCase()];

    if (!raw) {
      continue;
    }

    if (headerName === 'authorization' && typeof raw === 'string') {
      const match = raw.match(/^Bearer\s+(.+)$/i);
      if (match?.[1]) {
        return match[1].trim();
      }

      return raw.trim();
    }

    if (typeof raw === 'string') {
      return raw.trim();
    }

    if (Array.isArray(raw) && raw.length > 0) {
      return String(raw[0]).trim();
    }
  }

  return null;
};

const resolvePlanFromExternalReference = (externalReference: unknown): string | null => {
  if (typeof externalReference !== 'string' || externalReference.trim().length === 0) {
    return null;
  }

  const match = externalReference.match(/plan:([a-z_]+)/i);
  if (!match?.[1]) {
    return null;
  }

  const normalized = match[1].toLowerCase();
  return VALID_PLANS.has(normalized) ? normalized : null;
};

const resolveCheckoutPlanFromBusiness = (business: Partial<BusinessBillingContext>): string => {
  const desiredPlan = String(business?.desired_plan || '').trim().toLowerCase();
  const currentPlan = String(business?.plan || '').trim().toLowerCase();

  if (VALID_PLANS.has(desiredPlan)) {
    return desiredPlan;
  }

  if (VALID_PLANS.has(currentPlan)) {
    return currentPlan;
  }

  return 'basico';
};

const ASAAS_CUSTOMER_FAILURE_CODES = new Set([
  'ASAAS_CUSTOMER_CREATE_ERROR',
  'ASAAS_CUSTOMER_UPDATE_ERROR',
]);

const isAsaasCustomerCreationFailure = (error: unknown): boolean => {
  const err = error as { code?: string; providerData?: { path?: string } } | null;
  const code = String(err?.code || '').trim().toUpperCase();
  if (ASAAS_CUSTOMER_FAILURE_CODES.has(code)) {
    return true;
  }

  const providerPath = String(err?.providerData?.path || '').trim().toLowerCase();
  if (providerPath === '/customers' || providerPath.startsWith('/customers/')) {
    return true;
  }

  return false;
};

const hasActivePaymentEvidence = (
  data: Record<string, unknown>,
  _provider: string | null
): boolean => {
  const status = normalizeInternalSubscriptionStatus(data?.subscription_status);

  // DB subscription_status is the source of truth.
  // 'active' or 'trialing' in the database means the subscription is valid —
  // webhook, admin activation, or coupon already confirmed it.
  return status === 'active' || status === 'trialing';
};

const buildAsaasMetadata = (payload: {
  eventType?: string | null;
  externalStatus?: string | null;
  subscriptionId?: string | null;
  paymentId?: string | null;
  customerId?: string | null;
} = {}): AsaasMetadata => {
  return {
    billingProvider: 'asaas',
    asaas: {
      eventType: payload.eventType || null,
      externalStatus: payload.externalStatus || null,
      subscriptionId: payload.subscriptionId || null,
      paymentId: payload.paymentId || null,
      customerId: payload.customerId || null,
    },
  };
};

const PAGO_NO_ASAAS = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']);

/**
 * Desconto da indicação vale uma vez: quando uma cobrança o usa, os Pix da mensalidade que ficaram abertos
 * (cada um já nasceu com o desconto) saem do Asaas. Devolve true se algum deles já tinha sido pago.
 */
const cancelarPixAbertos = async (businessId: string, menosEste: string | null = null): Promise<boolean> => {
  let algumPago = false;
  for (const c of await subscriptionRepository.cobrancasAbertas(businessId)) {
    const id = c.provider_payment_id;
    if (c.tipo !== 'mensalidade' || c.payment_method === 'card' || id === menosEste) continue;
    try {
      await asaasService.cancelarCobranca(id);
    } catch (error) {
      // 404: o Asaas não tem mais a cobrança. Outro erro pode ser um Pix pago cujo aviso ainda não chegou.
      if ((error as { statusCode?: number } | null)?.statusCode !== 404) {
        const cobranca = await asaasService.getPayment(id);
        if (PAGO_NO_ASAAS.has(String(cobranca?.status ?? '').toUpperCase())) {
          algumPago = true;
          continue;
        }
        if (cobranca?.deleted !== true) throw error;
      }
    }
    await subscriptionRepository.marcarCobrancasCanceladas([id]);
    logger.info({ businessId, paymentId: id }, 'Pix aberto cancelado: o desconto da indicação foi usado em outra cobrança');
  }
  return algumPago;
};

const saveAsaasPaymentSnapshot = async ({
  businessId,
  payment,
  subscriptionId,
  internalStatus,
  pixData,
  plano = null,
  paymentMethod = 'pix',
  client = null,
}: AsaasPaymentSnapshotInput): Promise<unknown> => {
  if (!payment?.id) {
    return null;
  }

  return subscriptionRepository.upsertBillingPayment(
    {
      businessId,
      provider: 'asaas',
      providerPaymentId: payment.id,
      providerSubscriptionId: subscriptionId || payment.subscription || null,
      paymentMethod,
      externalStatus: payment.status || null,
      internalStatus,
      amount: typeof payment.value === 'number' ? payment.value : null,
      dueDate: parseDate(payment.dueDate),
      paidAt: parseDate(payment.confirmedDate || payment.clientPaymentDate || payment.paymentDate),
      pixCopyPaste: pixData?.pixCopyPaste || null,
      qrCode: pixData?.qrCode || null,
      tipo: 'mensalidade',
      plano,
      metadata: {
        rawPayment: payment,
      },
    },
    client
  );
};

const updateBusinessFromAsaasPayment = async ({
  business,
  plan,
  payment,
  subscriptionId,
  customerId,
  internalStatus,
  eventType = null,
  paymentMethod = 'pix',
  client = null,
}: UpdateBusinessFromAsaasPaymentInput): Promise<unknown> => {
  const { periodStart, periodEnd } = asaasService.resolveBillingPeriodFromPayment(
    payment as AsaasWebhookPayment | null | undefined
  );
  const dueDate = parseDate(payment?.dueDate);
  const paidAt = parseDate(
    payment?.confirmedDate || payment?.clientPaymentDate || payment?.paymentDate
  );

  const atualizado = await subscriptionRepository.updateSubscriptionState(
    business.id,
    {
      plan,
      paymentMethod,
      subscriptionStatus: internalStatus,
      // No cartão, cobrança paga da mesma assinatura não desfaz o cancelamento (pode ser a última dela).
      // Assinatura nova é outra história: quem cancelou e assinou de novo volta a valer.
      cancelAtPeriodEnd:
        internalStatus === 'canceled'
          ? true
          : paymentMethod === 'card' && subscriptionId === business.provider_subscription_id
            ? undefined
            : false,
      provider: 'asaas',
      providerCustomerId: customerId,
      providerSubscriptionId: subscriptionId,
      providerPaymentId: payment?.id || null,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      nextDueDate: dueDate,
      lastPaymentDate: paidAt,
      canceledAt: internalStatus === 'canceled' ? new Date() : null,
      seMensal: true,
      // Mensalidade paga depois que o anual acabou: a assinatura volta a ser mensal.
      ...(internalStatus === 'active' && business.ciclo === 'anual' ? { ciclo: 'mensal' as const } : {}),
      metadata: buildAsaasMetadata({
        eventType,
        externalStatus: payment?.status,
        subscriptionId,
        paymentId: payment?.id,
        customerId,
      }),
    },
    client
  );
  // Webhook ou "Já paguei": o status mudou, então o estado da conta em cache cai na hora.
  estadoContaService.invalidar(business.id);
  if (internalStatus === 'active' && paymentMethod === 'pix') {
    if (await indicacoesService.descontoPagoNoPix(business.id)) {
      try {
        if (await cancelarPixAbertos(business.id, payment?.id ?? null)) {
          logger.warn({ businessId: business.id }, 'Dois Pix com o desconto da indicação foram pagos');
        }
      } catch (err) {
        // O dinheiro deste Pix já entrou: falhar aqui não pode desfazer a confirmação.
        logger.error({ err, businessId: business.id }, 'Não foi possível cancelar o outro Pix com desconto');
      }
    }
  }
  return atualizado;
};

const resolveAsaasWebhookBusiness = async (
  normalizedPayload: NormalizedWebhookPayload,
  client: unknown = null
): Promise<BusinessBillingContext | null> => {
  if (normalizedPayload.businessId) {
    return subscriptionRepository.getBusinessBillingContext(
      normalizedPayload.businessId,
      client
    ) as Promise<BusinessBillingContext | null>;
  }

  if (normalizedPayload.paymentId) {
    const byProviderPayment = await subscriptionRepository.findByProviderPaymentId(
      'asaas',
      normalizedPayload.paymentId,
      client
    );

    if (byProviderPayment) {
      return byProviderPayment as BusinessBillingContext;
    }

    const paymentSnapshot = await subscriptionRepository.findBillingPaymentByProviderPaymentId(
      'asaas',
      normalizedPayload.paymentId,
      client
    );

    const snapshot = paymentSnapshot as { business_id?: string } | null;
    if (snapshot?.business_id) {
      return subscriptionRepository.getBusinessBillingContext(
        snapshot.business_id,
        client
      ) as Promise<BusinessBillingContext | null>;
    }
  }

  if (normalizedPayload.subscriptionId) {
    const byProviderSubscription = await subscriptionRepository.findByProviderSubscriptionId(
      'asaas',
      normalizedPayload.subscriptionId,
      client
    );

    if (byProviderSubscription) {
      return byProviderSubscription as BusinessBillingContext;
    }
  }

  // Cartão: a 1ª cobrança chega sem externalReference; o negócio é o dono do checkout.
  if (normalizedPayload.checkoutSession) {
    const byCheckout = await subscriptionRepository.findByCheckoutCartao(normalizedPayload.checkoutSession, client);
    if (byCheckout) {
      return byCheckout as BusinessBillingContext;
    }
  }

  if (normalizedPayload.customerId) {
    return subscriptionRepository.findByProviderCustomerId(
      'asaas',
      normalizedPayload.customerId,
      client
    ) as Promise<BusinessBillingContext | null>;
  }

  return null;
};

// ---------------------------------------------------------------------------
// Exported service
// ---------------------------------------------------------------------------

const dataOuNull = (valor: unknown): Date | null => {
  if (!valor) return null;
  const d = valor instanceof Date ? valor : new Date(String(valor));
  return Number.isNaN(d.getTime()) ? null : d;
};

const metadataDe = (business: BusinessBillingContext): Record<string, unknown> =>
  business.metadata && typeof business.metadata === 'object' ? (business.metadata as Record<string, unknown>) : {};

type DescontoGuardado = {
  valor: number;
  indicacao?: boolean;
  cupom?: string | null;
  /** Presente = o checkout já cobra a 1ª com desconto; paga, a assinatura volta a este valor. */
  valorCheio?: number;
};
/** O Asaas não cobra menos que R$ 5. */
const comDesconto = (valor: number, desconto: number): number => Number(Math.max(5, valor - desconto).toFixed(2));
/** O que a pessoa viu ao abrir cada checkout. Podem existir vários abertos, e só o pago vale. */
type DetalheCheckout = { plano: string; desconto: DescontoGuardado | null };

const detalhesDosCheckouts = (metadata: Record<string, unknown>): Record<string, DetalheCheckout> =>
  (metadata.detalhesCheckout as Record<string, DetalheCheckout> | null | undefined) ?? {};

/** Usado uma vez, não volta por outro checkout nem por um aviso repetido. */
const descontoUsado = (metadata: Record<string, unknown>): Record<string, unknown> => {
  const detalhes = Object.entries(detalhesDosCheckouts(metadata));
  return {
    descontoPrimeiraMensalidade: null,
    ...(detalhes.length > 0
      ? { detalhesCheckout: Object.fromEntries(detalhes.map(([id, d]) => [id, { ...d, desconto: null }])) }
      : {}),
  };
};

const ehAssinaturaNova = (business: BusinessBillingContext, payload: NormalizedWebhookPayload): boolean =>
  !!payload.subscriptionId && payload.subscriptionId !== business.provider_subscription_id;

/** Checkout que deu origem a uma assinatura ainda não ligada à conta. */
const checkoutPago = (business: BusinessBillingContext, payload: NormalizedWebhookPayload): DetalheCheckout | null =>
  (payload.checkoutSession &&
    ehAssinaturaNova(business, payload) &&
    detalhesDosCheckouts(metadataDe(business))[payload.checkoutSession]) ||
  null;

/**
 * Plano e desconto da conta passam a ser os do checkout pago, que pode não ser o último aberto. Muda também
 * o `business` em memória: o resto do webhook lê dali.
 */
const adotarCheckoutPago = async (business: BusinessBillingContext, payload: NormalizedWebhookPayload): Promise<void> => {
  const detalhe = checkoutPago(business, payload);
  if (!detalhe) return;
  const metadata = metadataDe(business);
  const atual = metadata.checkoutCartao as { id?: string } | undefined;
  const parcial = {
    ...(atual?.id === payload.checkoutSession
      ? {}
      : { checkoutCartao: { id: payload.checkoutSession, plano: detalhe.plano } }),
    ...(JSON.stringify(metadata.descontoPrimeiraMensalidade ?? null) === JSON.stringify(detalhe.desconto)
      ? {}
      : { descontoPrimeiraMensalidade: detalhe.desconto }),
  };
  if (Object.keys(parcial).length === 0) return;
  await subscriptionRepository.mesclarMetadataCobranca(business.id, parcial);
  business.metadata = { ...metadata, ...parcial };
};

/**
 * Plano da cobrança de cartão. A 1ª cobrança (no teste, ou a do checkout que ainda não virou assinatura
 * ativa) é do plano escolhido no checkout pago; nas renovações vale o plano atual, que o upgrade e o
 * downgrade já mudaram. O externalReference não serve: o checkout não o repassa, e na assinatura
 * recriada com o token ele guarda o plano da época.
 */
const planoDoCartao = (business: BusinessBillingContext, payload: NormalizedWebhookPayload): string => {
  const pago = checkoutPago(business, payload);
  if (pago) return pago.plano;
  const checkout = metadataDe(business).checkoutCartao as { id?: string; plano?: string } | undefined;
  const status = normalizeInternalSubscriptionStatus(business.subscription_status);
  const primeira =
    status === 'trialing' || (status !== 'active' && !!payload.checkoutSession && payload.checkoutSession === checkout?.id);
  return (primeira && checkout?.plano) || business.plan || 'basico';
};

/**
 * Pagou a 1ª do checkout que já saiu com desconto: a assinatura, e a próxima cobrança que o Asaas já tenha
 * gerado, voltam ao valor cheio. Só depois de paga, senão a própria 1ª encareceria. Se o Asaas falhar, lança:
 * o aviso é repetido, e ninguém fica com o desconto para sempre.
 */
const voltarAoValorCheio = async (
  business: BusinessBillingContext,
  payload: NormalizedWebhookPayload,
  desconto: DescontoGuardado & { valorCheio: number }
): Promise<void> => {
  // Cobrança de outro valor não é a do checkout com desconto (a da assinatura anterior, por exemplo).
  if (!payload.subscriptionId || payload.amount !== comDesconto(desconto.valorCheio, desconto.valor)) return;
  await asaasService.atualizarAssinatura(payload.subscriptionId, {
    value: desconto.valorCheio,
    updatePendingPayments: true,
  });
  if (desconto.indicacao) {
    const gastouAgora = await indicacoesService.gastarDesconto(business.id);
    let pixPago = false;
    if (gastouAgora) {
      try {
        pixPago = await cancelarPixAbertos(business.id);
      } catch (error) {
        await indicacoesService.devolverDesconto(business.id);
        throw error;
      }
    }
    if (!gastouAgora || pixPago) {
      logger.warn({ businessId: business.id }, 'Desconto da indicação usado no cartão e em outra cobrança');
    }
  }
  await subscriptionRepository.mesclarMetadataCobranca(business.id, descontoUsado(metadataDe(business)));
};

const vencimentoAoMeioDia = (dueDate: unknown): Date | null => {
  if (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(dueDate)) return null;
  return new Date(`${dueDate.slice(0, 10)}T12:00:00Z`);
};

const diaUtc = (valor: unknown): string | null => {
  const d = dataOuNull(valor);
  return d ? d.toISOString().slice(0, 10) : null;
};

/** Remove no Asaas uma assinatura de cartão que deixou de ser a do negócio (nunca duas cobrando). */
const removerAssinaturaCartao = async (businessId: string, subscriptionId: string): Promise<void> => {
  try {
    await asaasService.cancelSubscription(subscriptionId);
    logger.info({ businessId, subscriptionId }, 'Assinatura de cartão anterior removida no Asaas');
  } catch (error) {
    logger.warn({ err: error, businessId, subscriptionId }, 'Não foi possível remover a assinatura de cartão anterior');
  }
};

const guardarSoACobranca = async (business: BusinessBillingContext, payload: NormalizedWebhookPayload): Promise<void> => {
  await saveAsaasPaymentSnapshot({
    businessId: business.id,
    payment: payload.payment as unknown as AsaasPayment,
    subscriptionId: payload.subscriptionId || business.provider_subscription_id || null,
    internalStatus: payload.internalStatus,
    pixData: null,
    plano: planoDoCartao(business, payload),
    paymentMethod: 'card',
    client: null,
  });
};

/**
 * Aviso do Asaas de cobrança avulsa apagada durante a cortesia, ou que já marcamos como cancelada. O Asaas
 * manda o status antigo (PENDING): pelo fluxo comum, a conta voltaria a "pendente".
 */
const avulsaCanceladaPorNos = async (business: BusinessBillingContext, payload: NormalizedWebhookPayload): Promise<boolean> => {
  const payment = payload.payment as AsaasWebhookPayment & { deleted?: boolean };
  const apagada = payment.deleted === true || payload.eventType === 'PAYMENT_DELETED';
  const avulsa = payload.formaPagamento !== 'card' || ehReferenciaUpgrade(payload.externalReference);
  if (!apagada || !avulsa || !payload.paymentId) return false;
  if (business.cortesia_id) return true;
  // Sobra de Pix de quem assinou no cartão ou pagou outro Pix: não é a cobrança que vale para a conta.
  if (business.payment_method === 'card') return true;
  if (business.provider_payment_id && business.provider_payment_id !== payload.paymentId) return true;
  const registro = (await subscriptionRepository.findBillingPaymentByProviderPaymentId('asaas', payload.paymentId)) as
    | { internal_status?: string }
    | null;
  return registro?.internal_status === 'canceled';
};

/**
 * Cobrança do mensal que chega com o ano já pago (assinatura antiga cobrada na véspera, Pix esquecido): só o
 * registro dela. No fluxo comum, o prazo de 12 meses cairia para um. Se foi paga agora, avisa o SuperAdmin.
 * A assinatura do cartão sai do Asaas já no primeiro aviso, mesmo pendente: esperar seria cobrar duas vezes.
 */
const mensalidadeDuranteAnual = async (business: BusinessBillingContext, payload: NormalizedWebhookPayload): Promise<boolean> => {
  if (!anualVigente(business as { ciclo?: unknown }, new Date())) return false;
  const registro = payload.paymentId
    ? ((await subscriptionRepository.findBillingPaymentByProviderPaymentId('asaas', payload.paymentId)) as { paid_at?: unknown } | null)
    : null;
  await saveAsaasPaymentSnapshot({
    businessId: business.id,
    payment: payload.payment as unknown as AsaasPayment,
    subscriptionId: payload.subscriptionId,
    internalStatus: payload.internalStatus,
    pixData: null,
    paymentMethod: payload.formaPagamento,
    client: null,
  });
  if (payload.payment.deleted === true || payload.eventType === 'PAYMENT_DELETED') {
    if (payload.paymentId) await subscriptionRepository.marcarCobrancasCanceladas([payload.paymentId]);
    return true;
  }
  const contrato = await anualRepository.vigenteDoNegocio(business.id);
  if (payload.internalStatus === 'active' && !registro?.paid_at) {
    if (contrato) await anualRepository.alertar(contrato.id, 'mensalidade_paga_no_anual');
    logger.warn({ businessId: business.id, paymentId: payload.paymentId }, 'Mensalidade paga com o plano anual valendo: conferir devolução');
  }
  if (payload.subscriptionId) {
    if (contrato) await removerAssinaturaNoAnual(contrato, payload.subscriptionId);
    else await removerAssinaturaCartao(business.id, payload.subscriptionId);
  }
  return true;
};

/**
 * Pix devolvido de quem paga no Pix: se outro Pix pago ainda cobre hoje (pagou dois por engano), a conta
 * segue com ele. Se o devolvido era o que valia, o período e o plano passam a ser os do que ficou.
 */
const outroPixSustenta = async (business: BusinessBillingContext, paymentId: string): Promise<boolean> => {
  const pagas = await subscriptionRepository.cobrancasPagas(business.id, paymentId);
  const outro = pagas.find((c) => c.tipo === 'mensalidade' && c.payment_method === 'pix');
  if (!outro) return false;
  const { periodStart, periodEnd } = asaasService.resolveBillingPeriodFromPayment({
    confirmedDate: outro.paid_at.toISOString(),
  } as AsaasWebhookPayment);
  if (!periodEnd || periodEnd.getTime() <= Date.now()) return false;
  if (paymentId === business.provider_payment_id) {
    // O status não muda: quem já tinha cancelado continua cancelado.
    await subscriptionRepository.updateSubscriptionState(business.id, {
      // Plano do último pagamento que ficou: pode ser um upgrade pago depois deste Pix.
      plan: pagas[0]?.plano ?? business.plan,
      providerPaymentId: outro.provider_payment_id,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      nextDueDate: outro.due_date,
      lastPaymentDate: outro.paid_at,
      seMensal: true,
    });
    estadoContaService.invalidar(business.id);
  }
  return true;
};

/**
 * Estorno ou contestação de um pagamento que não sustenta mais a conta: só o registro dele. No fluxo comum,
 * a assinatura que está valendo seria removida no Asaas e a conta, em dia, cancelada. É antigo quando não é
 * a cobrança em vigor e:
 * - é de outra assinatura de cartão (na reativada com o cartão salvo, a cobrança em vigor ainda é a da antiga);
 * - ou é da outra forma de pagamento, com a conta paga na atual.
 * No Pix, que não tem assinatura, vale haver outro pago que ainda cobre hoje (`outroPixSustenta`).
 */
const tratarEstornoAntigo = async (business: BusinessBillingContext, payload: NormalizedWebhookPayload): Promise<boolean> => {
  const estorno = /^(REFUND|CHARGEBACK)/.test(String(payload.externalStatus ?? '').toUpperCase());
  if (!estorno || ehReferenciaUpgrade(payload.externalReference)) return false;
  if (!payload.paymentId) return false;
  const emVigor = payload.paymentId === business.provider_payment_id;
  let naoSustenta: boolean;
  if (payload.formaPagamento !== business.payment_method) {
    naoSustenta = !emVigor && normalizeInternalSubscriptionStatus(business.subscription_status) === 'active';
  } else if (payload.formaPagamento === 'pix') {
    naoSustenta = await outroPixSustenta(business, payload.paymentId);
  } else {
    naoSustenta = !emVigor && !!business.provider_subscription_id && ehAssinaturaNova(business, payload);
  }
  if (!naoSustenta) return false;
  await saveAsaasPaymentSnapshot({
    businessId: business.id,
    payment: payload.payment as unknown as AsaasPayment,
    subscriptionId: payload.subscriptionId,
    internalStatus: payload.internalStatus,
    pixData: null,
    paymentMethod: payload.formaPagamento,
    client: null,
  });
  logger.info({ businessId: business.id, paymentId: payload.paymentId }, 'Estorno de pagamento que não sustenta a conta: ela segue ativa');
  return true;
};

/**
 * Cobrança de cartão do Asaas, antes do fluxo genérico. O Asaas manda vários eventos por cobrança
 * (gerada antes do vencimento, confirmada, recebida semanas depois, apagada junto com a assinatura),
 * e só alguns mudam a conta:
 * - apagada: só o registro dela (cancelar remove a assinatura e a cobrança pendente);
 * - pendente com vencimento futuro: só o registro; no teste, liga o cartão e leva o fim do teste até
 *   o vencimento; aplica o desconto do cupom na 1ª;
 * - paga que já estava paga, ou de um vencimento anterior ao atual: só o registro;
 * - de uma assinatura nova: remove a antiga no Asaas.
 * Devolve true quando a cobrança já foi tratada aqui (o status da conta não muda).
 */
const tratarCobrancaCartao = async (
  business: BusinessBillingContext,
  payload: NormalizedWebhookPayload
): Promise<boolean> => {
  const payment = payload.payment as AsaasWebhookPayment & { deleted?: boolean };
  const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const vencimentoDia = typeof payment.dueDate === 'string' ? payment.dueDate.slice(0, 10) : null;
  const pendente = String(payment.status ?? '').toUpperCase() === 'PENDING';
  const pendenteFutura = pendente && !!vencimentoDia && vencimentoDia > hoje;
  const apagada =
    payment.deleted === true ||
    payload.eventType === 'PAYMENT_DELETED' ||
    ['DELETED', 'CANCELED'].includes(String(payment.status ?? '').toUpperCase());
  const assinaturaNova = ehAssinaturaNova(business, payload);

  if (apagada) {
    await guardarSoACobranca(business, payload);
    // O aviso traz o status antigo (PENDING): sem isto, ela seguiria como cobrança em aberto.
    if (payload.paymentId) await subscriptionRepository.marcarCobrancasCanceladas([payload.paymentId]);
    return true;
  }

  // Antes de olhar a assinatura: o "recebido" chega semanas depois do "confirmado" e pode ser da assinatura
  // antiga de quem já assinou de novo. Tratado como assinatura nova, removeria a que está valendo.
  if (payload.internalStatus === 'active') {
    const registro = payload.paymentId
      ? ((await subscriptionRepository.findBillingPaymentByProviderPaymentId('asaas', payload.paymentId)) as
          | { paid_at?: unknown }
          | null)
      : null;
    const vencimentoAtual = diaUtc(business.next_due_date);
    const jaPaga = !!registro?.paid_at;
    const deMesAnterior = !!vencimentoDia && !!vencimentoAtual && vencimentoDia < vencimentoAtual;
    if (jaPaga || deMesAnterior) {
      await guardarSoACobranca(business, payload);
      return true;
    }
  }

  await adotarCheckoutPago(business, payload);
  const metadata = metadataDe(business);

  if (payload.subscriptionId && (!metadata.cartao || assinaturaNova)) {
    try {
      const assinatura = await asaasService.buscarAssinatura(payload.subscriptionId);
      const cc = assinatura?.creditCard;
      if (cc?.creditCardToken) {
        await subscriptionRepository.mesclarMetadataCobranca(business.id, {
          cartao: { token: cc.creditCardToken, bandeira: cc.creditCardBrand ?? null, final: cc.creditCardNumber ?? null },
        });
      }
    } catch (error) {
      logger.warn({ err: error, businessId: business.id }, 'Não foi possível ler o cartão da assinatura no Asaas');
    }
  }

  if (assinaturaNova && business.payment_method === 'card' && business.provider_subscription_id) {
    await removerAssinaturaCartao(business.id, String(business.provider_subscription_id));
  }

  let cobranca = payload;
  const desconto = metadata.descontoPrimeiraMensalidade as DescontoGuardado | null | undefined;
  if (desconto?.valorCheio) {
    if (payload.internalStatus === 'active') {
      await voltarAoValorCheio(business, payload, { ...desconto, valorCheio: desconto.valorCheio });
    }
  } else if (desconto?.valor && pendenteFutura && payment.id && typeof payment.value === 'number') {
    const valor = comDesconto(payment.value, desconto.valor);
    let aplicado = false;
    // O da indicação vale uma vez só: quem já usou no Pix não ganha de novo no cartão.
    if (!desconto.indicacao) {
      await asaasService.atualizarCobranca(payment.id, { value: valor });
      aplicado = true;
    } else if (await indicacoesService.gastarDesconto(business.id)) {
      try {
        // Pix pago cujo aviso ainda não chegou: o desconto foi nele, e o cartão fica com o valor cheio.
        if (!(await cancelarPixAbertos(business.id))) {
          await asaasService.atualizarCobranca(payment.id, { value: valor });
          aplicado = true;
        }
      } catch (error) {
        await indicacoesService.devolverDesconto(business.id);
        throw error;
      }
    }
    await subscriptionRepository.mesclarMetadataCobranca(business.id, {
      ...descontoUsado(metadata),
      // A tela de plano mostra até a cobrança ser paga.
      ...(aplicado
        ? {
            descontoAplicado: {
              cobranca: payment.id,
              vencimento: vencimentoDia,
              valorCheio: payment.value,
              valor: Number((payment.value - valor).toFixed(2)),
              indicacao: desconto.indicacao === true,
            },
          }
        : {}),
    });
    if (aplicado) cobranca = { ...payload, payment: { ...payload.payment, value: valor } };
  }

  if (pendenteFutura) {
    const fimDoTeste = dataOuNull(business.subscription_current_period_end);
    const emTeste =
      business.subscription_status === 'trialing' &&
      // Em cortesia a cobrança adiada não estica o teste: ao encerrar, ela volta para o fim real dele.
      !business.cortesia_id &&
      // Cancelou no teste: só um cartão novo (outra assinatura) religa.
      (!business.subscription_cancel_at_period_end || assinaturaNova) &&
      !!fimDoTeste &&
      fimDoTeste.getTime() > Date.now();
    const vencimento = vencimentoAoMeioDia(payment.dueDate);
    if (emTeste && payload.subscriptionId && vencimento) {
      await subscriptionRepository.ligarCartaoNoTeste(business.id, {
        subscriptionId: payload.subscriptionId,
        customerId: payload.customerId,
        fimDoTeste: vencimento,
      });
      estadoContaService.invalidar(business.id);
    }
    // Cobrança gerada antes do vencimento: quem segue valendo é o período atual.
    await guardarSoACobranca(business, cobranca);
    return true;
  }

  return false;
};

const cobrancaComCartaoEm = (data: Record<string, unknown>): string | null => {
  const fim = dataOuNull(data.subscription_current_period_end);
  if (normalizeInternalSubscriptionStatus(data.subscription_status) !== 'trialing' || !fim || fim.getTime() <= Date.now()) {
    return null;
  }
  return fimDoTesteComCartao(dataOuNull(data.created_at) ?? new Date(), fim).toISOString();
};

/**
 * Desconto que ainda vai entrar numa mensalidade do cartão: o guardado, enquanto o Asaas não gera a cobrança,
 * ou o já posto na cobrança gerada, até ela ser paga. Se o valor do plano mudou, a cobrança mudou junto: null.
 */
const descontoDaProximaCobranca = (data: Record<string, unknown>): { valor: number; indicacao: boolean } | null => {
  if (
    data.payment_method !== 'card' ||
    data.subscription_cancel_at_period_end ||
    normalizeInternalSubscriptionStatus(data.subscription_status) !== 'active'
  ) {
    return null;
  }
  const metadata = (data.metadata ?? {}) as {
    descontoPrimeiraMensalidade?: DescontoGuardado | null;
    descontoAplicado?: { cobranca: string; vencimento: string; valorCheio: number; valor: number; indicacao: boolean } | null;
  };
  const guardado = metadata.descontoPrimeiraMensalidade;
  if (guardado?.valor && !guardado.valorCheio) return { valor: guardado.valor, indicacao: guardado.indicacao === true };
  const aplicado = metadata.descontoAplicado;
  const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  return aplicado &&
    aplicado.vencimento >= hoje &&
    aplicado.cobranca !== data.provider_payment_id &&
    aplicado.valorCheio === valorMensal({ plan: data.plan, metadata: data.metadata }, data.plan as PlanName)
    ? { valor: aplicado.valor, indicacao: aplicado.indicacao }
    : null;
};

/**
 * Cartão pelo Checkout Asaas. Durante o teste a primeira cobrança fica para o fim do teste com
 * cartão (14 dias do cadastro, sem encurtar teste estendido); fora do teste, cobra hoje.
 * O desconto (cupom ou indicação de embaixador) vale só na primeira mensalidade, e fica em
 * metadata.descontoPrimeiraMensalidade. No teste, a assinatura nasce com o valor cheio e o webhook baixa a
 * primeira cobrança. Fora dele a primeira é paga na hora: a assinatura nasce com desconto e o webhook a leva
 * ao valor cheio quando a primeira é paga (`voltarAoValorCheio`).
 */
const criarCheckoutCartao = async ({
  business,
  plan,
  valorCheio,
  desconto,
  cupom,
  couponCode,
  indicacao,
}: {
  business: BusinessBillingContext;
  plan: PlanId;
  valorCheio: number;
  desconto: number;
  cupom: AppliedCoupon | null;
  couponCode: string | null;
  indicacao: boolean;
}): Promise<Record<string, unknown>> => {
  const agora = new Date();
  const fimDoTeste = dataOuNull(business.subscription_current_period_end);
  const emTeste = business.subscription_status === 'trialing' && !!fimDoTeste && fimDoTeste.getTime() > agora.getTime();
  const criadoEm = dataOuNull(business.created_at) ?? agora;
  const nextDueDate = emTeste ? fimDoTesteComCartao(criadoEm, fimDoTeste) : agora;
  const base = process.env.FRONTEND_URL || 'http://localhost:3000';

  // Nunca duas assinaturas de cartão: a anterior (recusada, cancelada ou de outro checkout) sai antes.
  if (business.payment_method === 'card' && business.provider_subscription_id) {
    await removerAssinaturaCartao(business.id, String(business.provider_subscription_id));
  }

  // Os checkouts anteriores continuam achando o negócio (dois cliques, voltar antes do webhook).
  const metadata = metadataDe(business);
  const ultimo = metadata.checkoutCartao as { id?: string; plano?: string } | undefined;
  const anterior = ultimo?.id;
  const lista = Array.isArray(metadata.checkoutsCartao)
    ? (metadata.checkoutsCartao as string[])
    : anterior
      ? [anterior]
      : [];
  const guardado = metadata.descontoPrimeiraMensalidade as DescontoGuardado | null | undefined;
  const anteriores: Record<string, DetalheCheckout> = {
    // Checkout aberto antes de o plano e o desconto serem guardados por checkout.
    ...(anterior && ultimo?.plano ? { [anterior]: { plano: ultimo.plano, desconto: guardado ?? null } } : {}),
    ...detalhesDosCheckouts(metadata),
  };
  // Mesmo plano aberto de novo sem o cupom: o uso dele já foi consumido, então continua valendo.
  const doUltimo = anterior ? anteriores[anterior] : undefined;
  const cupomDoMesmoPlano = doUltimo?.plano === plan && !doUltimo.desconto?.indicacao ? doUltimo.desconto : null;
  const qual: DescontoGuardado | null =
    desconto > 0
      ? { valor: desconto, ...(indicacao ? { indicacao: true } : { cupom: cupom?.code ?? couponCode }) }
      : cupomDoMesmoPlano && { valor: cupomDoMesmoPlano.valor, cupom: cupomDoMesmoPlano.cupom };
  const descontoDeste: DescontoGuardado | null = qual && !emTeste ? { ...qual, valorCheio } : qual;

  const checkout = await asaasService.criarCheckoutCartao({
    business,
    plan,
    ...(descontoDeste?.valorCheio
      ? { valor: comDesconto(valorCheio, descontoDeste.valor), valorDepois: valorCheio }
      : { valor: valorCheio }),
    nextDueDate,
    urlRetorno: `${base}/dashboard/planos?cartao=retorno`,
  });
  const ids = [...lista.filter((id) => id !== checkout.checkoutId), checkout.checkoutId].slice(-10);
  const detalhes: Record<string, DetalheCheckout> = {
    ...anteriores,
    [checkout.checkoutId]: { plano: plan, desconto: descontoDeste },
  };
  await subscriptionRepository.mesclarMetadataCobranca(business.id, {
    checkoutsCartao: ids,
    checkoutCartao: { id: checkout.checkoutId, plano: plan, criadoEm: agora.toISOString() },
    detalhesCheckout: Object.fromEntries(Object.entries(detalhes).filter(([id]) => ids.includes(id))),
    ...(descontoDeste
      ? { descontoPrimeiraMensalidade: descontoDeste }
      : // Checkout abandonado com desconto da indicação, ou já cobrado com desconto: não pode valer para este, que não tem.
        guardado?.indicacao === true || guardado?.valorCheio
        ? { descontoPrimeiraMensalidade: null }
        : {}),
  });
  logger.info(
    { businessId: business.id, plan, emTeste, nextDueDate: nextDueDate.toISOString(), reason: 'card_checkout_created' },
    'Checkout de cartão do Asaas criado'
  );

  return {
    provider: 'asaas',
    formaPagamento: 'card',
    checkoutUrl: checkout.url,
    cobrancaEm: nextDueDate.toISOString(),
    plan,
  };
};

export const billingService = {
  async createCheckoutSession(
    businessId: string,
    plan: string,
    paymentMethod: string,
    couponCode: string | null = null
  ): Promise<Record<string, unknown>> {
    logger.info(
      {
        event: 'billing_checkout_start',
        businessId,
        plan,
        paymentMethod,
      },
      'Iniciando checkout de billing'
    );

    // Uso de cupom reservado (atômico) antes de qualquer cobrança; devolvido se o checkout falhar.
    let couponReservadoId: string | null = null;

    try {
      if (!VALID_PAYMENT_METHODS.has(paymentMethod)) {
        throw new AppError(
          'Método de pagamento inválido para checkout',
          400,
          'INVALID_PAYMENT_METHOD'
        );
      }

      const business = (await subscriptionRepository.getBusinessBillingContext(
        businessId
      )) as BusinessBillingContext | null;

      if (!business) {
        throw new NotFoundError('Negócio');
      }
      recusarSeAnual(business);

      const fallbackPlan = resolveCheckoutPlanFromBusiness(business);
      const requestedPlan = String(plan || '').trim().toLowerCase();

      if (requestedPlan && !VALID_PLANS.has(requestedPlan)) {
        throw new AppError('Plano inválido para checkout', 400, 'INVALID_PLAN');
      }

      // Honra o plano escolhido pelo usuário no checkout. Só recorre ao
      // desired_plan/plan salvo quando nenhum plano válido é enviado na requisição.
      const checkoutPlan =
        requestedPlan && VALID_PLANS.has(requestedPlan) ? requestedPlan : fallbackPlan;

      // Plano escolhido na tela de pagamento: não pode caber menos profissionais do que a conta tem ativas.
      const limiteExcedido = bloqueioDowngrade(
        checkoutPlan as PlanId,
        await planChangeRepository.contarProfissionaisAtivas(businessId)
      );
      if (limiteExcedido) throw new AppError(limiteExcedido, 409, 'LIMITE_PROFISSIONAIS');

      // Mantém o desired_plan sincronizado com a escolha do checkout para que o
      // status de billing e a tela de pagamento reflitam o plano correto.
      if (checkoutPlan !== fallbackPlan) {
        await subscriptionRepository.setDesiredPlan(businessId, checkoutPlan);
        logger.info(
          {
            businessId,
            requestedPlan: checkoutPlan,
            previousDesiredPlan: fallbackPlan,
            subscriptionStatus: business.subscription_status,
            reason: 'desired_plan_updated_from_checkout',
          },
          'desired_plan atualizado a partir do plano selecionado no checkout'
        );
      }

      const providerName = billingProviderFactory.resolveProviderByPaymentMethod(paymentMethod);
      const provider = billingProviderFactory.getProvider(providerName);

      // Salão sem valor combinado é sob consulta: recusa antes de abrir qualquer cobrança.
      const baseAmount = valorMensalOuErro(business, checkoutPlan as PlanName);
      const {
        finalAmount: rawFinalAmount,
        discount: rawDiscount,
        coupon: cupomValido,
      } = (await couponService.validate(couponCode ?? '', baseAmount)) as {
        finalAmount: number;
        discount: number;
        coupon: AppliedCoupon | null;
      };

      let finalAmount = rawFinalAmount;
      let discount = rawDiscount;

      if (finalAmount > 0 && finalAmount < 5) {
        finalAmount = 5;
        discount = Number((baseAmount - finalAmount).toFixed(2));
      }

      // Cupom e indicação não somam: vale o maior, e o cupom que perde não é gasto.
      const daIndicacao = await indicacoesService.descontoDisponivel(business, checkoutPlan, baseAmount);
      const indicacao = daIndicacao && daIndicacao.valor >= discount ? daIndicacao : null;
      const appliedCoupon = indicacao ? null : cupomValido;
      if (indicacao) {
        discount = indicacao.valor;
        finalAmount = Number((baseAmount - discount).toFixed(2));
      }

      if (appliedCoupon) {
        await couponService.reserve(appliedCoupon.id);
        couponReservadoId = appliedCoupon.id;
      }

      if (finalAmount === 0) {
        const activationCouponCode = appliedCoupon?.code || couponCode || null;

        await subscriptionRepository.updateSubscriptionState(businessId, {
          plan: checkoutPlan,
          paymentMethod: 'coupon',
          subscriptionStatus: 'active',
          provider: 'coupon',
          cancelAtPeriodEnd: false,
          ...(business.ciclo === 'anual' ? { ciclo: 'mensal' as const } : {}),
        });

        couponReservadoId = null; // ativação concluída: o uso fica consumido

        logger.info(
          {
            email: business.email,
            businessId,
            desiredPlan: checkoutPlan,
            subscriptionStatus: 'active',
            paymentRequired: false,
            checkoutCreated: false,
            paymentProvider: 'coupon',
            reason: 'coupon_free_activation',
            couponCode: activationCouponCode,
          },
          'Ativacao gratuita aplicada via cupom'
        );

        return {
          type: 'FREE_ACTIVATION',
          activated: true,
          plan: checkoutPlan,
        };
      }

      if (paymentMethod === 'card') {
        const checkoutCartao = await criarCheckoutCartao({
          business,
          plan: checkoutPlan as PlanId,
          valorCheio: baseAmount,
          desconto: discount,
          cupom: appliedCoupon,
          couponCode,
          indicacao: !!indicacao,
        });
        couponReservadoId = null; // checkout criado: o uso fica consumido
        return checkoutCartao;
      }

      const idempotencyKey = `pix-checkout:${businessId}:${plan}:${crypto.randomUUID()}`;
      const pixCheckout = await (provider as typeof asaasProvider).createSubscription({
        business,
        plan: checkoutPlan,
        amount: finalAmount,
        idempotencyKey,
        onCustomerResolved: (customer: unknown) =>
          subscriptionRepository.setAsaasCustomerId(businessId, customer as string),
      });

      couponReservadoId = null; // checkout Asaas criado: o uso fica consumido

      const pxCheckout = pixCheckout as {
        payment?: AsaasPayment | null;
        subscription?: { id?: string } | null;
        customer?: { id?: string } | null;
        pixData?: PixData | null;
      };

      const payment = pxCheckout.payment || null;
      const mappedStatus = provider.mapExternalStatusToInternalStatus(payment?.status);
      const internalStatus: InternalSubscriptionStatus =
        mappedStatus === 'active' ? 'pending' : (mappedStatus as InternalSubscriptionStatus);
      const resolvedPlan =
        resolvePlanFromExternalReference(payment?.externalReference) || checkoutPlan;

      await updateBusinessFromAsaasPayment({
        business,
        plan: resolvedPlan,
        payment: payment as AsaasPayment,
        subscriptionId:
          pxCheckout.subscription?.id || payment?.subscription || null,
        customerId: pxCheckout.customer?.id || null,
        internalStatus,
        eventType: 'checkout.pix.created',
      });

      await saveAsaasPaymentSnapshot({
        businessId,
        payment: payment as AsaasPayment,
        subscriptionId:
          pxCheckout.subscription?.id || payment?.subscription || null,
        internalStatus,
        pixData: pxCheckout.pixData,
        plano: resolvedPlan,
      });

      logger.info(
        {
          email: business.email,
          businessId,
          desiredPlan: resolvedPlan,
          subscriptionStatus: internalStatus,
          paymentRequired: internalStatus !== 'active',
          checkoutCreated: true,
          paymentProvider: 'asaas',
          reason: 'pix_checkout_created',
        },
        'Checkout de onboarding criado'
      );

      return {
        provider: 'asaas',
        paymentId: payment?.id || null,
        subscriptionId:
          pxCheckout.subscription?.id || payment?.subscription || null,
        invoiceUrl: payment?.invoiceUrl || null,
        bankSlipUrl: payment?.bankSlipUrl || null,
        status: internalStatus,
        plan: resolvedPlan,
        pixQrCode: pxCheckout.pixData?.qrCode || null,
        qrCode: pxCheckout.pixData?.qrCode || null,
        pixCopyPaste: pxCheckout.pixData?.pixCopyPaste || null,
        expiresAt: pxCheckout.pixData?.expiresAt || null,
        discount,
        coupon: appliedCoupon
          ? {
              id: appliedCoupon.id,
              code: appliedCoupon.code,
              discountType: appliedCoupon.discount_type,
              discountValue: appliedCoupon.discount_value,
            }
          : null,
        indicacao: indicacao ? { nome: indicacao.nome, percentual: indicacao.percentual } : null,
      };
    } catch (error) {
      if (couponReservadoId) {
        await couponService.release(couponReservadoId).catch((releaseErr: unknown) => {
          logger.error({ err: releaseErr, businessId }, 'Falha ao devolver uso reservado do cupom');
        });
      }
      const traceCode = `billing-checkout:${crypto.randomUUID()}`;

      const err = error as {
        code?: string;
        statusCode?: number;
        providerStatus?: number;
        providerData?: unknown;
      } | null;

      logger.error(
        {
          event: 'billing_checkout_error',
          traceCode,
          businessId,
          plan,
          paymentMethod,
          code: err?.code || null,
          statusCode: err?.statusCode || null,
          providerStatus: err?.providerStatus || null,
          providerData: err?.providerData || null,
        },
        'Falha ao criar checkout de billing'
      );

      const normalizedPaymentMethod = String(paymentMethod || '').trim().toLowerCase();
      if (normalizedPaymentMethod === 'pix' && isAsaasCustomerCreationFailure(error)) {
        const controlledError = new AppError(
          'Não foi possível criar o cliente no Asaas. Verifique os dados cadastrais e tente novamente.',
          400,
          'ASAAS_CUSTOMER_CREATE_ERROR'
        ) as AppError & {
          details?: unknown;
          providerStatus?: number | null;
          providerData?: unknown;
          providerHeaders?: unknown;
        };

        controlledError.details = { traceCode };
        controlledError.providerStatus = err?.providerStatus || err?.statusCode || null;
        controlledError.providerData = err?.providerData || null;
        controlledError.providerHeaders = (error as { providerHeaders?: unknown })?.providerHeaders || null;

        throw controlledError;
      }

      throw error;
    }
  },

  async getStatus(businessId: string): Promise<Record<string, unknown>> {
    const data = (await subscriptionRepository.getSubscriptionStatus(
      businessId
    )) as Record<string, unknown> | null;

    if (!data) {
      throw new NotFoundError('Negócio');
    }

    const provider = resolveBillingProviderFromContext(data);
    const subscriptionStatus = normalizeInternalSubscriptionStatus(data.subscription_status);

    const paymentRequired = !hasActivePaymentEvidence(data, provider);
    const fimCortesia = data.cortesia_fim ? new Date(data.cortesia_fim as string) : null;
    const contrato = data.ciclo === 'anual' ? await anualRepository.vigenteDoNegocio(businessId) : null;

    return {
      plan: data.plan,
      desiredPlan: resolveCheckoutPlanFromBusiness(data as Partial<BusinessBillingContext>),
      provider,
      paymentMethod: data.payment_method || null,
      subscriptionStatus,
      paymentRequired,
      currentPeriodStart:
        data.current_period_start || data.subscription_current_period_start,
      currentPeriodEnd:
        data.current_period_end || data.subscription_current_period_end,
      nextDueDate:
        data.next_due_date ||
        data.current_period_end ||
        data.subscription_current_period_end,
      lastPaymentDate: data.last_payment_date || null,
      canceledAt: data.canceled_at || null,
      cancelAtPeriodEnd: Boolean(data.subscription_cancel_at_period_end),
      hasCustomer: Boolean(data.provider_customer_id),
      providerCustomerId: data.provider_customer_id || null,
      providerSubscriptionId: data.provider_subscription_id || null,
      providerPaymentId: data.provider_payment_id || null,
      // metadata fica só no servidor: guarda o token do cartão (metadata.cartao) e os checkouts.
      // No teste: quando o cartão seria cobrado se cadastrado agora (14 dias do cadastro).
      cobrancaComCartaoEm: cobrancaComCartaoEm(data),
      // Salão sob consulta: o valor que vale para este negócio no Salão (combinado, ou o legado de quem
      // já está no Salão); null = sob consulta.
      valorSalao: valorMensal({ plan: data.plan, metadata: data.metadata }, 'premium'),
      valorAnualSalao: valorAnualCombinadoDe(data.metadata),
      // Plano anual: 'anual' com `anual` nulo é o ano que já acabou e pode ser renovado.
      ciclo: data.ciclo === 'anual' ? 'anual' : 'mensal',
      anual: contrato?.fim
        ? {
            contratoId: contrato.id,
            plano: contrato.plano,
            fim: contrato.fim.toISOString(),
            podeRenovar: contrato.fim.getTime() - Date.now() <= JANELA_RENOVACAO_DIAS * 86_400_000,
          }
        : null,
      // Cartão fora do teste: a 1ª foi cheia e o desconto (indicação ou cupom) entra na mensalidade seguinte.
      descontoProximaCobranca: descontoDaProximaCobranca(data),
      // Programa de embaixadores: em cortesia, a tela de planos mostra o plano e até quando vale.
      cortesia: data.cortesia_id && data.cortesia_plano && cortesiaVigente({ situacao: 'ativa', fim: fimCortesia }, new Date())
        ? {
            plano: String(data.cortesia_plano),
            // Automática: a data avança sozinha e é interna.
            fim: fimCortesia && data.cortesia_gratuidade !== 'automatica' ? fimCortesia.toISOString() : null,
            gratuidade: data.cortesia_gratuidade ?? null,
          }
        : null,
    };
  },

  /**
   * Teste com cartão estendido pelo SuperAdmin: a 1ª cobrança pendente vai para o novo fim do teste e a
   * assinatura passa a vencer um mês depois. Devolve false quando o negócio não tem teste com cartão.
   */
  async moverVencimentoDoTesteCartao(businessId: string, novoFim: Date): Promise<boolean> {
    const context = (await subscriptionRepository.getBusinessBillingContext(businessId)) as BusinessBillingContext | null;
    if (
      !context ||
      context.payment_method !== 'card' ||
      !context.provider_subscription_id ||
      context.subscription_cancel_at_period_end ||
      normalizeInternalSubscriptionStatus(context.subscription_status) !== 'trialing'
    ) {
      return false;
    }
    const ymd = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const pendente = await subscriptionRepository.cobrancaPendenteCartao(businessId);
    if (pendente) {
      await asaasService.atualizarCobranca(pendente, { dueDate: ymd(novoFim) });
    }
    const seguinte = new Date(novoFim);
    seguinte.setMonth(seguinte.getMonth() + 1);
    await asaasService.atualizarAssinatura(String(context.provider_subscription_id), {
      nextDueDate: ymd(seguinte),
      updatePendingPayments: false,
    });
    return true;
  },

  /**
   * Cortesia (programa de embaixadores): leva a cobrança da assinatura de cartão no Asaas para `novaData`.
   * As mensalidades já geradas vencem em `novaData` e nos meses seguintes, e a próxima da assinatura vem
   * depois delas. Devolve false quando não há assinatura a mover (Pix é cobrança avulsa, sem assinatura).
   */
  async moverCobrancaRecorrente(businessId: string, novaData: Date): Promise<boolean> {
    const context = semACortesia((await subscriptionRepository.getBusinessBillingContext(businessId)) as BusinessBillingContext | null);
    if (
      !context ||
      context.provider !== 'asaas' ||
      !context.provider_subscription_id ||
      context.subscription_cancel_at_period_end ||
      normalizeInternalSubscriptionStatus(context.subscription_status) === 'canceled'
    ) {
      return false;
    }
    const ymd = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const mesSeguinte = (d: Date) => fimDaCortesia(d, 1) as Date;
    const mensalidades = (await subscriptionRepository.cobrancasAbertas(businessId)).filter(
      (c) => c.tipo === 'mensalidade' && c.provider_subscription_id === context.provider_subscription_id
    );
    let proxima = novaData;
    for (const c of mensalidades) {
      await asaasService.atualizarCobranca(c.provider_payment_id, { dueDate: ymd(proxima) });
      proxima = mesSeguinte(proxima);
    }
    await asaasService.atualizarAssinatura(String(context.provider_subscription_id), {
      nextDueDate: ymd(proxima),
      updatePendingPayments: false,
    });
    return true;
  },

  /**
   * Cortesia: cancela no Asaas as cobranças avulsas em aberto (Pix do mês e diferença de upgrade), para
   * ninguém ser cobrado durante ela. A mensalidade do cartão fica: quem cuida é moverCobrancaRecorrente.
   */
  async cancelarCobrancasAvulsas(businessId: string): Promise<string[]> {
    const canceladas: string[] = [];
    for (const c of await subscriptionRepository.cobrancasAbertas(businessId)) {
      if (c.tipo === 'mensalidade' && c.payment_method === 'card') continue;
      try {
        await asaasService.cancelarCobranca(c.provider_payment_id);
      } catch (error) {
        // 404: o Asaas não tem mais a cobrança, então não há o que cancelar.
        if ((error as { statusCode?: number } | null)?.statusCode !== 404) throw error;
      }
      await subscriptionRepository.marcarCobrancasCanceladas([c.provider_payment_id]);
      canceladas.push(c.provider_payment_id);
    }
    return canceladas;
  },

  /**
   * Resync do SuperAdmin: consulta no Asaas a última cobrança do negócio e aplica o status dela, pelo
   * mesmo caminho do "Já paguei" (getPixPaymentStatus), que vale para cartão e Pix.
   */
  async resincronizarAsaas(businessId: string): Promise<Record<string, unknown>> {
    const context = (await subscriptionRepository.getBusinessBillingContext(businessId)) as BusinessBillingContext | null;
    if (!context) {
      throw new NotFoundError('Negócio');
    }
    if (!context.provider_payment_id) {
      throw new AppError('Este negócio não tem cobrança no Asaas para sincronizar.', 400, 'SEM_COBRANCA_ASAAS');
    }
    await this.getPixPaymentStatus(businessId, context.provider_payment_id);
    return this.getStatus(businessId);
  },

  async cancelSubscription(businessId: string): Promise<Record<string, unknown>> {
    const context = semACortesia((await subscriptionRepository.getBusinessBillingContext(
      businessId
    )) as BusinessBillingContext | null);

    if (!context) {
      throw new NotFoundError('Negócio');
    }
    recusarSeAnual(context);

    const providerName = resolveBillingProviderFromContext(
      context as unknown as Record<string, unknown>
    );

    if (!providerName) {
      throw new AppError(
        'Nenhum provider de billing vinculado à conta',
        400,
        'BILLING_PROVIDER_NOT_SET'
      );
    }

    const provider = billingProviderFactory.getProvider(providerName);


    if (context.provider_subscription_id) {
      await (provider as typeof asaasProvider).cancelSubscription({
        subscriptionId: context.provider_subscription_id as string,
      });
    }

    // Pix é cobrança mês a mês: cancelar só impede a próxima. No cartão, remover a assinatura no
    // Asaas apaga também a cobrança pendente. O acesso continua até o fim do período pago, ou do
    // teste, quando a rotina de expiração marca 'canceled'. Sem período pago (pendente,
    // atrasada), cancela na hora.
    const status = normalizeInternalSubscriptionStatus(context.subscription_status);
    const fimPeriodo = parseDate(context.current_period_end ?? context.subscription_current_period_end);
    const mantemAcesso =
      (status === 'active' || status === 'trialing') && Boolean(fimPeriodo && fimPeriodo.getTime() > Date.now());
    const statusFinal = mantemAcesso ? status : 'canceled';
    const canceledAt = new Date();

    await subscriptionRepository.updateSubscriptionState(businessId, {
      provider: 'asaas',
      paymentMethod: context.payment_method === 'card' ? 'card' : 'pix',
      subscriptionStatus: statusFinal,
      canceledAt,
      cancelAtPeriodEnd: true,
      metadata: {
        billingProvider: 'asaas',
        cancelSource: 'manual_action',
      },
    });

    return {
      provider: 'asaas',
      subscriptionStatus: statusFinal,
      cancelAtPeriodEnd: true,
      currentPeriodEnd: mantemAcesso ? fimPeriodo!.toISOString() : null,
      canceledAt: canceledAt.toISOString(),
    };
  },

  async reactivateSubscription(businessId: string): Promise<Record<string, unknown>> {
    const context = (await subscriptionRepository.getBusinessBillingContext(
      businessId
    )) as BusinessBillingContext | null;

    if (!context) {
      throw new NotFoundError('Negócio');
    }
    recusarSeAnual(context);

    const providerName = resolveBillingProviderFromContext(
      context as unknown as Record<string, unknown>
    );

    if (!providerName) {
      throw new AppError(
        'Nenhum provider de billing vinculado à conta',
        400,
        'BILLING_PROVIDER_NOT_SET'
      );
    }

    const provider = billingProviderFactory.getProvider(providerName);


    // Cartão cancelado ainda no período (ou no teste): o Asaas não restaura assinatura removida, então
    // cria outra com o cartão guardado, vencendo no fim do período. Sem cartão guardado, novo checkout.
    const statusAtual = normalizeInternalSubscriptionStatus(context.subscription_status);
    if (
      context.payment_method === 'card' &&
      context.subscription_cancel_at_period_end &&
      (statusAtual === 'active' || statusAtual === 'trialing')
    ) {
      const token = (metadataDe(context).cartao as { token?: string } | undefined)?.token;
      const fim = parseDate(context.current_period_end ?? context.subscription_current_period_end);
      const escolhido = (metadataDe(context).checkoutCartao as { plano?: string } | undefined)?.plano;
      // No teste, o plano do negócio é o Equipe do teste; o que vale é o escolhido no checkout.
      const planoCartao = ((context.plano_agendado as string | null) ||
        (statusAtual === 'trialing' ? escolhido : null) ||
        context.plan ||
        'basico') as PlanName;
      if (!token || !fim || !context.provider_customer_id) {
        const checkout = await this.createCheckoutSession(businessId, planoCartao, 'card');
        return { ...checkout, reactivationMode: 'new_card_checkout' };
      }
      // Nunca duas assinaturas cobrando (a anterior já deveria ter saído no cancelamento).
      if (context.provider_subscription_id) {
        await removerAssinaturaCartao(businessId, String(context.provider_subscription_id));
      }
      const assinatura = await asaasService.criarAssinaturaComToken({
        customerId: context.provider_customer_id,
        token,
        valor: valorMensal(context, planoCartao) ?? PLAN_PRICES[planoCartao] ?? PLAN_PRICES.basico,
        nextDueDate: fim.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }),
        externalReference: `business:${businessId}:plan:${planoCartao}:cartao`,
      });
      await subscriptionRepository.updateSubscriptionState(businessId, {
        provider: 'asaas',
        paymentMethod: 'card',
        providerSubscriptionId: assinatura.id,
        cancelAtPeriodEnd: false,
      });
      estadoContaService.invalidar(businessId);
      return { provider: 'asaas', subscriptionStatus: statusAtual, reactivationMode: 'resumed' };
    }
    // Pix cancelado que ainda está no período pago: só desfaz o cancelamento.
    if (
      normalizeInternalSubscriptionStatus(context.subscription_status) === 'active' &&
      context.subscription_cancel_at_period_end
    ) {
      await subscriptionRepository.updateSubscriptionState(businessId, {
        provider: 'asaas',
        cancelAtPeriodEnd: false,
      });
      return { provider: 'asaas', subscriptionStatus: 'active', reactivationMode: 'resumed' };
    }

    // Com downgrade agendado, a próxima cobrança Pix já sai no plano novo.
    const plan = (context.plano_agendado as string | null) || context.plan || 'basico';
    const checkout = await this.createCheckoutSession(businessId, plan, 'pix');

    return {
      ...checkout,
      reactivationMode: 'new_pix_checkout',
    };
  },

  async getPixPaymentStatus(
    businessId: string,
    paymentId: string
  ): Promise<Record<string, unknown>> {
    const existingPayment = (await subscriptionRepository.findBillingPaymentByProviderPaymentId(
      'asaas',
      paymentId
    )) as { business_id?: string } | null;

    if (existingPayment && existingPayment.business_id !== businessId) {
      throw new UnauthorizedError('Cobrança Pix não pertence ao negócio autenticado');
    }

    const provider = billingProviderFactory.getProvider('asaas');
    const paymentResult = (await provider.getPaymentStatus(paymentId)) as {
      payment: AsaasPayment;
      pixData: PixData | null;
    };

    const payment = paymentResult.payment;
    const internalStatus = provider.mapExternalStatusToInternalStatus(
      payment?.status
    ) as InternalSubscriptionStatus;

    const situacao = {
      provider: 'asaas',
      paymentId: payment?.id || paymentId,
      subscriptionId: payment?.subscription || null,
      status: internalStatus,
      externalStatus: payment?.status || null,
      qrCode: paymentResult.pixData?.qrCode || null,
      pixCopyPaste: paymentResult.pixData?.pixCopyPaste || null,
      expiresAt: paymentResult.pixData?.expiresAt || null,
      dueDate: paymentResult.pixData?.dueDate || null,
      confirmedDate: paymentResult.pixData?.confirmedDate || null,
    };
    const aviso = asaasMapper.normalizeAsaasWebhookPayload({ event: 'pix.status.refresh', payment } as never) as NormalizedWebhookPayload;
    const contrato = await contratoDoAviso(aviso);
    if (contrato) {
      if (contrato.businessId !== businessId) {
        throw new UnauthorizedError('Cobrança Pix não pertence ao negócio autenticado');
      }
      await tratarAvisoAnual(contrato, aviso);
      return situacao;
    }

    const business = semACortesia((await subscriptionRepository.getBusinessBillingContext(
      businessId
    )) as BusinessBillingContext | null);

    if (!business) {
      throw new NotFoundError('Negócio');
    }

    const paymentBusinessId = asaasMapper.extractBusinessIdFromExternalReference(
      payment?.externalReference
    );

    if (paymentBusinessId && paymentBusinessId !== businessId) {
      throw new UnauthorizedError('Cobrança Pix não pertence ao negócio autenticado');
    }

    if (
      payment?.customer &&
      business.provider_customer_id &&
      payment.customer !== business.provider_customer_id
    ) {
      throw new UnauthorizedError('Cobrança Pix não pertence ao negócio autenticado');
    }

    if (await mensalidadeDuranteAnual(business, aviso)) return situacao;

    const resolvedPlan =
      resolvePlanFromExternalReference(payment?.externalReference) || business.plan || 'basico';

    const pixApagado =
      (payment as { deleted?: boolean } | null)?.deleted === true &&
      payment?.billingType !== 'CREDIT_CARD' &&
      internalStatus !== 'active' &&
      !ehReferenciaUpgrade(payment?.externalReference);
    if (pixApagado) {
      // Cobrança cancelada (o Asaas mantém o status PENDING): a tela avisa e a conta não muda.
      await subscriptionRepository.marcarCobrancasCanceladas([paymentId]);
      return {
        provider: 'asaas',
        paymentId,
        subscriptionId: null,
        status: 'canceled',
        externalStatus: 'DELETED',
        qrCode: null,
        pixCopyPaste: null,
        expiresAt: null,
        dueDate: null,
        confirmedDate: null,
      };
    }

    if (ehReferenciaUpgrade(payment?.externalReference)) {
      // Diferença de upgrade (2D): a consulta não pode tratar como mensalidade (reiniciaria
      // o período e marcaria a assinatura como pendente enquanto o Pix não é pago).
      await planChangeService.webhookUpgradePix(
        payment as unknown as Record<string, unknown>,
        businessId,
        resolvedPlan as PlanName
      );
    } else if (
      internalStatus === 'canceled' &&
      (await tratarEstornoAntigo(
        business,
        aviso
      ))
    ) {
      // Estorno do que já foi substituído: o status não muda.
    } else if (
      payment?.billingType === 'CREDIT_CARD' &&
      (await tratarCobrancaCartao(
        business,
        aviso
      ))
    ) {
      // Cobrança de cartão já tratada (pendente futura, apagada ou antiga): o status não muda.
    } else {
      await updateBusinessFromAsaasPayment({
        business,
        plan: payment?.billingType === 'CREDIT_CARD'
          ? planoDoCartao(business, aviso)
          : resolvedPlan,
        payment,
        subscriptionId:
          payment?.subscription || business.provider_subscription_id || null,
        customerId:
          payment?.customer || business.provider_customer_id || null,
        internalStatus,
        eventType: 'pix.status.refresh',
        paymentMethod: payment?.billingType === 'CREDIT_CARD' ? 'card' : 'pix',
      });

      await saveAsaasPaymentSnapshot({
        businessId,
        payment,
        subscriptionId:
          payment?.subscription || business.provider_subscription_id || null,
        internalStatus,
        pixData: paymentResult.pixData,
        plano: resolvedPlan,
        paymentMethod: payment?.billingType === 'CREDIT_CARD' ? 'card' : 'pix',
      });
    }

    return situacao;
  },

  validateAsaasWebhook(headers: Record<string, unknown> = {}): true {
    const configuredToken = process.env.ASAAS_WEBHOOK_TOKEN;

    if (!configuredToken) {
      // Fora de produção (dev/teste) o webhook pode rodar sem token; em produção falha fechado.
      if (process.env.NODE_ENV === 'production') {
        throw new UnauthorizedError('Assinatura do webhook Asaas inválida');
      }
      return true;
    }

    const token = resolveAsaasWebhookToken(headers);

    if (!token) {
      throw new UnauthorizedError('Assinatura do webhook Asaas inválida');
    }

    const tokenBuffer = Buffer.from(token, 'utf8');
    const configuredBuffer = Buffer.from(configuredToken, 'utf8');

    if (
      tokenBuffer.length !== configuredBuffer.length ||
      !crypto.timingSafeEqual(tokenBuffer, configuredBuffer)
    ) {
      throw new UnauthorizedError('Assinatura do webhook Asaas inválida');
    }

    return true;
  },

  async handleAsaasWebhook(
    payload: Record<string, unknown>,
    headers: Record<string, unknown> = {}
  ): Promise<{ processed: boolean; duplicate?: boolean; eventType?: string }> {
    this.validateAsaasWebhook(headers);

    const provider = billingProviderFactory.getProvider('asaas') as typeof asaasProvider;
    const normalizedPayload = (await provider.handleWebhook(
      payload
    )) as NormalizedWebhookPayload;

    const lockKey = `billing:asaas:${normalizedPayload.eventId}`;
    // $executeRaw (e não $queryRaw): pg_advisory_xact_lock retorna `void`, que o Prisma não
    // consegue desserializar como coluna de resultado (P2010 → 500 em todo webhook).
    await prisma.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}::text))`);

    try {
      const alreadyProcessed =
        await subscriptionRepository.hasProcessedBillingWebhookEvent(
          'asaas',
          normalizedPayload.eventId,
          null
        );

      if (alreadyProcessed) {
        return {
          processed: false,
          duplicate: true,
          eventType: normalizedPayload.eventType,
        };
      }

      // Contrato anual primeiro: as parcelas dele não podem passar pelo fluxo mensal.
      const contrato = await contratoDoAviso(normalizedPayload);
      const business = contrato ? null : semACortesia(await resolveAsaasWebhookBusiness(normalizedPayload, null));
      let processingStatus = 'ignored';
      let resolvedBusinessId: string | null = null;

      if (contrato) {
        resolvedBusinessId = contrato.businessId;
        await tratarAvisoAnual(contrato, normalizedPayload);
        processingStatus = 'processed';
      } else if (business) {
        resolvedBusinessId = business.id;
        const resolvedPlan =
          resolvePlanFromExternalReference(normalizedPayload.externalReference) ||
          business.plan ||
          'basico';

        if (await avulsaCanceladaPorNos(business, normalizedPayload)) {
          // Pix ou upgrade que nós mesmos cancelamos: só o registro dele, a conta não muda.
          await subscriptionRepository.marcarCobrancasCanceladas([normalizedPayload.paymentId!]);
        } else if (await mensalidadeDuranteAnual(business, normalizedPayload)) {
          // Ano já pago: a mensalidade só fica registrada.
        } else if (ehReferenciaUpgrade(normalizedPayload.externalReference)) {
          // Diferença de upgrade (2D): só troca o plano, sem reiniciar o período.
          await planChangeService.webhookUpgradePix(
            normalizedPayload.payment as unknown as Record<string, unknown>,
            business.id,
            resolvedPlan as PlanName
          );
        } else if (await tratarEstornoAntigo(business, normalizedPayload)) {
          // Estorno do que já foi substituído: só o registro dele, a conta não muda.
        } else if (
          normalizedPayload.formaPagamento === 'card' &&
          (await tratarCobrancaCartao(business, normalizedPayload))
        ) {
          // Cartão cadastrado no teste: a cobrança fica para o fim do teste e o status continua trialing.
        } else {
          const planoDaCobranca =
            normalizedPayload.formaPagamento === 'card' ? planoDoCartao(business, normalizedPayload) : resolvedPlan;
          await updateBusinessFromAsaasPayment({
            business,
            plan: planoDaCobranca,
            payment: normalizedPayload.payment as unknown as AsaasPayment,
            subscriptionId:
              normalizedPayload.subscriptionId ||
              business.provider_subscription_id ||
              null,
            customerId:
              normalizedPayload.customerId ||
              business.provider_customer_id ||
              null,
            internalStatus: normalizedPayload.internalStatus,
            eventType: normalizedPayload.eventType,
            paymentMethod: normalizedPayload.formaPagamento,
            client: null,
          });

          await saveAsaasPaymentSnapshot({
            businessId: business.id,
            payment: normalizedPayload.payment as unknown as AsaasPayment,
            subscriptionId:
              normalizedPayload.subscriptionId ||
              business.provider_subscription_id ||
              null,
            internalStatus: normalizedPayload.internalStatus,
            pixData: asaasMapper.mapAsaasPaymentToPixData(normalizedPayload.payment),
            plano: planoDaCobranca,
            paymentMethod: normalizedPayload.formaPagamento,
            client: null,
          });
        }

        processingStatus = 'processed';
      } else {
        logger.warn(
          {
            eventType: normalizedPayload.eventType,
            paymentId: normalizedPayload.paymentId,
            customerId: normalizedPayload.customerId,
            subscriptionId: normalizedPayload.subscriptionId,
          },
          'Webhook Asaas recebido sem negocio correspondente'
        );
      }

      await subscriptionRepository.storeBillingWebhookEvent(
        {
          provider: 'asaas',
          eventId: normalizedPayload.eventId,
          eventType: normalizedPayload.eventType,
          businessId: resolvedBusinessId,
          payload,
          status: processingStatus,
        },
        null
      );

      return {
        processed: true,
        duplicate: false,
        eventType: normalizedPayload.eventType,
      };
    } catch (error) {
      logger.error(
        {
          err: error,
          provider: 'asaas',
          payloadSummary: {
            event: payload?.event || null,
            paymentId: (payload?.payment as { id?: string } | null)?.id || null,
          },
        },
        'Falha ao processar webhook Asaas'
      );

      throw error;
    }
  },
};
