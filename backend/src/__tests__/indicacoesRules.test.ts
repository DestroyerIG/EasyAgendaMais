import { describe, it, expect } from 'vitest';
import {
  DESCONTO_INDICACAO_PERCENTUAL,
  indicadoAtivo,
  motivoAutoindicacao,
  planoTemDesconto,
  primeiroNome,
  valorDoDesconto,
  type ContaIndicada,
} from '../modules/indicacoes/indicacoes.rules.js';

const contato = (c: Partial<{ email: string; whatsapp: string; cpfCnpj: string }>) =>
  ({ email: null, whatsapp: null, cpfCnpj: null, ...c });

describe('autoindicação', () => {
  it.each(['5511988887777', '(11) 98888-7777', '1188887777'])('mesmo WhatsApp escrito como %s', (whatsapp) => {
    expect(motivoAutoindicacao(contato({ whatsapp }), [contato({ whatsapp: '11988887777' })])).toBe('whatsapp');
  });
  it('outro DDD com o mesmo número não coincide', () => {
    expect(motivoAutoindicacao(contato({ whatsapp: '21988887777' }), [contato({ whatsapp: '11988887777' })])).toBeNull();
  });
  it('e-mail sem diferenciar maiúsculas', () => {
    expect(motivoAutoindicacao(contato({ email: ' Ana@X.com' }), [contato({ email: 'ana@x.com' })])).toBe('email');
  });
  it('CPF com e sem máscara, em qualquer um dos contatos do embaixador', () => {
    expect(
      motivoAutoindicacao(contato({ cpfCnpj: '529.982.247-25' }), [contato({ email: 'a@x.com' }), contato({ cpfCnpj: '52998224725' })]),
    ).toBe('cpf_cnpj');
  });
  it('campos vazios nunca coincidem', () => {
    expect(motivoAutoindicacao(contato({ email: '', whatsapp: '' }), [contato({ email: '', whatsapp: '' }), contato({})])).toBeNull();
  });
});

describe('desconto', () => {
  it('30% do Básico e do Profissional', () => {
    expect(DESCONTO_INDICACAO_PERCENTUAL).toBe(30);
    expect(valorDoDesconto(49.9, 30)).toBe(14.97);
    expect(valorDoDesconto(99.9, 30)).toBe(29.97);
  });
  it('a cobrança nunca fica abaixo de R$ 5', () => {
    expect(valorDoDesconto(6, 30)).toBe(1);
    expect(valorDoDesconto(4, 30)).toBe(0);
  });
  it('Salão (valor combinado) fica fora', () => {
    expect(['basico', 'profissional', 'premium'].map(planoTemDesconto)).toEqual([true, true, false]);
  });
  it('primeiro nome', () => expect(primeiroNome('  Ana  Souza ')).toBe('Ana'));
});

describe('indicado ativo', () => {
  const AGORA = new Date('2027-01-10T12:00:00Z');
  const conta = (p: Partial<ContaIndicada> = {}): ContaIndicada => ({
    situacao: 'valida', primeiroPagamentoEm: new Date('2026-12-20T00:00:00Z'), negocioAtivo: true, emCortesia: false,
    status: 'active', inadimplenteDesde: null, fimDoPeriodo: new Date('2027-01-20T00:00:00Z'), ...p,
  });
  it.each<[string, Partial<ContaIndicada>]>([
    ['em dia (e quem cancelou com mês pago, que segue active)', {}],
    ['no 6º mês de um plano anual', { primeiroPagamentoEm: new Date('2026-07-10T00:00:00Z'), fimDoPeriodo: new Date('2027-07-10T00:00:00Z') }],
    ['pagou durante o teste', { status: 'trialing' }],
    ['próxima cobrança gerada, com o mês pago valendo', { status: 'pending', inadimplenteDesde: new Date('2027-01-09T00:00:00Z') }],
  ])('conta: %s', (_n, p) => expect(indicadoAtivo(conta(p), AGORA)).toBe(true));
  it.each<[string, Partial<ContaIndicada>]>([
    ['teste sem pagar', { status: 'trialing', primeiroPagamentoEm: null }],
    ['anual estornado, de volta ao teste', { status: 'trialing', primeiroPagamentoEm: null, fimDoPeriodo: new Date('2027-01-15T00:00:00Z') }],
    ['única mensalidade estornada', { primeiroPagamentoEm: null }],
    ['atraso, mesmo na carência', { status: 'past_due', inadimplenteDesde: new Date('2027-01-09T00:00:00Z') }],
    ['Pix vencido', { status: 'unpaid', inadimplenteDesde: new Date('2027-01-01T00:00:00Z') }],
    ['cancelada', { status: 'canceled' }],
    ['bloqueada pelo admin', { negocioAtivo: false }],
    ['em cortesia', { emCortesia: true }],
    ['autoindicação', { situacao: 'autoindicacao' }],
  ])('não conta: %s', (_n, p) => expect(indicadoAtivo(conta(p), AGORA)).toBe(false));
});
