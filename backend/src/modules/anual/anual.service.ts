import { planoAnualAtivo } from '../../config/planoAnual.js';
import { normalizePlan } from '../../config/planPermissions.js';
import { PLAN_CATALOG } from '../../config/planCatalog.js';
import { valorAnual, valorAnualOuErro, valorMensal } from '../../config/valorPlano.js';
import { asaasService, referenciaAnual } from '../../integrations/asaas/service.js';
import { subscriptionRepository } from '../../repositories/subscriptionRepository.js';
import { couponService } from '../../services/couponService.js';
import type { PlanId } from '../../types/domain.js';
import { AppError, NotFoundError } from '../../utils/errors.js';
import logger from '../../utils/logger.js';
import { planChangeRepository } from '../billing/planChange.repository.js';
import { bloqueioDowngrade, direcaoTroca } from '../billing/planChange.rules.js';
import { estadoContaService } from '../conta/estadoConta.service.js';
import { fimDoPeriodoPago, semACortesia } from '../cortesias/cortesias.rules.js';
import { indicacoesService } from '../indicacoes/indicacoes.service.js';
import { anualRepository } from './anual.repository.js';
import {
  JANELA_RENOVACAO_DIAS,
  anualVigente,
  diferencaUpgrade,
  parcelasMax,
  periodoComprado,
  totalComDesconto,
  type StatusContrato,
} from './anual.rules.js';
import type { CompraAnual, ContratoAnual, PedidoAnual, PreviaAnual } from './anual.types.js';

// Compra do plano anual: uma cobrança só, que libera 12 meses quando o Asaas confirma (anual.webhook.ts).
// Aqui nada muda na assinatura: só o upgrade sem diferença a pagar vale na hora.

type Contexto = Record<string, unknown> & { id: string; ciclo?: unknown };
type Pedido = { ctx: Contexto; previa: PreviaAnual; cupomId: string | null; cupomCodigo: string | null };

const DIA_MS = 86_400_000;

const dataOuNull = (valor: unknown): Date | null => {
  if (!valor) return null;
  const d = valor instanceof Date ? valor : new Date(String(valor));
  return Number.isNaN(d.getTime()) ? null : d;
};

const carregar = async (businessId: string): Promise<Contexto> => {
  const ctx = semACortesia((await subscriptionRepository.getBusinessBillingContext(businessId)) as Contexto | null);
  if (!ctx) throw new NotFoundError('Negócio');
  return ctx;
};

/** Desconto equivalente a uma mensalidade: o maior entre cupom e indicação, nunca os dois. */
const descontoDaCompra = async (ctx: Contexto, plano: PlanId, valorTabela: number, codigo: string | null) => {
  const mensalidade = valorMensal(ctx, plano) ?? valorTabela / 12;
  const { discount, coupon } = await couponService.validate(codigo ?? '', mensalidade);
  const daIndicacao = await indicacoesService.descontoDisponivel(ctx as never, plano, mensalidade);
  if (daIndicacao && daIndicacao.valor >= discount) {
    return { valor: daIndicacao.valor, origem: 'indicacao' as const, cupom: null };
  }
  return coupon && discount > 0
    ? { valor: discount, origem: 'cupom' as const, cupom: coupon as { id: string; code: string } }
    : { valor: 0, origem: null, cupom: null };
};

const montarUpgrade = (ctx: Contexto, plano: PlanId, agora: Date): Pedido => {
  const fim = dataOuNull(ctx.current_period_end);
  if (!anualVigente(ctx, agora) || !fim) {
    throw new AppError('Você ainda não tem um plano anual em vigor.', 409, 'SEM_ANUAL');
  }
  const atual = normalizePlan(ctx.plan);
  // Comprou um plano menor com o maior ainda correndo: o ano pago é o do plano que está na fila.
  const em = dataOuNull(ctx.plano_agendado_em);
  const pago = ctx.plano_agendado && em ? normalizePlan(ctx.plano_agendado) : atual;
  if (direcaoTroca(pago, plano) !== 'upgrade') {
    throw new AppError(
      `Durante o ano, só dá para mudar para um plano maior que o ${PLAN_CATALOG[pago].nome}.`,
      400,
      'PLANO_INVALIDO',
    );
  }
  const novo = valorAnualOuErro(ctx, plano);
  const fila = pago !== atual && em ? { valor: valorAnual(ctx, pago) ?? 0, em } : null;
  const { valor } = diferencaUpgrade({ atual: valorAnual(ctx, atual) ?? 0, novo, fim, agora, fila });
  const valeEm = fila && direcaoTroca(atual, plano) === 'downgrade' && fila.em > agora ? fila.em : agora;
  return {
    ctx,
    cupomId: null,
    cupomCodigo: null,
    previa: {
      finalidade: 'upgrade', valorTabela: valor, desconto: 0, origemDesconto: null, valorTotal: valor,
      parcelasMax: parcelasMax(valor), inicio: agora.toISOString(), fim: fim.toISOString(), planoValeEm: valeEm.toISOString(),
    },
  };
};

