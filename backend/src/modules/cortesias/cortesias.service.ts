import type { Request } from 'express';
import logger from '../../utils/logger.js';
import { AppError, NotFoundError } from '../../utils/errors.js';
import { painelRepository } from '../admin/painel.repository.js';
import { subscriptionRepository } from '../../repositories/subscriptionRepository.js';
import { billingService } from '../../services/billingService.js';
import { asaasService } from '../../integrations/asaas/service.js';
import { auditLogService } from '../../services/auditLogService.js';
import { estadoContaService } from '../conta/estadoConta.service.js';
import { normalizeInternalSubscriptionStatus } from '../../services/billing/statusMapper.js';
import type { BusinessBillingContext } from '../../types/domain.js';
import { cortesiasRepository, type LinhaCortesia, type NovaCortesia } from './cortesias.repository.js';
import { fimDaCortesia, fimDoPeriodoPago, inicioDaCortesia, semACortesia } from './cortesias.rules.js';
import type { CortesiaDetalhe, PrazoCortesia, SituacaoCortesia } from './cortesias.types.js';

interface AuthUser {
  userId?: string | null;
  businessId?: string | null;
}

const ator = (u: AuthUser | null) => ({ actorUserId: u?.userId ?? null, actorBusinessId: u?.businessId ?? null });
const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

export function paraDetalhe(c: LinhaCortesia): CortesiaDetalhe {
  return {
    id: c.id,
    plano: c.plano,
    inicio: new Date(c.inicio).toISOString(),
    fim: iso(c.fim),
    motivo: c.motivo,
    situacao: c.situacao as SituacaoCortesia,
    concedidaEm: new Date(c.concedida_em).toISOString(),
    concedidaPor: c.concedida_por,
    embaixador: c.embaixador_id
      ? { id: c.embaixador_id, nome: c.embaixador_nome ?? '', apelido: c.embaixador_apelido ?? '' }
      : null,
    gratuidade: c.situacao !== 'ativa' ? null : c.tolerancia_desde ? 'repor' : c.conquistada_em ? 'automatica' : null,
    cobrancaAdiada: c.cobranca_adiada,
    assinaturaCancelada: c.assinatura_cancelada,
  };
}

const semCortesia = () => new AppError('Este negócio não está em cortesia.', 409, 'SEM_CORTESIA');

/** Contexto de cobrança sem o efeito da cortesia. Só negócio não bloqueado pelo admin tem contexto. */
async function cobrancaDoNegocio(tenantId: string): Promise<{ ctx: BusinessBillingContext | null; status: string; pagoAte: Date | null }> {
  const ctx = semACortesia((await subscriptionRepository.getBusinessBillingContext(tenantId)) as BusinessBillingContext | null);
  const status = normalizeInternalSubscriptionStatus(ctx?.subscription_status);
  const fim = ctx?.subscription_current_period_end ?? ctx?.current_period_end ?? null;
  return { ctx, status, pagoAte: fimDoPeriodoPago({ status, fimDoPeriodo: fim ? new Date(fim as string) : null }) };
}

/** Bloqueado pelo admin, o Asaas não seria ajustado (o contexto de cobrança só lê negócio ativo). */
async function exigirDesbloqueado(tenantId: string, acao: string) {
  const linha = await painelRepository.linhaNegocio(tenantId);
  if (!linha) throw new NotFoundError('Negócio');
  if (!linha.ativo) throw new AppError(`Desbloqueie o negócio antes de ${acao} a cortesia.`, 409, 'NEGOCIO_BLOQUEADO');
  return linha;
}

/** Com a cobrança adiada, o atraso de antes ficou para trás: ela vence no fim da cortesia. */
const statusAnterior = (status: string, cobrancaAdiada: boolean): string =>
  cobrancaAdiada && status !== 'trialing' ? 'active' : status;

/** Assinatura recorrente no Asaas que ainda vai cobrar (o que a cortesia precisa adiar ou cancelar). */
function assinaturaCobrando(ctx: BusinessBillingContext | null): string | null {
  if (!ctx?.provider_subscription_id || ctx.provider !== 'asaas' || ctx.subscription_cancel_at_period_end) return null;
  if (normalizeInternalSubscriptionStatus(ctx.subscription_status) === 'canceled') return null;
  return String(ctx.provider_subscription_id);
}

/**
 * Asaas antes do banco: o Pix e o upgrade em aberto são cancelados; com prazo, a cobrança vai para o fim da cortesia; sem prazo, a assinatura é
 * cancelada. Se o Asaas recusar, a exceção sobe e nada é gravado.
 */
