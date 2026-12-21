// Regras puras do plano anual: datas, valores e situação do contrato. Sem banco e sem Asaas.

export type Finalidade = 'compra' | 'renovacao' | 'upgrade';
export type StatusContrato = 'aguardando' | 'pago' | 'estornado' | 'contestado' | 'cancelado';

export const JANELA_RENOVACAO_DIAS = 30;
export const DIAS_REEMBOLSO = 7;
export const PARCELAS_MAX = 12;
export const PARCELA_MINIMA = 5;
/** Menor cobrança aceita; diferença de upgrade abaixo disso sai sem cobrança. */
export const COBRANCA_MINIMA = 5;

const DIA_MS = 86_400_000;
// São Paulo não tem horário de verão desde 2019.
const FUSO_SP_MS = 3 * 3_600_000;

const centavos = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

const data = (valor: unknown): Date | null => {
  if (!valor) return null;
  const d = valor instanceof Date ? valor : new Date(String(valor));
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Mesmo dia e hora no ano seguinte, em São Paulo; 29/02 vira 28/02. */
export function somarUmAno(d: Date): Date {
  const local = new Date(d.getTime() - FUSO_SP_MS);
  const mes = local.getUTCMonth();
  local.setUTCFullYear(local.getUTCFullYear() + 1);
  if (local.getUTCMonth() !== mes) local.setUTCDate(0);
  return new Date(local.getTime() + FUSO_SP_MS);
}

/** Os 12 meses começam no fim do que a cliente já tem (teste ou mês pago) ou agora. */
export function periodoComprado(fimAtual: Date | null, agora: Date): { inicio: Date; fim: Date } {
  const inicio = fimAtual && fimAtual > agora ? fimAtual : agora;
  return { inicio, fim: somarUmAno(inicio) };
}

export const parcelasMax = (total: number): number =>
  Math.max(1, Math.min(PARCELAS_MAX, Math.floor(total / PARCELA_MINIMA)));

export const totalComDesconto = (valorAnual: number, desconto: number): number =>
  Math.max(COBRANCA_MINIMA, centavos(valorAnual - desconto));

/**
 * (anual novo − anual atual) × dias que faltam ÷ 365, arredondado para baixo em centavos.
 * Com um plano menor na fila (o ano pago é o dele), os dias até a troca contam sobre o plano de hoje e o resto
 * sobre o da fila. Dias em que o plano de hoje já é igual ou maior que o novo não custam nada.
 */
export function diferencaUpgrade(p: {
  atual: number;
  novo: number;
  fim: Date;
  agora: Date;
  fila?: { valor: number; em: Date } | null;
}): { valor: number; dias: number } {
  const dias = Math.max(0, Math.ceil((p.fim.getTime() - p.agora.getTime()) / DIA_MS));
  const ateTroca = p.fila ? Math.min(dias, Math.max(0, Math.ceil((p.fila.em.getTime() - p.agora.getTime()) / DIA_MS))) : dias;
  const soma = Math.max(0, p.novo - p.atual) * ateTroca + (p.fila ? (p.novo - p.fila.valor) * (dias - ateTroca) : 0);
  const bruto = Math.floor((soma / 365) * 100 + 1e-6) / 100;
  return { valor: bruto < COBRANCA_MINIMA ? 0 : bruto, dias };
}

/** Quanto o contrato representa por mês (MRR). Zero fora do período dele. */
export function receitaMensal(
  c: { finalidade: Finalidade; valorTotal: number; inicio: Date; fim: Date },
  agora: Date,
): number {
  if (agora < c.inicio || agora >= c.fim) return 0;
  if (c.finalidade !== 'upgrade') return centavos(c.valorTotal / 12);
  const dias = Math.max(1, Math.round((c.fim.getTime() - c.inicio.getTime()) / DIA_MS));
  return centavos(((c.valorTotal / dias) * 365) / 12);
}

export const podeReembolsar = (pagoEm: Date, agora: Date): boolean =>
  agora.getTime() - pagoEm.getTime() <= DIAS_REEMBOLSO * DIA_MS;

/**
 * O que devolver no estorno de um contrato pago, do mais novo para o mais antigo: o ano leva junto os upgrades
 * pagos nele. Null = há um pagamento mais recente, que precisa ser estornado antes.
 * Upgrade sem efeito (estadoAnterior null) não mudou a conta: sai sozinho e não entra na ordem dos outros.
 */
export function contratosADevolver<
  C extends { id: string; finalidade: Finalidade; status: StatusContrato; pagoEm: Date | null; fim: Date | null; estadoAnterior: unknown },
>(
  c: C,
  doNegocio: C[],
): C[] | null {
  const quando = (x: C): number => x.pagoEm?.getTime() ?? 0;
  const semEfeito = (x: C): boolean => x.finalidade === 'upgrade' && x.estadoAnterior === null;
  if (semEfeito(c)) return [c];
  const pagos = doNegocio.filter((x) => x.status === 'pago' && x.id !== c.id && !semEfeito(x));
  const upgrade = c.finalidade === 'upgrade';
  if (pagos.some((x) => quando(x) > quando(c) && (upgrade || x.finalidade !== 'upgrade'))) return null;
  if (upgrade) return [c];
  const doAno = pagos.filter((x) => x.finalidade === 'upgrade' && x.fim?.getTime() === c.fim?.getTime());
  return [...doAno.sort((a, b) => quando(b) - quando(a)), c];
}

export const somaDosContratos = (cs: Array<{ valorTotal: number }>): number => centavos(cs.reduce((s, c) => s + c.valorTotal, 0));

/** Anual pago e dentro do prazo. Com contestação a conta sai de 'active' e deixa de ser vigente. */
export function anualVigente(
  n: { ciclo?: unknown; current_period_end?: unknown; subscription_status?: unknown },
  agora: Date,
): boolean {
  const fim = data(n.current_period_end);
  const emDia = n.subscription_status === undefined || n.subscription_status === 'active';
  return n.ciclo === 'anual' && emDia && fim !== null && fim > agora;
}