const montar = async (businessId: string, pedido: PedidoAnual): Promise<Pedido> => {
  const ctx = await carregar(businessId);
  const agora = new Date();
  const plano = pedido.plan;
  if (pedido.finalidade === 'upgrade') return montarUpgrade(ctx, plano, agora);

  // Quem já teve o anual renova, mesmo depois de vencido e com a oferta desligada.
  const finalidade = ctx.ciclo === 'anual' ? 'renovacao' : 'compra';
  if (finalidade === 'compra' && !planoAnualAtivo()) {
    throw new AppError('O plano anual ainda não está disponível.', 409, 'ANUAL_INDISPONIVEL');
  }
  const valorTabela = valorAnualOuErro(ctx, plano);

  const fimAtual = fimDoPeriodoPago({
    status: String(ctx.subscription_status),
    fimDoPeriodo: dataOuNull(ctx.current_period_end ?? ctx.subscription_current_period_end),
  });
  if (anualVigente(ctx, agora) && fimAtual && fimAtual.getTime() - agora.getTime() > JANELA_RENOVACAO_DIAS * DIA_MS) {
    throw new AppError(
      `Você pode renovar a partir de ${JANELA_RENOVACAO_DIAS} dias antes do fim do seu plano.`,
      409,
      'RENOVACAO_CEDO',
    );
  }

  const menor = direcaoTroca(normalizePlan(ctx.plan), plano) === 'downgrade';
  if (menor) {
    const motivo = bloqueioDowngrade(plano, await planChangeRepository.contarProfissionaisAtivas(businessId));
    if (motivo) throw new AppError(motivo, 409, 'DOWNGRADE_BLOQUEADO');
  }

  const desconto =
    finalidade === 'compra'
      ? await descontoDaCompra(ctx, plano, valorTabela, pedido.couponCode || null)
      : { valor: 0, origem: null, cupom: null };
  const valorTotal = totalComDesconto(valorTabela, desconto.valor);
  const { inicio, fim } = periodoComprado(fimAtual, agora);
  return {
    ctx,
    cupomId: desconto.cupom?.id ?? null,
    cupomCodigo: desconto.cupom?.code ?? null,
    previa: {
      finalidade,
      valorTabela,
      desconto: Number((valorTabela - valorTotal).toFixed(2)),
      origemDesconto: desconto.origem,
      valorTotal,
      parcelasMax: parcelasMax(valorTotal),
      inicio: inicio.toISOString(),
      fim: fim.toISOString(),
      planoValeEm: (menor ? inicio : agora).toISOString(),
    },
  };
};

const pagarNoCartao = async (c: ContratoAnual, previa: PreviaAnual): Promise<CompraAnual> => {
  const base = process.env.FRONTEND_URL || 'http://localhost:3000';
  const { checkoutId, url } = await asaasService.criarCheckoutAnual({
    businessId: c.businessId,
    contratoId: c.id,
    plano: c.plano,
    finalidade: c.finalidade,
    valor: previa.valorTotal,
    parcelasMax: previa.parcelasMax,
    urlRetorno: `${base}/dashboard/planos?anual=${c.id}`,
  });
  await anualRepository.gravarCheckout(c.id, checkoutId);
  return { contratoId: c.id, valorTotal: previa.valorTotal, checkoutUrl: url };
};