async function ajustarAsaas(
  businessId: string,
  fim: Date | null,
  ctx: BusinessBillingContext | null,
  jaCancelada: boolean,
): Promise<{ cobrancaAdiada: boolean; assinaturaCancelada: boolean; cobrancasCanceladas: string[] }> {
  const cobrancasCanceladas = await billingService.cancelarCobrancasAvulsas(businessId);
  if (jaCancelada) return { cobrancaAdiada: false, assinaturaCancelada: true, cobrancasCanceladas };
  if (fim) {
    const adiada = await billingService.moverCobrancaRecorrente(businessId, fim);
    return { cobrancaAdiada: adiada, assinaturaCancelada: false, cobrancasCanceladas };
  }
  const assinatura = assinaturaCobrando(ctx);
  if (assinatura) {
    try {
      await asaasService.cancelSubscription(assinatura);
    } catch (error) {
      // 404: já removida no Asaas (ex.: nova tentativa depois de uma falha ao gravar).
      if ((error as { statusCode?: number } | null)?.statusCode !== 404) throw error;
    }
    return { cobrancaAdiada: false, assinaturaCancelada: true, cobrancasCanceladas };
  }
  return { cobrancaAdiada: false, assinaturaCancelada: false, cobrancasCanceladas };
}

async function comAuditoria<T>(
  acao: string,
  tenantId: string,
  admin: AuthUser | null,
  req: Request | null,
  detalhes: Record<string, unknown>,
  fn: () => Promise<{ resultado: T; extra?: Record<string, unknown> }>,
): Promise<T> {
  try {
    const { resultado, extra } = await fn();
    estadoContaService.invalidar(tenantId);
    await auditLogService.logAdminAction({
      req, actionType: acao, ...ator(admin), targetBusinessId: tenantId,
      resourceType: 'cortesia', resourceId: tenantId, details: { ...detalhes, ...extra },
    });
    logger.info({ tenantId, acao }, 'Admin: cortesia');
    return resultado;
  } catch (error) {
    await auditLogService.safeLogFailure({
      req, actionType: acao, ...ator(admin), targetBusinessId: tenantId,
      resourceType: 'cortesia', resourceId: tenantId, details: detalhes, errorMessage: (error as Error).message,
    });
    throw error;
  }
}

