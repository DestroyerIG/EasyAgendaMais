import { PAGANTES_PARA_RENOVAR } from '../embaixadores/embaixadores.rules.js';

// Regras puras da indicação (programa de embaixadores, etapa 3).

/** Desconto do indicado na primeira mensalidade. O valor é copiado para a indicação no cadastro. */
export const DESCONTO_INDICACAO_PERCENTUAL = 30;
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

// ─── Pagantes por período de cortesia ─────────────────────────────────────────

export interface CortesiaPeriodo {
  concedidaEm: Date;
  inicio: Date;
  fim: Date | null;
  encerradaEm: Date | null;
  situacao: string;
}

export interface Progresso {
  inicio: string;
  fim: string | null;
  pagantes: number;
  /** Null quando a cortesia não tem prazo: não há o que renovar. */
  meta: number | null;
  encerrado: boolean;
  /** Fim da cortesia já renovada, quando o período de hoje ainda é o anterior. */
  renovadaAte: string | null;
}

const diaSP = (d: Date): string => d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
/** O Asaas manda só o dia do pagamento, gravado à meia-noite UTC: em São Paulo viraria a véspera. */
const diaPago = (d: Date): string => d.toISOString().slice(0, 10);

/**
 * Pagantes do período de cortesia de hoje (ou do último, se já acabou). O primeiro período conta desde a
 * concessão, mesmo que a cortesia só comece depois dos dias já pagos. Intervalo [início, fim): cada
 * pagante conta em um período só, e o excedente não passa para o próximo.
 */
export function progressoDoPeriodo(cortesias: CortesiaPeriodo[], pagamentos: Date[], agora: Date): Progresso | null {
  const ordenadas = [...cortesias].sort((a, b) => a.concedidaEm.getTime() - b.concedidaEm.getTime());
  const periodos = ordenadas.map((c, i) => {
    const anterior = ordenadas[i - 1];
    const proxima = ordenadas[i + 1];
    const fim =
      c.situacao === 'renovada' ? (proxima?.inicio ?? c.fim) : c.situacao === 'encerrada' ? (c.encerradaEm ?? c.fim) : c.fim;
    return { inicio: anterior?.situacao === 'renovada' ? c.inicio : c.concedidaEm, fim };
  });
  if (periodos.length === 0) return null;

  const agoraMs = agora.getTime();
  const iAtual = periodos.findIndex((p) => p.inicio.getTime() <= agoraMs && (!p.fim || p.fim.getTime() > agoraMs));
  const i = iAtual >= 0 ? iAtual : periodos.length - 1;
  const { inicio, fim } = periodos[i];
  const de = diaSP(inicio);
  const ate = fim ? diaSP(fim) : null;
  const pagantes = pagamentos.map(diaPago).filter((dia) => dia >= de && (!ate || dia < ate)).length;

  return {
    inicio: inicio.toISOString(),
    fim: fim ? fim.toISOString() : null,
    pagantes,
    meta: fim ? PAGANTES_PARA_RENOVAR : null,
    encerrado: iAtual < 0,
    renovadaAte:
      iAtual >= 0 && ordenadas[i].situacao === 'renovada' ? (periodos[periodos.length - 1].fim?.toISOString() ?? null) : null,
  };
}
