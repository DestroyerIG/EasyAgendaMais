import type { Gratuidade } from '../cortesias/gratuidade.rules.js';
import type { MotivoAutoindicacao } from './indicacoes.rules.js';

export const ORIGENS = ['link', 'codigo'] as const;
export type OrigemIndicacao = (typeof ORIGENS)[number];
export type SituacaoIndicacao = 'valida' | 'autoindicacao';

export interface NovaIndicacao {
  embaixadorId: string;
  businessId: string;
  origem: OrigemIndicacao;
  situacao: SituacaoIndicacao;
  motivo: MotivoAutoindicacao | null;
  descontoPercentual: number;
}

export interface ResumoIndicacoes {
  /** Indicações válidas: a autoindicação fica fora. */
  cadastros: number;
  pagantes: number;
  /** Indicados com a assinatura em dia hoje. */
  ativos: number;
  gratuidade: Gratuidade | null;
}

export interface Indicado {
  negocioId: string;
  negocio: string;
  criadoEm: string;
  origem: OrigemIndicacao;
  situacao: SituacaoIndicacao;
  motivo: MotivoAutoindicacao | null;
  /** Dia (AAAA-MM-DD) da primeira mensalidade paga. */
  primeiroPagamentoEm: string | null;
  /** Com a assinatura em dia hoje: conta para a gratuidade. */
  ativo: boolean;
}

export interface CodigoConferido {
  apelido: string;
  /** Só o primeiro nome: a conferência é pública. */
  nome: string;
}