export const cortesiasService = {
  async conceder(
    tenantId: string,
    entrada: { plano: string; prazoMeses: PrazoCortesia; reason: string },
    admin: AuthUser | null,
    req: Request | null,
    /** Embaixador que voltou a ter os indicados ativos: já nasce conquistada e sem prazo garantido. */
    { automatica = false }: { automatica?: boolean } = {},
  ): Promise<CortesiaDetalhe> {
    return comAuditoria(automatica ? 'GRATUIDADE_REATIVADA' : 'CORTESIA_CONCEDIDA', tenantId, admin, req, { plano: entrada.plano, prazoMeses: entrada.prazoMeses, reason: entrada.reason }, async () => {
      const linha = await exigirDesbloqueado(tenantId, 'conceder');
      if (await cortesiasRepository.ativaDoNegocio(tenantId)) {
        throw new AppError('Este negócio já está em cortesia. Use Renovar ou Encerrar.', 409, 'CORTESIA_ATIVA');
      }

      const { ctx, status, pagoAte } = await cobrancaDoNegocio(tenantId);
      const inicio = inicioDaCortesia(new Date(), pagoAte);
      const fim = fimDaCortesia(inicio, entrada.prazoMeses);

      const { cobrancasCanceladas, ...flags } = await ajustarAsaas(tenantId, fim, ctx, false);
      const nova: NovaCortesia = {
        businessId: tenantId,
        embaixadorId: await cortesiasRepository.embaixadorAprovado(tenantId),
        plano: entrada.plano,
        inicio,
        fim,
        motivo: entrada.reason,
        planoAnterior: String(ctx?.plan ?? linha.plano),
        statusAssinaturaAnterior: statusAnterior(status, flags.cobrancaAdiada),
        ...flags,
        concedidaPor: admin?.userId ?? null,
        garantidaAte: automatica ? null : fim,
        conquistadaEm: automatica ? new Date() : null,
        conquistaAvisadaEm: null,
      };
      const c = await cortesiasRepository.conceder(nova);
      return { resultado: paraDetalhe(c), extra: { inicio: iso(inicio), fim: iso(fim), ...flags, cobrancasCanceladas } };
    });
  },

  async renovar(
    tenantId: string,
    entrada: { prazoMeses: PrazoCortesia; reason: string },
    admin: AuthUser | null,
    req: Request | null,
  ): Promise<CortesiaDetalhe> {
    return comAuditoria('CORTESIA_RENOVADA', tenantId, admin, req, { prazoMeses: entrada.prazoMeses, reason: entrada.reason }, async () => {
      const atual = await cortesiasRepository.ativaDoNegocio(tenantId);
      if (!atual) throw semCortesia();

      await exigirDesbloqueado(tenantId, 'renovar');

      // O novo período emenda no atual (sem prazo, conta a partir de hoje), sem perder um mês já pago depois dele.
      const { ctx, status, pagoAte } = await cobrancaDoNegocio(tenantId);
      const inicio = inicioDaCortesia(atual.fim ? new Date(atual.fim) : new Date(), pagoAte);
      const fim = fimDaCortesia(inicio, entrada.prazoMeses);
      const { cobrancasCanceladas, ...flags } = await ajustarAsaas(tenantId, fim, ctx, atual.assinatura_cancelada);

      const nova: NovaCortesia = {
        businessId: tenantId,
        embaixadorId: atual.embaixador_id,
        plano: atual.plano,
        inicio,
        fim,
        motivo: entrada.reason,
        planoAnterior: atual.plano_anterior,
        statusAssinaturaAnterior: statusAnterior(status, flags.cobrancaAdiada),
        ...flags,
        concedidaPor: admin?.userId ?? null,
        garantidaAte: fim,
        conquistadaEm: atual.conquistada_em,
        conquistaAvisadaEm: atual.conquista_avisada_em,
      };
      const c = await cortesiasRepository.renovar(atual.id, nova);
      if (!c) throw semCortesia();
      return { resultado: paraDetalhe(c), extra: { anterior: atual.id, inicio: iso(inicio), fim: iso(fim), ...flags, cobrancasCanceladas } };
    });
  },

  async encerrar(tenantId: string, entrada: { reason: string }, admin: AuthUser | null, req: Request | null): Promise<void> {
    return comAuditoria('CORTESIA_ENCERRADA', tenantId, admin, req, { reason: entrada.reason }, async () => {
      const atual = await cortesiasRepository.ativaDoNegocio(tenantId);
      if (!atual) throw semCortesia();
      await exigirDesbloqueado(tenantId, 'encerrar');
      // A cobrança adiada volta para hoje, ou para o fim dos dias já pagos (eles não se perdem), antes de
      // gravar; se o Asaas recusar, a cortesia continua. Assinatura cancelada no caminho: nada a mover.
      if (atual.cobranca_adiada) {
        const { pagoAte } = await cobrancaDoNegocio(tenantId);
        await billingService.moverCobrancaRecorrente(tenantId, inicioDaCortesia(new Date(), pagoAte));
      }
      const c = await cortesiasRepository.finalizar(atual.id, 'encerrada', admin?.userId ?? null);
      if (!c) throw semCortesia();
      return { resultado: undefined, extra: { cortesiaId: atual.id } };
    });
  },

  /**
   * Rotina diária: vence as cortesias com prazo que já terminaram. A cobrança adiada já cai no fim.
   * `ignorar`: as que a gratuidade dos embaixadores não conseguiu conferir hoje.
   */
  async vencerExpiradas(agora = new Date(), ignorar: ReadonlySet<string> = new Set()): Promise<number> {
    let vencidas = 0;
    for (const c of await cortesiasRepository.expiradas(agora)) {
      if (ignorar.has(c.id)) continue;
      try {
        const fechada = await cortesiasRepository.finalizar(c.id, 'vencida', null);
        if (!fechada) continue;
        vencidas += 1;
        estadoContaService.invalidar(c.business_id);
        await auditLogService.logAdminAction({
          actionType: 'CORTESIA_VENCIDA', actorUserId: null, targetBusinessId: c.business_id,
          resourceType: 'cortesia', resourceId: c.business_id,
          details: { cortesiaId: c.id, fim: iso(c.fim), planoAnterior: c.plano_anterior },
        });
      } catch (error) {
        logger.error({ err: error, cortesiaId: c.id }, 'Cortesia: falha ao vencer');
      }
    }
    return vencidas;
  },

  async doNegocio(tenantId: string): Promise<{ atual: CortesiaDetalhe | null; historico: CortesiaDetalhe[] }> {
    const linhas = await cortesiasRepository.doNegocio(tenantId);
    const atual = linhas.find((c) => c.situacao === 'ativa');
    return { atual: atual ? paraDetalhe(atual) : null, historico: linhas.map(paraDetalhe) };
  },
};
