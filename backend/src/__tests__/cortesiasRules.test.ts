import { describe, it, expect } from 'vitest';
import {
  cortesiaVigente,
  fimDaCortesia,
  fimDoPeriodoPago,
  inicioDaCortesia,
  mensagemEmCortesia,
  statusAoVencer,
} from '../modules/cortesias/cortesias.rules.js';
import { ConcederSchema, RenovarSchema } from '../modules/cortesias/cortesias.types.js';

const d = (iso: string) => new Date(iso);

describe('inicioDaCortesia', () => {
  it('começa no fim do período já pago', () => {
    expect(inicioDaCortesia(d('2026-12-10T12:00:00Z'), d('2027-01-10T12:00:00Z'))).toEqual(d('2027-01-10T12:00:00Z'));
  });
  it('sem período pago (ou já vencido) começa agora', () => {
    expect(inicioDaCortesia(d('2026-12-10T12:00:00Z'), null)).toEqual(d('2026-12-10T12:00:00Z'));
    expect(inicioDaCortesia(d('2026-12-10T12:00:00Z'), d('2026-12-01T12:00:00Z'))).toEqual(d('2026-12-10T12:00:00Z'));
  });
});

describe('fimDaCortesia', () => {
  it('31/01 + 1 mês termina em 28/02 na mesma hora local', () => {
    expect(fimDaCortesia(d('2027-01-31T18:00:00Z'), 1)).toEqual(d('2027-02-28T18:00:00Z'));
  });
  it('12 meses cai no mesmo dia do ano seguinte', () => {
    expect(fimDaCortesia(d('2026-12-14T15:30:00Z'), 12)).toEqual(d('2027-12-14T15:30:00Z'));
  });
  it('3 meses', () => {
    expect(fimDaCortesia(d('2027-01-10T12:00:00Z'), 3)).toEqual(d('2027-04-10T12:00:00Z'));
  });
  it('usa o dia local de São Paulo (23h de 31/01 local)', () => {
    // 2027-02-01T02:00Z é 31/01 23h em SP: +1 mês → 28/02 23h SP = 2027-03-01T02:00Z
    expect(fimDaCortesia(d('2027-02-01T02:00:00Z'), 1)).toEqual(d('2027-03-01T02:00:00Z'));
  });
  it('sem prazo não tem fim', () => {
    expect(fimDaCortesia(d('2026-12-14T15:30:00Z'), null)).toBeNull();
  });
});

describe('cortesiaVigente', () => {
  const agora = d('2026-12-14T12:00:00Z');
  it('ativa com fim futuro ou sem prazo', () => {
    expect(cortesiaVigente({ situacao: 'ativa', fim: d('2026-12-20T00:00:00Z') }, agora)).toBe(true);
    expect(cortesiaVigente({ situacao: 'ativa', fim: null }, agora)).toBe(true);
  });
  it('vencida, encerrada ou com fim passado não vale', () => {
    expect(cortesiaVigente({ situacao: 'ativa', fim: d('2026-12-01T00:00:00Z') }, agora)).toBe(false);
    expect(cortesiaVigente({ situacao: 'encerrada', fim: null }, agora)).toBe(false);
    expect(cortesiaVigente(null, agora)).toBe(false);
  });
});

describe('statusAoVencer', () => {
  it('cobrança adiada volta ao status anterior', () => {
    expect(statusAoVencer({ cobrancaAdiada: true, statusAssinaturaAnterior: 'trialing' })).toBe('trialing');
    expect(statusAoVencer({ cobrancaAdiada: true, statusAssinaturaAnterior: 'active' })).toBe('active');
    expect(statusAoVencer({ cobrancaAdiada: true, statusAssinaturaAnterior: 'pending' })).toBe('active');
  });
  it('assinatura cancelada durante a cortesia pede assinatura, não libera de graça', () => {
    expect(statusAoVencer({ cobrancaAdiada: true, statusAssinaturaAnterior: 'active', assinaturaCancelada: true })).toBe('incomplete');
  });
  it('sem cobrança adiada pede assinatura', () => {
    expect(statusAoVencer({ cobrancaAdiada: false, statusAssinaturaAnterior: 'active' })).toBe('incomplete');
  });
});

describe('fimDoPeriodoPago', () => {
  it('só conta para assinatura que vale', () => {
    const fim = d('2027-01-10T12:00:00Z');
    expect(fimDoPeriodoPago({ status: 'active', fimDoPeriodo: fim })).toEqual(fim);
    expect(fimDoPeriodoPago({ status: 'pending', fimDoPeriodo: fim })).toEqual(fim);
    expect(fimDoPeriodoPago({ status: 'canceled', fimDoPeriodo: fim })).toBeNull();
    expect(fimDoPeriodoPago({ status: 'unpaid', fimDoPeriodo: fim })).toBeNull();
  });
});

describe('mensagemEmCortesia', () => {
  it('com data e sem prazo', () => {
    expect(mensagemEmCortesia(d('2027-04-10T12:00:00Z'))).toBe('Você está em cortesia até 10/04/2027.');
    expect(mensagemEmCortesia(null)).toBe('Você está em cortesia sem prazo.');
  });
});

describe('schemas', () => {
  const base = { confirmation: 'CONFIRM', reason: 'Embaixadora aprovada', plano: 'profissional', prazoMeses: 3 };
  it('aceita prazos 1, 3, 6, 12 e sem prazo', () => {
    for (const prazoMeses of [1, 3, 6, 12, null]) expect(ConcederSchema.safeParse({ ...base, prazoMeses }).success).toBe(true);
  });
  it('recusa prazo 2, motivo curto e plano desconhecido', () => {
    expect(ConcederSchema.safeParse({ ...base, prazoMeses: 2 }).success).toBe(false);
    expect(ConcederSchema.safeParse({ ...base, reason: 'curt' }).success).toBe(false);
    expect(ConcederSchema.safeParse({ ...base, plano: 'gold' }).success).toBe(false);
  });
  it('renovar não pede plano', () => {
    expect(RenovarSchema.safeParse({ confirmation: 'CONFIRM', reason: 'Trouxe 3 pagantes', prazoMeses: 6 }).success).toBe(true);
  });
});
