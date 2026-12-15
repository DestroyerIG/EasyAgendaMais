import { describe, it, expect } from 'vitest';
import {
  DESCONTO_INDICACAO_PERCENTUAL,
  motivoAutoindicacao,
  planoTemDesconto,
  primeiroNome,
  progressoDoPeriodo,
  valorDoDesconto,
  type CortesiaPeriodo,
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

const c = (p: Partial<CortesiaPeriodo>): CortesiaPeriodo => ({
  concedidaEm: new Date('2026-12-15T14:00:00Z'),
  inicio: new Date('2026-12-15T14:00:00Z'),
  fim: new Date('2027-03-15T14:00:00Z'),
  encerradaEm: null,
  situacao: 'ativa',
  ...p,
});
const pago = (dia: string) => new Date(`${dia}T00:00:00Z`);
const AGORA = new Date('2027-01-10T12:00:00Z');

describe('progresso do período', () => {
  it('sem cortesia não há meta', () => expect(progressoDoPeriodo([], [pago('2027-01-01')], AGORA)).toBeNull());

  it('conta o pagamento do dia da concessão (gravado à meia-noite UTC) e ignora o da véspera', () => {
    const p = progressoDoPeriodo([c({})], [pago('2026-12-14'), pago('2026-12-15'), pago('2027-01-02')], AGORA);
    expect(p).toMatchObject({ pagantes: 2, meta: 3, encerrado: false, renovadaAte: null, fim: '2027-03-15T14:00:00.000Z' });
  });

  it('com dias já pagos, conta desde a concessão e não só desde o início', () => {
    const p = progressoDoPeriodo([c({ inicio: new Date('2027-01-05T12:00:00Z') })], [pago('2026-12-20')], AGORA);
    expect(p?.pagantes).toBe(1);
  });

  it('cada pagante em um período só: 5 no primeiro não passam ao segundo, e o dia da virada é do segundo', () => {
    const virada = new Date('2027-03-15T14:00:00Z');
    const cortesias = [
      c({ situacao: 'renovada', fim: virada }),
      c({ concedidaEm: new Date('2027-03-01T12:00:00Z'), inicio: virada, fim: new Date('2027-06-15T14:00:00Z') }),
    ];
    const pagos = ['2026-12-16', '2026-12-17', '2027-01-01', '2027-02-01', '2027-03-10', '2027-03-15'].map(pago);
    expect(progressoDoPeriodo(cortesias, pagos, new Date('2027-03-10T12:00:00Z'))).toMatchObject({
      pagantes: 5, renovadaAte: '2027-06-15T14:00:00.000Z',
    });
    expect(progressoDoPeriodo(cortesias, pagos, new Date('2027-04-01T12:00:00Z'))).toMatchObject({ pagantes: 1, renovadaAte: null });
  });

  it('sem prazo: sem meta', () => {
    expect(progressoDoPeriodo([c({ fim: null })], [pago('2027-01-01')], AGORA)).toMatchObject({ meta: null, fim: null, pagantes: 1 });
  });

  it('vencida e não renovada: mostra o último período como encerrado', () => {
    const p = progressoDoPeriodo([c({ situacao: 'vencida' })], [pago('2027-01-01')], new Date('2027-05-01T12:00:00Z'));
    expect(p).toMatchObject({ encerrado: true, pagantes: 1, meta: 3 });
  });

  it('encerrada antes do prazo: conta até o encerramento', () => {
    const p = progressoDoPeriodo(
      [c({ situacao: 'encerrada', encerradaEm: new Date('2026-12-20T15:00:00Z') })],
      [pago('2026-12-19'), pago('2027-01-01')],
      AGORA,
    );
    expect(p).toMatchObject({ encerrado: true, pagantes: 1, fim: '2026-12-20T15:00:00.000Z' });
  });
});
