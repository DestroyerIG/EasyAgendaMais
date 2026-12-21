import { afterEach, describe, it, expect, vi } from 'vitest';
import { PLAN_CATALOG } from '../config/planCatalog.js';
import { planoAnualAtivo } from '../config/planoAnual.js';
import { valorAnual, valorAnualOuErro } from '../config/valorPlano.js';
import {
  anualVigente,
  diferencaUpgrade,
  parcelasMax,
  periodoComprado,
  podeReembolsar,
  receitaMensal,
  somarUmAno,
  totalComDesconto,
} from '../modules/anual/anual.rules.js';

const DIA = 86_400_000;
const agora = new Date('2027-03-10T15:00:00.000Z');
const dias = (n: number) => new Date(agora.getTime() + n * DIA);

afterEach(() => vi.unstubAllEnvs());

describe('preço anual', () => {
  it('Solo e Equipe têm preço fechado; o Salão é sob consulta', () => {
    expect(PLAN_CATALOG.basico.precoAnual).toBe(478.8);
    expect(PLAN_CATALOG.profissional.precoAnual).toBe(958.8);
    expect(PLAN_CATALOG.premium.precoAnual).toBeNull();
  });

  it('o Salão usa só o valor anual combinado, nunca o mensal', () => {
    expect(valorAnual({ metadata: { valorAnualCombinado: 1999 } }, 'premium')).toBe(1999);
    expect(valorAnual({ plan: 'premium', metadata: { valorMensalCombinado: 250 } }, 'premium')).toBeNull();
    expect(valorAnual({ metadata: { valorAnualCombinado: 1 } }, 'basico')).toBe(478.8);
    expect(() => valorAnualOuErro({ metadata: null }, 'premium')).toThrow(/sob consulta/);
  });

  it('a chave só liga com o valor true', () => {
    vi.stubEnv('PLANO_ANUAL_ATIVO', '');
    expect(planoAnualAtivo()).toBe(false);
    vi.stubEnv('PLANO_ANUAL_ATIVO', '1');
    expect(planoAnualAtivo()).toBe(false);
    vi.stubEnv('PLANO_ANUAL_ATIVO', 'true');
    expect(planoAnualAtivo()).toBe(true);
  });
});

describe('período', () => {
  it('soma um ano e respeita o 29 de fevereiro no horário de São Paulo', () => {
    expect(somarUmAno(new Date('2027-03-10T15:00:00.000Z')).toISOString()).toBe('2028-03-10T15:00:00.000Z');
    expect(somarUmAno(new Date('2028-02-29T12:00:00Z')).toISOString()).toBe('2029-02-28T12:00:00.000Z');
    // 29/02 às 22h em São Paulo já é 01/03 em UTC.
    expect(somarUmAno(new Date('2028-03-01T01:00:00Z')).toISOString()).toBe('2029-03-01T01:00:00.000Z');
  });

  it('começa no fim do que a cliente já tem, ou agora', () => {
    expect(periodoComprado(dias(10), agora)).toEqual({ inicio: dias(10), fim: somarUmAno(dias(10)) });
    expect(periodoComprado(dias(-1), agora).inicio).toEqual(agora);
    expect(periodoComprado(null, agora).inicio).toEqual(agora);
  });

  it('anual vigente exige o ciclo e o prazo', () => {
    expect(anualVigente({ ciclo: 'anual', current_period_end: dias(1) }, agora)).toBe(true);
    expect(anualVigente({ ciclo: 'anual', current_period_end: dias(1).toISOString() }, agora)).toBe(true);
    expect(anualVigente({ ciclo: 'anual', current_period_end: dias(-1) }, agora)).toBe(false);
    expect(anualVigente({ ciclo: 'mensal', current_period_end: dias(1) }, agora)).toBe(false);
    expect(anualVigente({ ciclo: 'anual', current_period_end: null }, agora)).toBe(false);
  });

  it('reembolsa até 7 dias depois do pagamento', () => {
    expect(podeReembolsar(dias(-7), agora)).toBe(true);
    expect(podeReembolsar(new Date(dias(-7).getTime() - 1), agora)).toBe(false);
  });
});

describe('valores', () => {
  it('desconta uma vez só e nunca cobra menos de R$ 5', () => {
    expect(totalComDesconto(958.8, 29.97)).toBe(928.83);
    expect(totalComDesconto(958.8, 0)).toBe(958.8);
    expect(totalComDesconto(20, 30)).toBe(5);
  });

  it('até 12 parcelas, com no mínimo R$ 5 cada', () => {
    expect(parcelasMax(958.8)).toBe(12);
    expect(parcelasMax(20)).toBe(4);
    expect(parcelasMax(5)).toBe(1);
  });

  it('a diferença do upgrade é proporcional aos dias que faltam', () => {
    expect(diferencaUpgrade({ atual: 478.8, novo: 958.8, fim: dias(182), agora })).toEqual({ valor: 239.34, dias: 182 });
    expect(diferencaUpgrade({ atual: 478.8, novo: 958.8, fim: dias(3), agora })).toEqual({ valor: 0, dias: 3 });
    expect(diferencaUpgrade({ atual: 958.8, novo: 478.8, fim: dias(182), agora }).valor).toBe(0);
  });

  // Renovação antecipada: o prazo pode passar de um ano, e a diferença vale para todos os dias.
  it('cobra também os dias já renovados', () => {
    expect(diferencaUpgrade({ atual: 478.8, novo: 958.8, fim: dias(385), agora })).toEqual({ valor: 506.3, dias: 385 });
  });

  it('a receita mensal é o total dividido pelos meses, só durante o contrato', () => {
    const inicio = dias(-30);
    const fim = somarUmAno(inicio);
    const compra = { finalidade: 'compra' as const, valorTotal: 958.8, inicio, fim };
    expect(receitaMensal(compra, agora)).toBe(79.9);
    expect(receitaMensal(compra, dias(-31))).toBe(0);
    expect(receitaMensal(compra, fim)).toBe(0);
    // Upgrade de 182 dias: R$ 239,34 equivale a R$ 40 por mês, a diferença entre os planos.
    expect(receitaMensal({ finalidade: 'upgrade', valorTotal: 239.34, inicio: agora, fim: dias(182) }, dias(1))).toBe(40);
  });
});
