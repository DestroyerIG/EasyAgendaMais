import { subscriptionRepository } from '../../repositories/subscriptionRepository.js';
import { normalizeInternalSubscriptionStatus } from '../../services/billing/statusMapper.js';
import type { BusinessBillingContext } from '../../types/domain.js';
import { calcularEstadoConta, type EstadoConta } from './estadoConta.rules.js';
import { cortesiaVigente } from '../cortesias/cortesias.rules.js';
import type { SituacaoCortesia } from '../cortesias/cortesias.types.js';

const MS_DIA = 86_400_000;

const CACHE_MS = 60_000;

const paraData = (valor: unknown): Date | null => {
  if (valor === null || valor === undefined || valor === '') return null;
  const data = new Date(valor as string | number | Date);
  return Number.isNaN(data.getTime()) ? null : data;
};

export function estadoDoContexto(ctx: BusinessBillingContext | null, agora: Date = new Date()): EstadoConta {
  if (!ctx) return { tipo: 'bloqueada', motivo: 'teste' };

  const cartaoCadastrado = ctx.payment_method === 'card' && !!ctx.provider_subscription_id && !ctx.subscription_cancel_at_period_end;
  const cortesiaFim = paraData(ctx.cortesia_fim);
  const emCortesia = cortesiaVigente(
    ctx.cortesia_situacao ? { situacao: ctx.cortesia_situacao as SituacaoCortesia, fim: cortesiaFim } : null,
    agora,
  );
  if (emCortesia) {
    const gratuidade = ctx.cortesia_gratuidade ?? null;
    // Automática: a data avança sozinha e é interna.
    if (gratuidade === 'automatica') {
      return { tipo: 'ativa', cortesia: { fim: null, diasRestantes: null, cobrancaVolta: cartaoCadastrado, gratuidade } };
    }
    const diasRestantes = cortesiaFim ? Math.ceil((cortesiaFim.getTime() - agora.getTime()) / MS_DIA) : null;
    return { tipo: 'ativa', cortesia: { fim: cortesiaFim, diasRestantes, cobrancaVolta: cartaoCadastrado, gratuidade } };
  }

  return calcularEstadoConta({
    status: normalizeInternalSubscriptionStatus(ctx.subscription_status),
    inadimplenteDesde: paraData(ctx.inadimplente_desde),
    jaPagou: ctx.ja_pagou === true,
    cartaoCadastrado,
    fimDoPeriodo: paraData(ctx.current_period_end ?? ctx.subscription_current_period_end),
    agora,
  });
}

const cache = new Map<string, { em: number; estado: EstadoConta }>();

export const estadoContaService = {
  async doNegocio(businessId: string, agora: Date = new Date()): Promise<EstadoConta> {
    const hit = cache.get(businessId);
    if (hit && agora.getTime() - hit.em < CACHE_MS) return hit.estado;

    const ctx = (await subscriptionRepository.getBusinessBillingContext(businessId)) as BusinessBillingContext | null;
    const estado = estadoDoContexto(ctx, agora);
    cache.set(businessId, { em: agora.getTime(), estado });
    return estado;
  },

  /** Descarta o estado em cache de um negócio (webhook de pagamento: tudo volta na hora). */
  invalidar(businessId: string): void {
    cache.delete(businessId);
  },

  limparCache(): void {
    cache.clear();
  },
};
