import { z } from 'zod';
import type { PlanId } from '../../types/domain.js';
import type { Finalidade, StatusContrato } from './anual.rules.js';

export const PedidoAnualSchema = z.object({
  plan: z.enum(['basico', 'profissional', 'premium']),
  finalidade: z.enum(['assinar', 'upgrade']),
  paymentMethod: z.enum(['card', 'pix']),
  couponCode: z.string().trim().max(50).optional().nullable(),
});
export const ContratoParamsSchema = z.object({ contratoId: z.string().uuid() });

export type PedidoAnual = z.infer<typeof PedidoAnualSchema>;
export type FormaAnual = PedidoAnual['paymentMethod'];

export type AlertaAnual =
  | 'pagamento_duplicado'
  | 'upgrade_sem_anual'
  | 'mensalidade_paga_no_anual'
  | 'assinatura_mensal_ativa'
  | 'estorno_parcial'
  | 'estorno_fora_de_ordem'
  | 'contestacao';

/** Como a assinatura estava antes do pagamento: serve para remover o cartão mensal e para o estorno. */
export interface EstadoAnterior {
  plan: string;
  status: string;
  ciclo: string;
  inicio: string | null;
  fim: string | null;
  provider: string | null;
  paymentMethod: string | null;
  subscriptionId: string | null;
  providerPaymentId: string | null;
  planoAgendado: string | null;
  planoAgendadoEm: string | null;
  cancelAtPeriodEnd: boolean;
  lastPaymentDate: string | null;
}

export interface ContratoAnual {
  id: string;
  businessId: string;
  plano: PlanId;
  finalidade: Finalidade;
  status: StatusContrato;
  valorTabela: number;
  desconto: number;
  valorTotal: number;
  forma: FormaAnual;
  parcelas: number | null;
  cupom: string | null;
  indicacao: boolean;
  checkoutId: string | null;
  providerPaymentId: string | null;
  providerInstallmentId: string | null;
  inicio: Date | null;
  fim: Date | null;
  estadoAnterior: EstadoAnterior | null;
  limpezaPendente: boolean;
  alerta: AlertaAnual | null;
  pagoEm: Date | null;
  criadoEm: Date;
}

export type NovoContrato = Pick<
  ContratoAnual,
  'businessId' | 'plano' | 'finalidade' | 'valorTabela' | 'desconto' | 'valorTotal' | 'forma' | 'cupom' | 'indicacao'
>;

export interface PagamentoConfirmado {
  /** null na diferença de upgrade que saiu sem cobrança. */
  paymentId: string | null;
  installmentId: string | null;
  parcelas: number;
  forma: FormaAnual;
  customerId: string | null;
  pagoEm: Date;
}

export interface PreviaAnual {
  finalidade: Finalidade;
  valorTabela: number;
  desconto: number;
  origemDesconto: 'cupom' | 'indicacao' | null;
  valorTotal: number;
  parcelasMax: number;
  inicio: string;
  fim: string;
  planoValeEm: string;
}

export type CompraAnual = { contratoId: string; valorTotal: number } & (
  | { checkoutUrl: string }
  | { paymentId: string; qrCode: string | null; pixCopyPaste: string | null; expiresAt: string | null }
  | { ativado: true }
);
