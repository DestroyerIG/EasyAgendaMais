import api from '@/lib/api';
import type { PlanId } from '@/lib/plans';

// Plano anual: 12 meses numa cobrança só, no Pix ou no cartão em até 12x. Não renova sozinho.

export type Ciclo = 'mensal' | 'anual';
/** assinar = compra ou renovação; upgrade = diferença até o fim do mesmo ano. */
export type FinalidadeAnual = 'assinar' | 'upgrade';
export type StatusContratoAnual = 'aguardando' | 'pago' | 'cancelado' | 'estornado' | 'contestado';

/** Só "true" mostra o Anual onde se compra. Quem já tem o anual vê a situação mesmo com a chave desligada. */
export const anualAtivo = (): boolean => process.env.NEXT_PUBLIC_PLANO_ANUAL_ATIVO === 'true';

export interface PreviaAnual {
  finalidade: 'compra' | 'renovacao' | 'upgrade';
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

export interface PedidoAnual {
  plan: PlanId;
  finalidade: FinalidadeAnual;
  paymentMethod: 'card' | 'pix';
  couponCode?: string | null;
}

export interface SituacaoAnual {
  status: StatusContratoAnual;
  inicio: string | null;
  fim: string | null;
}

export const anualApi = {
  async previa(pedido: Omit<PedidoAnual, 'paymentMethod'> & { paymentMethod?: PedidoAnual['paymentMethod'] }): Promise<PreviaAnual> {
    const response = await api.post('/billing/anual/previa', { paymentMethod: 'pix', ...pedido });
    return response.data;
  },
  async comprar(pedido: PedidoAnual): Promise<CompraAnual> {
    const response = await api.post('/billing/anual', pedido);
    return response.data;
  },
  async situacao(contratoId: string): Promise<SituacaoAnual> {
    const response = await api.get(`/billing/anual/${encodeURIComponent(contratoId)}`);
    return response.data;
  },
};

/** Valor por mês do total anual, para mostrar ao lado do total: R$ 958,80 → 79,90. */
export const mensalDoAnual = (total: number): number => Math.round((total / 12) * 100) / 100;

/** Quanto o ano economiza frente a 12 mensalidades. */
export const economiaAnual = (precoMensal: number, total: number): number =>
  Math.max(0, Math.round((precoMensal * 12 - total) * 100) / 100);

/** "31/12/2027" */
export const dataCurta = (iso: string | null | undefined): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(d);
};

/** Contrato do cartão em espera: guardado ao sair para o Asaas, para a volta não oferecer pagar de novo. */
const CHAVE_ESPERA = 'easyagendamais:anual-em-espera';
export const esperaAnual = {
  guardar(contratoId: string) {
    try { window.sessionStorage.setItem(CHAVE_ESPERA, contratoId); } catch { /* navegação privada */ }
  },
  ler(): string | null {
    try { return window.sessionStorage.getItem(CHAVE_ESPERA); } catch { return null; }
  },
  limpar() {
    try { window.sessionStorage.removeItem(CHAVE_ESPERA); } catch { /* navegação privada */ }
  },
};

/** Ciclo escolhido na página de preços antes do cadastro: a confirmação do e-mail pode abrir em outra aba. */
const CHAVE_CICLO = 'easyagendamais:ciclo-escolhido';
export const cicloEscolhido = {
  guardar(ciclo: Ciclo) {
    try { window.localStorage.setItem(CHAVE_CICLO, ciclo); } catch { /* navegação privada */ }
  },
  ler(): Ciclo | null {
    try {
      const v = window.localStorage.getItem(CHAVE_CICLO);
      return v === 'anual' || v === 'mensal' ? v : null;
    } catch {
      return null;
    }
  },
  limpar() {
    try { window.localStorage.removeItem(CHAVE_CICLO); } catch { /* navegação privada */ }
  },
};
