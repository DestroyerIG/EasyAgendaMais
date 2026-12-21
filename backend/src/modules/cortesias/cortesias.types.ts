import { z } from 'zod';
import { PLAN_ORDER } from '../../config/planCatalog.js';

export const PRAZOS_CORTESIA = [1, 3, 6, 12] as const;
export type PrazoCortesia = (typeof PRAZOS_CORTESIA)[number] | null;

export const SITUACOES = ['ativa', 'renovada', 'vencida', 'encerrada'] as const;
export type SituacaoCortesia = (typeof SITUACOES)[number];

const prazo = z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12), z.null()]);
const motivo = z.string().trim().min(5).max(500);

export const ConcederSchema = z.object({
  confirmation: z.literal('CONFIRM'),
  reason: motivo,
  plano: z.enum(PLAN_ORDER as unknown as [string, ...string[]]),
  prazoMeses: prazo,
});
export type ConcederInput = z.infer<typeof ConcederSchema>;

export const RenovarSchema = z.object({ confirmation: z.literal('CONFIRM'), reason: motivo, prazoMeses: prazo });
export type RenovarInput = z.infer<typeof RenovarSchema>;

export const EncerrarSchema = z.object({ confirmation: z.literal('CONFIRM'), reason: motivo });
export type EncerrarInput = z.infer<typeof EncerrarSchema>;

export type GratuidadeAtiva = 'automatica' | 'repor';

export interface CortesiaDetalhe {
  id: string;
  plano: string;
  inicio: string;
  fim: string | null;
  motivo: string;
  situacao: SituacaoCortesia;
  concedidaEm: string;
  concedidaPor: string | null;
  embaixador: { id: string; nome: string; apelido: string } | null;
  /** Embaixador com indicados ativos: 'automatica' se mantém sozinha; 'repor' está no prazo de 30 dias. */
  gratuidade: GratuidadeAtiva | null;
  cobrancaAdiada: boolean;
  assinaturaCancelada: boolean;
}