const pagarNoPix = async (ctx: Contexto, c: ContratoAnual, valor: number): Promise<CompraAnual> => {
  const customerId =
    (ctx.provider_customer_id as string | null) ||
    (ctx.asaas_customer_id as string | null) ||
    (
      await asaasService.getOrCreateAsaasCustomer({
        business: ctx,
        onCustomerResolved: (id: string) => subscriptionRepository.setAsaasCustomerId(ctx.id, id).then(() => undefined),
      })
    ).id;
  const pagamento = await asaasService.createPixCharge({
    customerId,
    businessId: ctx.id,
    plan: c.plano,
    amount: valor,
    externalReference: referenciaAnual(ctx.id, c.plano, c.id),
  });
  if (!pagamento.id) throw new AppError('O Asaas não devolveu a cobrança do Pix.', 502, 'ASAAS_SEM_PAGAMENTO');
  const { pixData } = await asaasService.getPaymentWithPixData(pagamento.id);
  const pix = {
    qrCode: pixData?.qrCode ?? null,
    pixCopyPaste: pixData?.pixCopyPaste ?? null,
    expiresAt: pixData?.expiresAt ? String(pixData.expiresAt) : null,
  };
  // A linha pendente deixa a cobrança visível para quem cancela Pix em aberto (cortesia, outro pagamento).
  await subscriptionRepository.upsertBillingPayment({
    businessId: ctx.id,
    provider: 'asaas',
    providerPaymentId: pagamento.id,
    paymentMethod: 'pix',
    externalStatus: pagamento.status ?? null,
    internalStatus: 'pending',
    amount: valor,
    dueDate: pagamento.dueDate ?? null,
    pixCopyPaste: pix.pixCopyPaste,
    qrCode: pix.qrCode,
    tipo: c.finalidade === 'upgrade' ? 'upgrade' : 'anual',
    plano: c.plano,
    metadata: { contratoId: c.id, rawPayment: pagamento },
  });
  await anualRepository.gravarCobranca(c.id, pagamento.id);
  return { contratoId: c.id, valorTotal: valor, paymentId: pagamento.id, ...pix };
};

const pixJaAberto = async (c: ContratoAnual): Promise<CompraAnual> => {
  const paymentId = c.providerPaymentId!;
  const linha = (await subscriptionRepository.findBillingPaymentByProviderPaymentId('asaas', paymentId)) as {
    pix_copy_paste?: string | null;
    qr_code?: string | null;
  } | null;
  return {
    contratoId: c.id, valorTotal: c.valorTotal, paymentId,
    qrCode: linha?.qr_code ?? null, pixCopyPaste: linha?.pix_copy_paste ?? null, expiresAt: null,
  };
};

export const anualService = {
  async previa(businessId: string, pedido: PedidoAnual): Promise<PreviaAnual> {
    return (await montar(businessId, pedido)).previa;
  },

  async comprar(businessId: string, pedido: PedidoAnual): Promise<CompraAnual> {
    const { ctx, previa, cupomId, cupomCodigo } = await montar(businessId, pedido);
    const { contrato, reaproveitado } = await anualRepository.criar({
      businessId,
      plano: pedido.plan,
      finalidade: previa.finalidade,
      valorTabela: previa.valorTabela,
      desconto: previa.desconto,
      valorTotal: previa.valorTotal,
      forma: pedido.paymentMethod,
      cupom: cupomCodigo,
      indicacao: previa.origemDesconto === 'indicacao',
      ...(previa.finalidade === 'upgrade' ? { fim: new Date(previa.fim) } : {}),
    });
    if (reaproveitado) return pixJaAberto(contrato);

    if (previa.valorTotal === 0) {
      await anualRepository.confirmarPagamento(contrato.id, {
        paymentId: null, installmentId: null, parcelas: 1, forma: pedido.paymentMethod, customerId: null, pagoEm: new Date(),
      });
      estadoContaService.invalidar(businessId);
      return { contratoId: contrato.id, valorTotal: 0, ativado: true };
    }

    let cupomReservado = false;
    try {
      if (cupomId) {
        await couponService.reserve(cupomId);
        cupomReservado = true;
      }
      const compra =
        pedido.paymentMethod === 'card'
          ? await pagarNoCartao(contrato, previa)
          : await pagarNoPix(ctx, contrato, previa.valorTotal);
      logger.info(
        { event: 'anual_compra_aberta', businessId, contratoId: contrato.id, plan: pedido.plan, finalidade: previa.finalidade, forma: pedido.paymentMethod, valor: previa.valorTotal },
        'Compra do plano anual aberta',
      );
      return compra;
    } catch (error) {
      await anualRepository.cancelar(contrato.id).catch((err: unknown) => {
        logger.error({ err, contratoId: contrato.id }, 'Falha ao cancelar o contrato anual que não abriu cobrança');
      });
      if (cupomId && cupomReservado) {
        await couponService.release(cupomId).catch((err: unknown) => {
          logger.error({ err, businessId }, 'Falha ao devolver uso reservado do cupom');
        });
      }
      throw error;
    }
  },

  async situacao(businessId: string, contratoId: string): Promise<{ status: StatusContrato; inicio: string | null; fim: string | null }> {
    const c = await anualRepository.doNegocio(businessId, contratoId);
    if (!c) throw new NotFoundError('Contrato');
    return { status: c.status, inicio: c.inicio?.toISOString() ?? null, fim: c.fim?.toISOString() ?? null };
  },
};
