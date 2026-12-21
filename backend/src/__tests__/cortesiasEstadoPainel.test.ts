import { vi, describe, it, expect } from 'vitest';

vi.mock('../repositories/subscriptionRepository.js', () => ({
  subscriptionRepository: { getBusinessBillingContext: vi.fn() },
}));

import { calcularEstadoConta } from '../modules/conta/estadoConta.rules.js';
import { estadoDoContexto } from '../modules/conta/estadoConta.service.js';
import { resumoMrr, statusAdmin, type LinhaNegocio } from '../modules/admin/painel.rules.js';
import { adminTenantFiltrosSchema } from '../validators/schemas/adminSchemas.js';
import type { BusinessBillingContext } from '../types/domain.js';

const DIA = 86_400_000;
const agora = new Date('2026-12-14T12:00:00Z');

describe('estado da conta em cortesia', () => {
  it('cortesia vigente libera mesmo com cobrança vencida', () => {
    const base = { status: 'unpaid', inadimplenteDesde: new Date(agora.getTime() - 30 * DIA), jaPagou: true, fimDoPeriodo: null, agora };
    expect(calcularEstadoConta(base).tipo).toBe('bloqueada');
    expect(calcularEstadoConta({ ...base, emCortesia: true }).tipo).toBe('ativa');
  });

  it('o contexto com cortesia ativa informa os dias restantes', () => {
    const ctx = {
      subscription_status: 'active', ja_pagou: false, payment_method: null, provider_subscription_id: null,
      cortesia_situacao: 'ativa', cortesia_fim: new Date(agora.getTime() + 5 * DIA),
    } as unknown as BusinessBillingContext;
    expect(estadoDoContexto(ctx, agora)).toEqual({
      tipo: 'ativa',
      cortesia: { fim: new Date(agora.getTime() + 5 * DIA), diasRestantes: 5, cobrancaVolta: false, gratuidade: null },
    });
  });

  it('cortesia sem prazo não tem dias restantes', () => {
    const ctx = {
      subscription_status: 'incomplete', ja_pagou: false, cortesia_situacao: 'ativa', cortesia_fim: null,
    } as unknown as BusinessBillingContext;
    expect(estadoDoContexto(ctx, agora)).toEqual({ tipo: 'ativa', cortesia: { fim: null, diasRestantes: null, cobrancaVolta: false, gratuidade: null } });
    const comCartao = { ...ctx, payment_method: 'card', provider_subscription_id: 'sub_1' };
    expect(estadoDoContexto(comCartao as never, agora)).toMatchObject({ cortesia: { cobrancaVolta: true } });
    expect(estadoDoContexto({ ...comCartao, subscription_cancel_at_period_end: true } as never, agora)).toMatchObject({ cortesia: { cobrancaVolta: false } });
  });

  it('gratuidade automática não mostra a data interna; na tolerância, mostra', () => {
    const ctx = { subscription_status: 'active', cortesia_situacao: 'ativa', cortesia_fim: new Date(agora.getTime() + 40 * DIA) };
    expect(estadoDoContexto({ ...ctx, cortesia_gratuidade: 'automatica' } as never, agora))
      .toMatchObject({ cortesia: { fim: null, diasRestantes: null, gratuidade: 'automatica' } });
    expect(estadoDoContexto({ ...ctx, cortesia_gratuidade: 'repor' } as never, agora))
      .toMatchObject({ cortesia: { diasRestantes: 40, gratuidade: 'repor' } });
  });

  it('cortesia com fim passado não libera', () => {
    const ctx = {
      subscription_status: 'incomplete', ja_pagou: false, cortesia_situacao: 'ativa', cortesia_fim: new Date(agora.getTime() - DIA),
    } as unknown as BusinessBillingContext;
    expect(estadoDoContexto(ctx, agora).tipo).toBe('bloqueada');
  });
});

function linha(parcial: Partial<LinhaNegocio> = {}): LinhaNegocio {
  return {
    id: 'n1', nome: 'Negócio', dono: 'Dona', email: 'a@b.com', whatsapp: '11999999999',
    cpfCnpj: null, endereco: null, segmento: 'barbearia', plano: 'profissional', statusAssinatura: 'active', ativo: true,
    inadimplenteDesde: null, jaPagou: true, fimDoPeriodo: null, criadoEm: new Date('2026-01-01'), canceladoEm: null,
    onboardingConcluido: true, temInstanciaWhatsapp: false, whatsappConectadoEm: null, ultimoEnvioEm: null,
    agendamentos30d: 0, ultimoAgendamentoEm: null, primeiroPagamentoEm: null, pagouMesAnterior: false,
    valorPago: 99, emCortesia: false, ...parcial,
  };
}

describe('painel do admin em cortesia', () => {
  it('status cortesia, mas o bloqueio do admin vence', () => {
    expect(statusAdmin(linha({ emCortesia: true }), agora)).toBe('cortesia');
    expect(statusAdmin(linha({ emCortesia: true, statusAssinatura: 'unpaid' }), agora)).toBe('cortesia');
    expect(statusAdmin(linha({ emCortesia: true, ativo: false }), agora)).toBe('bloqueado_admin');
  });

  it('cortesia não entra no MRR mesmo com pagamento anterior', () => {
    expect(resumoMrr([linha({ emCortesia: true, valorPago: 99 })], agora).mrr).toBe(0);
    expect(resumoMrr([linha({ valorPago: 99 })], agora).mrr).toBe(99);
  });

  it('o filtro aceita cortesia', () => {
    expect(adminTenantFiltrosSchema.safeParse({ status: 'cortesia' }).success).toBe(true);
  });
});
