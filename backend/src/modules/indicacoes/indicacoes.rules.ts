import { normalizeInternalSubscriptionStatus } from '../../services/billing/statusMapper.js';
import { calcularEstadoConta } from '../conta/estadoConta.rules.js';
import { DESCONTO_INDICACAO_PERCENTUAL } from '../embaixadores/embaixadores.constantes.js';

// Regras puras da indicação (programa de embaixadores, etapa 3).

export { DESCONTO_INDICACAO_PERCENTUAL };
/** Salão fica fora: o valor dele é combinado caso a caso. */
export const PLANOS_COM_DESCONTO = ['basico', 'profissional'];
/** Menor cobrança aceita pelo Asaas. */
const COBRANCA_MINIMA = 5;

export type MotivoAutoindicacao = 'email' | 'whatsapp' | 'cpf_cnpj';

export interface Contato {
  email: string | null;
  whatsapp: string | null;
  cpfCnpj: string | null;
}

const digitos = (v: string | null): string => (v ?? '').replace(/\D/g, '');
const email = (v: string | null): string => (v ?? '').trim().toLowerCase();

/** DDD + 8 últimos dígitos: o 55 e o nono dígito aparecem ou não conforme quem digitou. */
const chaveWhatsapp = (v: string | null): string => {
  const d = digitos(v);
  const local = d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
  return local.length >= 10 ? local.slice(0, 2) + local.slice(-8) : '';
};

/** Dado que o negócio novo tem em comum com o embaixador (ou com o negócio dele). Null = indicação de verdade. */
export function motivoAutoindicacao(novo: Contato, dele: Contato[]): MotivoAutoindicacao | null {
  const igual = (chave: (c: Contato) => string): boolean => {
    const valor = chave(novo);
    return valor !== '' && dele.some((c) => chave(c) === valor);
  };
  if (igual((c) => digitos(c.cpfCnpj))) return 'cpf_cnpj';
  if (igual((c) => email(c.email))) return 'email';
  if (igual((c) => chaveWhatsapp(c.whatsapp))) return 'whatsapp';
  return null;
}

export const planoTemDesconto = (plano: string): boolean => PLANOS_COM_DESCONTO.includes(plano);

export function valorDoDesconto(base: number, percentual: number): number {
  const desconto = Number(((base * percentual) / 100).toFixed(2));
  return Number(Math.max(0, Math.min(desconto, base - COBRANCA_MINIMA)).toFixed(2));
}

export const primeiroNome = (nome: string): string => nome.trim().split(/\s+/)[0] ?? '';

// ─── Indicado ativo ───────────────────────────────────────────────────────────

export interface ContaIndicada {
  situacao: string;
  /** Primeira mensalidade paga e não estornada. */
  primeiroPagamentoEm: Date | null;
  negocioAtivo: boolean;
  emCortesia: boolean;
  status: string | null;
  inadimplenteDesde: Date | null;
  fimDoPeriodo: Date | null;
}

/** Indicado com a assinatura em dia. Quem cancelou segue ativo até o fim do mês pago. */
export function indicadoAtivo(c: ContaIndicada, agora: Date): boolean {
  if (c.situacao !== 'valida' || !c.primeiroPagamentoEm || !c.negocioAtivo || c.emCortesia) return false;
  return calcularEstadoConta({
    status: normalizeInternalSubscriptionStatus(c.status),
    inadimplenteDesde: c.inadimplenteDesde,
    jaPagou: true,
    fimDoPeriodo: c.fimDoPeriodo,
    agora,
  }).tipo === 'ativa';
}
