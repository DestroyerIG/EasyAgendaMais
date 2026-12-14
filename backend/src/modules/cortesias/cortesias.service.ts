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
import { fimDaCortesia, fimDoPeriodoPago, inicioDaCortesia } from './cortesias.rules.js';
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
    cobrancaAdiada: c.cobranca_adiada,
    assinaturaCancelada: c.assinatura_cancelada,
  };
}

const semCortesia = () => new AppError('Este negócio não está em cortesia.', 409, 'SEM_CORTESIA');

/** Assinatura recorrente no Asaas que ainda vai cobrar (o que a cortesia precisa adiar ou cancelar). */
function assinaturaCobrando(ctx: BusinessBillingContext | null): string | null {
  if (!ctx?.provider_subscription_id || ctx.provider !== 'asaas' || ctx.subscription_cancel_at_period_end) return null;
  if (normalizeInternalSubscriptionStatus(ctx.subscription_status) === 'canceled') return null;
  return String(ctx.provider_subscription_id);
}

/**
 * Asaas antes do banco: com prazo, a cobrança vai para o fim da cortesia; sem prazo, a assinatura é
 * cancelada. Se o Asaas recusar, a exceção sobe e nada é gravado.
 */
async function ajustarAsaas(
  businessId: string,
  fim: Date | null,
  ctx: BusinessBillingContext | null,
  jaCancelada: boolean,
): Promise<{ cobrancaAdiada: boolean; assinaturaCancelada: boolean }> {
  if (jaCancelada) return { cobrancaAdiada: false, assinaturaCancelada: true };
  if (fim) {
    const adiada = await billingService.moverCobrancaRecorrente(businessId, fim);
    return { cobrancaAdiada: adiada, assinaturaCancelada: false };
  }
  const assinatura = assinaturaCobrando(ctx);
  if (assinatura) {
    await asaasService.cancelSubscription(assinatura);
    return { cobrancaAdiada: false, assinaturaCancelada: true };
  }
  return { cobrancaAdiada: false, assinaturaCancelada: false };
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
  ): Promise<CortesiaDetalhe> {
    return comAuditoria('CORTESIA_CONCEDIDA', tenantId, admin, req, { plano: entrada.plano, prazoMeses: entrada.prazoMeses, reason: entrada.reason }, async () => {
      const linha = await painelRepository.linhaNegocio(tenantId);
      if (!linha) throw new NotFoundError('Negócio');
      if (!linha.ativo) throw new AppError('Desbloqueie o negócio antes de conceder a cortesia.', 409, 'NEGOCIO_BLOQUEADO');
      if (await cortesiasRepository.ativaDoNegocio(tenantId)) {
        throw new AppError('Este negócio já está em cortesia. Use Renovar ou Encerrar.', 409, 'CORTESIA_ATIVA');
      }

      const ctx = (await subscriptionRepository.getBusinessBillingContext(tenantId)) as BusinessBillingContext | null;
      const status = normalizeInternalSubscriptionStatus(ctx?.subscription_status) ?? 'incomplete';
      const fimPago = ctx?.subscription_current_period_end ?? ctx?.current_period_end ?? null;
      const inicio = inicioDaCortesia(new Date(), fimDoPeriodoPago({ status, fimDoPeriodo: fimPago ? new Date(fimPago as string) : null }));
      const fim = fimDaCortesia(inicio, entrada.prazoMeses);

      const flags = await ajustarAsaas(tenantId, fim, ctx, false);
      const nova: NovaCortesia = {
        businessId: tenantId,
        embaixadorId: await cortesiasRepository.embaixadorAprovado(tenantId),
        plano: entrada.plano,
        inicio,
        fim,
        motivo: entrada.reason,
        planoAnterior: String(ctx?.plan ?? linha.plano),
        statusAssinaturaAnterior: status,
        ...flags,
        concedidaPor: admin?.userId ?? null,
      };
      const c = await cortesiasRepository.conceder(nova);
      return { resultado: paraDetalhe(c), extra: { inicio: iso(inicio), fim: iso(fim), ...flags } };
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

      // O novo período emenda no atual; renovar uma cortesia sem prazo conta a partir de hoje.
      const inicio = atual.fim ? new Date(atual.fim) : new Date();
      const fim = fimDaCortesia(inicio, entrada.prazoMeses);
      const ctx = (await subscriptionRepository.getBusinessBillingContext(tenantId)) as BusinessBillingContext | null;
      const flags = await ajustarAsaas(tenantId, fim, ctx, atual.assinatura_cancelada);

      const nova: NovaCortesia = {
        businessId: tenantId,
        embaixadorId: atual.embaixador_id,
        plano: atual.plano,
        inicio,
        fim,
        motivo: entrada.reason,
        planoAnterior: atual.plano_anterior,
        statusAssinaturaAnterior: atual.status_assinatura_anterior,
        ...flags,
        concedidaPor: admin?.userId ?? null,
      };
      const c = await cortesiasRepository.renovar(atual.id, nova);
      if (!c) throw semCortesia();
      return { resultado: paraDetalhe(c), extra: { anterior: atual.id, inicio: iso(inicio), fim: iso(fim), ...flags } };
    });
  },

  async encerrar(tenantId: string, entrada: { reason: string }, admin: AuthUser | null, req: Request | null): Promise<void> {
    return comAuditoria('CORTESIA_ENCERRADA', tenantId, admin, req, { reason: entrada.reason }, async () => {
      const atual = await cortesiasRepository.ativaDoNegocio(tenantId);
      if (!atual) throw semCortesia();
      // A cobrança adiada volta para hoje antes de gravar; se o Asaas recusar, a cortesia continua.
      if (atual.cobranca_adiada) await billingService.moverCobrancaRecorrente(tenantId, new Date());
      const c = await cortesiasRepository.finalizar(atual.id, 'encerrada', admin?.userId ?? null);
      if (!c) throw semCortesia();
      return { resultado: undefined, extra: { cortesiaId: atual.id } };
    });
  },

  /** Rotina diária: vence as cortesias com prazo que já terminaram. A cobrança adiada já cai no fim. */
  async vencerExpiradas(agora = new Date()): Promise<number> {
    let vencidas = 0;
    for (const c of await cortesiasRepository.expiradas(agora)) {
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
