import type { MotivoAutoindicacao, Progresso } from './indicacoes.rules.js';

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
  progresso: Progresso | null;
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
}

export interface CodigoConferido {
  apelido: string;
  /** Só o primeiro nome: a conferência é pública. */
  nome: string;
}
