import { PLAN_ORDER } from '../../config/planCatalog.js';
import { DIAS_TOLERANCIA, INDICADOS_ATIVOS } from '../embaixadores/embaixadores.constantes.js';
import { fimDaCortesia } from './cortesias.rules.js';

// Embaixador com 3 indicados ativos não paga. O fim da cortesia avança sozinho e fica sempre a pelo menos
// 30 dias: se a rotina ou o Asaas falhar por uns dias, ninguém perde a gratuidade.

const MS_DIA = 86_400_000;
/** São Paulo não tem horário de verão desde 2019 (mesma premissa de cortesias.rules.ts). */
const OFFSET_SP_MS = 3 * 3_600_000;

export interface CortesiaAuto {
  fim: Date;
  /** Prazo concedido pelo admin: a tolerância nunca termina antes dele. */
  garantidaAte: Date | null;
  conquistadaEm: Date | null;
  toleranciaDesde: Date | null;
}

export type Decisao =
  | { tipo: 'nada' }
  | { tipo: 'manter'; fim: Date; conquistouAgora: boolean }
  | { tipo: 'tolerar'; fim: Date };

/** Último instante do dia, em São Paulo: o dia limite vale inteiro. */
function fimDoDia(d: Date): Date {
  const local = d.getTime() - OFFSET_SP_MS;
  return new Date(Math.floor(local / MS_DIA) * MS_DIA + MS_DIA - 1 + OFFSET_SP_MS);
}

export function decidirGratuidade(c: CortesiaAuto, ativos: number, agora: Date): Decisao {
  const limite = agora.getTime() + DIAS_TOLERANCIA * MS_DIA;
  if (ativos >= INDICADOS_ATIVOS) {
    let fim = c.fim;
    while (fim.getTime() < limite) fim = fimDaCortesia(fim, 1) as Date;
    const conquistouAgora = !c.conquistadaEm;
    if (!conquistouAgora && !c.toleranciaDesde && fim.getTime() === c.fim.getTime()) return { tipo: 'nada' };
    return { tipo: 'manter', fim, conquistouAgora };
  }
  if (!c.conquistadaEm || c.toleranciaDesde) return { tipo: 'nada' };
  const fim = fimDoDia(new Date(limite));
  return { tipo: 'tolerar', fim: c.garantidaAte && c.garantidaAte > fim ? c.garantidaAte : fim };
}

export interface SemCortesia {
  ativos: number;
  ultimaSituacao: string | null;
  planoCortesia: string | null;
  planoAtual: string;
  assinaturaValendo: boolean;
  negocioAtivo: boolean;
}

/** Embaixador sem cortesia hoje: 'sim' reativa sozinho; 'admin' tem os 3 ativos, mas a decisão é da equipe. */
export function podeReativar(e: SemCortesia): 'sim' | 'admin' | 'nao' {
  if (e.ativos < INDICADOS_ATIVOS || !e.negocioAtivo) return 'nao';
  if (e.ultimaSituacao !== 'vencida' || !e.planoCortesia) return 'admin';
  const ordem = (p: string) => (PLAN_ORDER as readonly string[]).indexOf(p);
  return e.assinaturaValendo && ordem(e.planoAtual) > ordem(e.planoCortesia) ? 'admin' : 'sim';
}

/** O que o embaixador e o admin veem. `automatica` não tem data: a que avança sozinha é interna. */
export type SituacaoGratuidade = 'inicial' | 'automatica' | 'repor' | 'sem_prazo' | 'pausada' | 'terminou' | 'encerrada';
export interface Gratuidade {
  situacao: SituacaoGratuidade;
  fim: string | null;
}

export function gratuidadeDe(
  c: { situacao: string; fim: Date | null; encerradaEm: Date | null; conquistadaEm: Date | null; toleranciaDesde: Date | null } | null,
  aprovado: boolean,
): Gratuidade | null {
  if (!c) return null;
  const fim = c.fim ? c.fim.toISOString() : null;
  if (c.situacao !== 'ativa') {
    const quando = c.encerradaEm ? c.encerradaEm.toISOString() : fim;
    return { situacao: c.situacao === 'encerrada' || !aprovado ? 'encerrada' : 'terminou', fim: quando };
  }
  if (!fim) return { situacao: 'sem_prazo', fim: null };
  if (!aprovado) return { situacao: 'pausada', fim };
  if (c.toleranciaDesde) return { situacao: 'repor', fim };
  return c.conquistadaEm ? { situacao: 'automatica', fim: null } : { situacao: 'inicial', fim };
}
