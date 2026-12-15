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

export interface CodigoConferido {
  apelido: string;
  /** Só o primeiro nome: a conferência é pública. */
  nome: string;
}
