import { describe, it, expect } from 'vitest';
import { decidirGratuidade, gratuidadeDe, podeReativar, type CortesiaAuto } from '../modules/cortesias/gratuidade.rules.js';

const DIA = 86_400_000;
const AGORA = new Date('2027-07-10T06:10:00Z'); // 03:10 em São Paulo
const em = (dias: number) => new Date(AGORA.getTime() + dias * DIA);
const c = (p: Partial<CortesiaAuto> = {}): CortesiaAuto =>
  ({ fim: em(45), garantidaAte: null, conquistadaEm: em(-60), toleranciaDesde: null, ...p });

describe('decidirGratuidade', () => {
  it('3 ativos pela primeira vez: conquista, sem mexer num fim distante', () => {
    expect(decidirGratuidade(c({ conquistadaEm: null, fim: em(80) }), 3, AGORA)).toEqual({ tipo: 'manter', fim: em(80), conquistouAgora: true });
  });
  it('em dia e com fim distante, nada muda (5 ativos também)', () => {
    expect(decidirGratuidade(c({ fim: em(31) }), 3, AGORA)).toEqual({ tipo: 'nada' });
    expect(decidirGratuidade(c(), 5, AGORA)).toEqual({ tipo: 'nada' });
  });
  it('fim a menos de 30 dias avança um mês', () => {
    const d = decidirGratuidade(c({ fim: new Date('2027-08-08T06:10:00Z') }), 3, AGORA);
    expect(d).toEqual({ tipo: 'manter', fim: new Date('2027-09-08T06:10:00Z'), conquistouAgora: false });
  });
  it('fim que já passou, com 3 ativos, avança até sobrar pelo menos 30 dias', () => {
    const d = decidirGratuidade(c({ fim: em(-1), toleranciaDesde: em(-31) }), 3, AGORA);
    expect(d.tipo).toBe('manter');
    expect((d as { fim: Date }).fim.getTime()).toBeGreaterThanOrEqual(em(30).getTime());
  });
  it('queda em 10/07: grátis até o fim do dia 09/08 em São Paulo', () => {
    expect(decidirGratuidade(c(), 2, AGORA)).toEqual({ tipo: 'tolerar', fim: new Date('2027-08-10T02:59:59.999Z') });
  });
  it('a tolerância não corta o prazo que o admin concedeu', () => {
    expect(decidirGratuidade(c({ fim: em(200), garantidaAte: em(200) }), 0, AGORA)).toEqual({ tipo: 'tolerar', fim: em(200) });
  });
  it('tolerância já aberta não recomeça', () => {
    expect(decidirGratuidade(c({ toleranciaDesde: em(-5), fim: em(25) }), 2, AGORA)).toEqual({ tipo: 'nada' });
  });
  it('repôs dentro do prazo: mantém, sem nova conquista', () => {
    expect(decidirGratuidade(c({ toleranciaDesde: em(-5), fim: em(25) }), 3, AGORA)).toMatchObject({ tipo: 'manter', conquistouAgora: false });
  });
  it('quem nunca chegou a 3 não tem tolerância', () => {
    expect(decidirGratuidade(c({ conquistadaEm: null, fim: em(2) }), 2, AGORA)).toEqual({ tipo: 'nada' });
  });
});

describe('podeReativar', () => {
  const e = (p = {}) => ({
    ativos: 3, ultimaSituacao: 'vencida', planoCortesia: 'basico', planoAtual: 'basico',
    assinaturaValendo: true, negocioAtivo: true, ...p,
  });
  it('venceu e voltou a ter 3', () => expect(podeReativar(e())).toBe('sim'));
  it('encerrada pelo admin ou nunca concedida: o admin decide', () => {
    expect(podeReativar(e({ ultimaSituacao: 'encerrada' }))).toBe('admin');
    expect(podeReativar(e({ ultimaSituacao: null, planoCortesia: null }))).toBe('admin');
  });
  it('assina um plano maior: o admin decide; plano maior sem assinatura valendo não impede', () => {
    expect(podeReativar(e({ planoAtual: 'profissional' }))).toBe('admin');
    expect(podeReativar(e({ planoAtual: 'profissional', assinaturaValendo: false }))).toBe('sim');
  });
  it('menos de 3 ou bloqueado: não', () => {
    expect(podeReativar(e({ ativos: 2 }))).toBe('nao');
    expect(podeReativar(e({ negocioAtivo: false }))).toBe('nao');
  });
});

describe('gratuidadeDe', () => {
  const l = (p = {}) => ({ situacao: 'ativa', fim: em(10), encerradaEm: null, conquistadaEm: null, toleranciaDesde: null, ...p });
  const fim = em(10).toISOString();
  it.each([
    ['inicial', l(), true, fim],
    ['automatica', l({ conquistadaEm: em(-5) }), true, null],
    ['repor', l({ conquistadaEm: em(-5), toleranciaDesde: em(-1) }), true, fim],
    ['sem_prazo', l({ fim: null }), true, null],
    ['pausada', l({ conquistadaEm: em(-5) }), false, fim],
    ['terminou', l({ situacao: 'vencida', encerradaEm: em(-2) }), true, em(-2).toISOString()],
    ['encerrada', l({ situacao: 'encerrada', encerradaEm: em(-2) }), true, em(-2).toISOString()],
  ])('%s', (situacao, c, aprovado, data) => expect(gratuidadeDe(c, aprovado)).toEqual({ situacao, fim: data }));
  it('sem cortesia', () => expect(gratuidadeDe(null, true)).toBeNull());
});
