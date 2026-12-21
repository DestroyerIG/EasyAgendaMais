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
  /** Assinaturas mensais do cartão que apareceram depois do pagamento e ainda precisam sair do Asaas. */
  assinaturasExtras?: string[];
  /** As que já saíram. Existir quer dizer que a primeira limpeza terminou. */
  assinaturasRemovidas?: string[];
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
  /** null = o pagamento não mudou a conta (ainda não pago, ou upgrade sem efeito): não há o que desfazer. */
  estadoAnterior: EstadoAnterior | null;
  limpezaPendente: boolean;
  alerta: AlertaAnual | null;
  pagoEm: Date | null;
  criadoEm: Date;
}

export type NovoContrato = Pick<
  ContratoAnual,
  'businessId' | 'plano' | 'finalidade' | 'valorTabela' | 'desconto' | 'valorTotal' | 'forma' | 'cupom' | 'indicacao'
> & {
  /** Upgrade: fim do ano para o qual a diferença foi calculada. */
  fim?: Date | null;
};

export interface RenovacaoAAvisar {
  contratoId: string;
  businessId: string;
  email: string;
  nome: string;
  /** Plano que ela renova: o da fila, se houver. */
  plano: PlanId;
  metadata: unknown;
  fim: Date;
  pagoEm: Date;
  aviso30Em: Date | null;
  aviso7Em: Date | null;
}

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
